-- Inventário físico da loja (gestor, 29/12/2026, "PROJETO DE INVENTÁRIO BSH NORTE", versão 1.0).
--
-- Só cria tabelas novas, todas com o prefixo inventario_, RLS ligado e SEM política: ninguém lê nem grava
-- pela chave pública. Só o servidor chega nelas, e só por estas funções, que conferem de novo quem é a pessoa.
-- NADA das tabelas atuais muda e NADA vai ao Bling. As tabelas atuais são só lidas (estoque_pecas, os_bling_itens, usuarios).
-- Pode rodar de novo sem perder contagem.
--
-- Desfazer (APAGA as contagens):
--   drop table if exists public.inventario_historico, public.inventario_reposicionamentos, public.inventario_contagens,
--     public.inventario_sacolas_base, public.inventario_produtos, public.inventario_posicoes, public.inventario_sessoes,
--     public.inventario_acessos cascade;
--   e as funções public.inventario_*().

begin;

-- Quem pode contar. O gestor sempre pode; as outras pessoas ele libera uma a uma, na tela.
create table if not exists public.inventario_acessos (
  usuario_id uuid primary key references public.usuarios (id) on delete cascade,
  liberado_por uuid references public.usuarios (id),
  em timestamptz not null default now()
);

create table if not exists public.inventario_sessoes (
  id bigint generated always as identity primary key,
  nome text not null check (btrim(nome) <> ''),
  -- Ensaio = para treinar e testar; não se mistura com o oficial.
  ensaio boolean not null default false,
  status text not null default 'preparando' check (status in ('preparando', 'aberta', 'concluida', 'cancelada')),
  -- Momento em que os saldos do Bling foram lidos.
  data_base timestamptz,
  data_inicio timestamptz,
  data_conclusao timestamptz,
  criado_por uuid not null references public.usuarios (id),
  criado_por_nome text not null default '',
  criado_em timestamptz not null default now()
);
-- Um inventário em andamento por vez.
create unique index if not exists inventario_uma_em_andamento on public.inventario_sessoes ((true)) where status in ('preparando', 'aberta');

create table if not exists public.inventario_posicoes (
  id bigint generated always as identity primary key,
  sessao_id bigint not null references public.inventario_sessoes (id),
  grupo text not null,
  localizacao text not null check (btrim(localizacao) <> ''),
  tipo text not null default 'posicao' check (tipo in ('posicao', 'sacola', 'sem_local')),
  ordem int not null default 0,
  manual boolean not null default false,
  ordem_servico text,
  status text not null default 'pendente' check (status in ('pendente', 'em_contagem', 'concluida')),
  iniciado_em timestamptz,
  concluido_em timestamptz,
  operador uuid references public.usuarios (id),
  operador_nome text,
  versao int not null default 0,
  unique (sessao_id, localizacao),
  unique (id, sessao_id)
);

-- Fotografia da base. Depois de abrir a contagem, só a classificação pode mudar.
create table if not exists public.inventario_produtos (
  id bigint generated always as identity primary key,
  sessao_id bigint not null references public.inventario_sessoes (id),
  posicao_id bigint,
  -- Nulo = peça de sacola sem cadastro no Bling.
  produto_id_bling bigint,
  sku text not null default '',
  chave text not null default '',
  descricao text not null default '',
  localizacao_original text,
  localizacao_normalizada text not null default '',
  local_lido_em timestamptz,
  -- Saldo FÍSICO do Bling. Nulo = o Bling não informou.
  saldo_bling numeric(14, 3),
  saldo_lido boolean not null default false,
  classificacao text not null check (classificacao in ('inventariar', 'duvidoso', 'servico', 'sem_cadastro')),
  data_referencia timestamptz,
  unique (sessao_id, produto_id_bling),
  unique (id, sessao_id),
  foreign key (posicao_id, sessao_id) references public.inventario_posicoes (id, sessao_id)
);
create index if not exists inventario_produtos_posicao on public.inventario_produtos (posicao_id);
create index if not exists inventario_produtos_chave on public.inventario_produtos (sessao_id, chave);

create table if not exists public.inventario_sacolas_base (
  id bigint generated always as identity primary key,
  sessao_id bigint not null references public.inventario_sessoes (id),
  posicao_id bigint not null,
  produto_id bigint not null,
  sacola text not null,
  ordem_servico text not null,
  quantidade_esperada numeric(14, 3) not null check (quantidade_esperada > 0),
  origem text not null default '',
  -- A peça ainda está dentro do saldo do Bling. Falso = Hunter, compra sem entrada ou já baixada.
  no_saldo boolean not null default true,
  foreign key (posicao_id, sessao_id) references public.inventario_posicoes (id, sessao_id),
  foreign key (produto_id, sessao_id) references public.inventario_produtos (id, sessao_id)
);
create index if not exists inventario_sacolas_posicao on public.inventario_sacolas_base (posicao_id);
create index if not exists inventario_sacolas_produto on public.inventario_sacolas_base (produto_id);

create table if not exists public.inventario_contagens (
  id bigint generated always as identity primary key,
  sessao_id bigint not null references public.inventario_sessoes (id),
  posicao_id bigint not null,
  produto_id bigint not null,
  -- Sem linha = PENDENTE. Zero é zero.
  quantidade_contada numeric(14, 3) not null check (quantidade_contada >= 0),
  -- Zero posto pelo sistema ao concluir a posição.
  automatico boolean not null default false,
  operador uuid not null references public.usuarios (id),
  operador_nome text not null default '',
  atualizado_em timestamptz not null default now(),
  versao int not null default 1,
  unique (posicao_id, produto_id),
  foreign key (posicao_id, sessao_id) references public.inventario_posicoes (id, sessao_id),
  foreign key (produto_id, sessao_id) references public.inventario_produtos (id, sessao_id)
);
create index if not exists inventario_contagens_produto on public.inventario_contagens (produto_id);
create index if not exists inventario_contagens_sessao on public.inventario_contagens (sessao_id);

create table if not exists public.inventario_reposicionamentos (
  -- O id da operação nasce na tela: clique repetido ou reenvio traz o mesmo, e só vale uma vez.
  id uuid primary key,
  sessao_id bigint not null references public.inventario_sessoes (id),
  produto_id bigint not null,
  posicao_origem bigint not null,
  posicao_destino bigint not null,
  quantidade numeric(14, 3) not null check (quantidade > 0),
  -- pendente = o destino ainda não foi contado; entra na contagem dele.
  status text not null check (status in ('aplicado', 'pendente', 'conferido')),
  contada_na_origem boolean not null,
  origem_antes numeric(14, 3), origem_depois numeric(14, 3),
  destino_antes numeric(14, 3), destino_depois numeric(14, 3),
  operador uuid not null references public.usuarios (id),
  operador_nome text not null default '',
  data_hora timestamptz not null default now(),
  observacao text not null default '',
  check (posicao_origem <> posicao_destino),
  foreign key (posicao_origem, sessao_id) references public.inventario_posicoes (id, sessao_id),
  foreign key (posicao_destino, sessao_id) references public.inventario_posicoes (id, sessao_id),
  foreign key (produto_id, sessao_id) references public.inventario_produtos (id, sessao_id)
);
create index if not exists inventario_reposicionamentos_produto on public.inventario_reposicionamentos (produto_id);
create index if not exists inventario_reposicionamentos_sessao on public.inventario_reposicionamentos (sessao_id);
create index if not exists inventario_reposicionamentos_destino on public.inventario_reposicionamentos (posicao_destino) where status = 'pendente';

create table if not exists public.inventario_historico (
  id bigint generated always as identity primary key,
  operacao uuid not null unique,
  sessao_id bigint not null references public.inventario_sessoes (id),
  tipo_evento text not null,
  entidade text not null,
  posicao_id bigint references public.inventario_posicoes (id),
  -- Reposicionamento aparece no histórico das duas posições.
  posicao_destino bigint references public.inventario_posicoes (id),
  produto_id bigint references public.inventario_produtos (id),
  dados_anteriores jsonb,
  dados_novos jsonb,
  operador uuid not null references public.usuarios (id),
  operador_nome text not null default '',
  data_hora timestamptz not null default now()
);
create index if not exists inventario_historico_sessao on public.inventario_historico (sessao_id, id desc);

do $$
declare t text;
begin
  foreach t in array array['acessos', 'sessoes', 'posicoes', 'produtos', 'sacolas_base', 'contagens', 'reposicionamentos', 'historico'] loop
    execute format('alter table public.inventario_%s enable row level security', t);
    execute format('revoke all on public.inventario_%s from anon, authenticated, public, service_role', t);
    execute format('grant select on public.inventario_%s to service_role', t);
  end loop;
end $$;

-- ───────────── travas ─────────────

create or replace function public.inventario_trava_historico() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'O histórico do inventário não pode ser alterado.'; end $$;
drop trigger if exists inventario_historico_fixo on public.inventario_historico;
create trigger inventario_historico_fixo before update or delete on public.inventario_historico for each row execute function public.inventario_trava_historico();

create or replace function public.inventario_trava_base() returns trigger language plpgsql set search_path = '' as $$
declare v_status text;
begin
  select status into v_status from public.inventario_sessoes where id = old.sessao_id;
  if v_status = 'preparando' then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and tg_table_name = 'inventario_produtos' and to_jsonb(new) - 'classificacao' = to_jsonb(old) - 'classificacao' then return new; end if;
  raise exception 'A base do inventário não muda depois de aberta a contagem.';
end $$;
drop trigger if exists inventario_produtos_base on public.inventario_produtos;
create trigger inventario_produtos_base before update or delete on public.inventario_produtos for each row execute function public.inventario_trava_base();
drop trigger if exists inventario_sacolas_fixa on public.inventario_sacolas_base;
create trigger inventario_sacolas_fixa before update or delete on public.inventario_sacolas_base for each row execute function public.inventario_trava_base();

-- ───────────── quem pode ─────────────

create or replace function public.inventario_pode(p_usuario uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.usuarios u where u.id = p_usuario and u.ativo
    and (u.perfil = 'gestor' or exists (select 1 from public.inventario_acessos a where a.usuario_id = u.id)));
$$;

-- Nome da pessoa; recusa quem não pode. p_gestor = só o gestor.
create or replace function public.inventario_quem(p_usuario uuid, p_gestor boolean default false) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_nome text; v_perfil text;
begin
  select nome, perfil::text into v_nome, v_perfil from public.usuarios where id = p_usuario and ativo;
  if v_nome is null or not public.inventario_pode(p_usuario) or (p_gestor and v_perfil <> 'gestor') then
    raise exception using errcode = 'P0001', message = 'INV_SEM_ACESSO';
  end if;
  return v_nome;
end $$;

create or replace function public.inventario_acesso(p_usuario uuid, p_pessoa uuid, p_liberar boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.inventario_quem(p_usuario, true);
  if p_liberar then insert into public.inventario_acessos (usuario_id, liberado_por) values (p_pessoa, p_usuario) on conflict do nothing;
  else delete from public.inventario_acessos where usuario_id = p_pessoa; end if;
  return '{"ok":true}';
end $$;

-- ───────────── preparar a base (só o gestor) ─────────────

create or replace function public.inventario_criar(p_usuario uuid, p_nome text, p_ensaio boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario, true); v_id bigint;
begin
  if exists (select 1 from public.inventario_sessoes where status in ('preparando', 'aberta')) then return '{"erro":"JA_EXISTE"}'; end if;
  insert into public.inventario_sessoes (nome, ensaio, criado_por, criado_por_nome)
    values (btrim(p_nome), p_ensaio, p_usuario, v_nome) returning id into v_id;
  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, dados_novos, operador, operador_nome)
    values (gen_random_uuid(), v_id, 'sessao_criada', 'sessao', jsonb_build_object('nome', btrim(p_nome), 'ensaio', p_ensaio), p_usuario, v_nome);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.inventario_preparando(p_sessao bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.inventario_sessoes where id = p_sessao and status = 'preparando' for update;
  if not found then raise exception using errcode = 'P0001', message = 'INV_NAO_PREPARANDO'; end if;
end $$;

create or replace function public.inventario_base_produtos(p_usuario uuid, p_sessao bigint, p_itens jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform public.inventario_quem(p_usuario, true); perform public.inventario_preparando(p_sessao);
  insert into public.inventario_produtos as p (sessao_id, produto_id_bling, sku, chave, descricao, classificacao, localizacao_original, local_lido_em)
    select distinct on (x.id) p_sessao, x.id, btrim(coalesce(x.codigo, '')), regexp_replace(upper(coalesce(x.codigo, '')), '[^A-Z0-9]', '', 'g'),
      btrim(coalesce(x.nome, '')), x.classificacao, e.local, e.local_lido_em
    from jsonb_to_recordset(p_itens) as x(id bigint, codigo text, nome text, classificacao text)
    left join public.estoque_pecas e on e.produto_id = x.id
    where x.id is not null order by x.id
    on conflict (sessao_id, produto_id_bling) do update set sku = excluded.sku, chave = excluded.chave, descricao = excluded.descricao;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.inventario_base_saldos(p_usuario uuid, p_sessao bigint, p_itens jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform public.inventario_quem(p_usuario, true); perform public.inventario_preparando(p_sessao);
  update public.inventario_produtos p set saldo_bling = x.saldo, saldo_lido = true, data_referencia = now()
    from jsonb_to_recordset(p_itens) as x(id bigint, saldo numeric) where p.sessao_id = p_sessao and p.produto_id_bling = x.id;
  get diagnostics n = row_count;
  return n;
end $$;

-- local nulo = o produto não respondeu: fica como estava, só não é lido de novo.
create or replace function public.inventario_base_locais(p_usuario uuid, p_sessao bigint, p_itens jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform public.inventario_quem(p_usuario, true); perform public.inventario_preparando(p_sessao);
  update public.inventario_produtos p set localizacao_original = coalesce(x.local, p.localizacao_original, ''), local_lido_em = now()
    from jsonb_to_recordset(p_itens) as x(id bigint, local text) where p.sessao_id = p_sessao and p.produto_id_bling = x.id;
  get diagnostics n = row_count;
  return n;
end $$;

-- Ler o saldo todo de novo, perto da hora de começar.
create or replace function public.inventario_base_recomecar(p_usuario uuid, p_sessao bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.inventario_quem(p_usuario, true); perform public.inventario_preparando(p_sessao);
  update public.inventario_produtos set saldo_lido = false where sessao_id = p_sessao and produto_id_bling is not null;
  update public.inventario_sessoes set data_base = null where id = p_sessao;
  return '{"ok":true}';
end $$;

-- O que falta ler e os endereços como estão escritos no Bling.
create or replace function public.inventario_base_estado(p_sessao bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.inventario_sessoes where id = p_sessao),
  p as (select * from public.inventario_produtos where sessao_id = p_sessao and produto_id_bling is not null)
  select jsonb_build_object(
    'produtos', (select count(*) from p),
    'semSaldo', (select count(*) from p where not saldo_lido and classificacao <> 'servico'),
    'proximosSaldos', coalesce((select jsonb_agg(produto_id_bling) from (select produto_id_bling from p where not saldo_lido and classificacao <> 'servico' order by produto_id_bling limit 300) x), '[]'),
    'semLocal', (select count(*) from p, s where classificacao <> 'servico' and (localizacao_original is null or (localizacao_original ~* 'GAV' and coalesce(local_lido_em, 'epoch') < s.criado_em))),
    'proximosLocais', coalesce((select jsonb_agg(produto_id_bling) from (select produto_id_bling from p, s where classificacao <> 'servico' and (localizacao_original is null or (localizacao_original ~* 'GAV' and coalesce(local_lido_em, 'epoch') < s.criado_em)) order by produto_id_bling limit 24) x), '[]'),
    'antigos', (select count(*) from p, s where classificacao <> 'servico' and coalesce(local_lido_em, 'epoch') < s.criado_em),
    'proximosAntigos', coalesce((select jsonb_agg(produto_id_bling) from (select produto_id_bling from p, s where classificacao <> 'servico' and coalesce(local_lido_em, 'epoch') < s.criado_em order by local_lido_em nulls first limit 24) x), '[]'),
    'localMaisAntigo', (select min(local_lido_em) from p where classificacao <> 'servico'),
    'enderecos', coalesce((select jsonb_agg(distinct coalesce(localizacao_original, '')) from p where classificacao <> 'servico'), '[]')
  );
$$;

-- Monta as posições. enderecos: [{original, normalizada, posicao}]; posicoes: [{grupo, localizacao, tipo, ordem, os}];
-- sacolas: [{posicao, os, chave, qtd, no_saldo, origem}]. Refazer não perde posição criada à mão.
create or replace function public.inventario_base_montar(p_usuario uuid, p_sessao bigint, p_posicoes jsonb, p_enderecos jsonb, p_sacolas jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_faltam int;
begin
  perform public.inventario_quem(p_usuario, true); perform public.inventario_preparando(p_sessao);
  select count(*) into v_faltam from public.inventario_produtos where sessao_id = p_sessao and classificacao <> 'servico' and produto_id_bling is not null and (not saldo_lido or localizacao_original is null);
  if v_faltam > 0 or not exists (select 1 from public.inventario_produtos where sessao_id = p_sessao) then return jsonb_build_object('erro', 'BASE_INCOMPLETA', 'faltam', v_faltam); end if;
  delete from public.inventario_sacolas_base where sessao_id = p_sessao;
  update public.inventario_produtos set posicao_id = null where sessao_id = p_sessao;
  delete from public.inventario_produtos where sessao_id = p_sessao and produto_id_bling is null;
  delete from public.inventario_posicoes where sessao_id = p_sessao and not manual;
  insert into public.inventario_posicoes (sessao_id, grupo, localizacao, tipo, ordem, ordem_servico)
    select p_sessao, x.grupo, x.localizacao, x.tipo, x.ordem, x.os from jsonb_to_recordset(p_posicoes) as x(grupo text, localizacao text, tipo text, ordem int, os text)
    on conflict (sessao_id, localizacao) do nothing;
  update public.inventario_produtos p set localizacao_normalizada = x.normalizada, posicao_id = o.id
    from jsonb_to_recordset(p_enderecos) as x(original text, normalizada text, posicao text)
    join public.inventario_posicoes o on o.sessao_id = p_sessao and o.localizacao = x.posicao
    where p.sessao_id = p_sessao and coalesce(p.localizacao_original, '') = x.original and p.classificacao <> 'servico';
  if exists (select 1 from public.inventario_produtos where sessao_id = p_sessao and classificacao <> 'servico' and posicao_id is null) then raise exception 'produto sem posição'; end if;

  -- Peça de sacola sem cadastro: entra para ser contada, marcada para validar.
  insert into public.inventario_produtos (sessao_id, sku, chave, descricao, localizacao_original, saldo_lido, classificacao)
    select distinct on (x.chave) p_sessao, x.chave, x.chave,
      coalesce((select i.nome from public.os_bling b join public.os_bling_itens i on i.os_bling_id = b.bling_id where b.numero = x.os and regexp_replace(upper(coalesce(i.codigo, '')), '[^A-Z0-9]', '', 'g') = x.chave limit 1), 'Peça de sacola sem cadastro no Bling'),
      '', true, 'sem_cadastro'
    from jsonb_to_recordset(p_sacolas) as x(posicao text, os text, chave text, qtd numeric, no_saldo boolean, origem text)
    where not exists (select 1 from public.inventario_produtos p where p.sessao_id = p_sessao and p.chave = x.chave and p.classificacao <> 'servico')
    order by x.chave;
  -- Código repetido no Bling: vale o de maior saldo.
  insert into public.inventario_sacolas_base (sessao_id, posicao_id, produto_id, sacola, ordem_servico, quantidade_esperada, origem, no_saldo)
    select p_sessao, o.id, (select p.id from public.inventario_produtos p where p.sessao_id = p_sessao and p.chave = x.chave and p.classificacao <> 'servico' order by p.saldo_bling desc nulls last, p.id limit 1),
      o.localizacao, x.os, x.qtd, x.origem, x.no_saldo
    from jsonb_to_recordset(p_sacolas) as x(posicao text, os text, chave text, qtd numeric, no_saldo boolean, origem text)
    join public.inventario_posicoes o on o.sessao_id = p_sessao and o.localizacao = x.posicao;
  update public.inventario_sessoes set data_base = (select max(data_referencia) from public.inventario_produtos where sessao_id = p_sessao) where id = p_sessao;
  return '{"ok":true}';
end $$;

-- Posição que existe na loja e não está no Bling. Vale também com a contagem aberta.
create or replace function public.inventario_posicao_criar(p_operacao uuid, p_usuario uuid, p_sessao bigint, p_grupo text, p_localizacao text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario); v_id bigint; v_loc text := regexp_replace(upper(btrim(p_localizacao)), '\s+', ' ', 'g');
begin
  perform 1 from public.inventario_sessoes where id = p_sessao and status in ('preparando', 'aberta') for share;
  if not found then return '{"erro":"SESSAO_FECHADA"}'; end if;
  if v_loc = '' then return '{"erro":"DADOS"}'; end if;
  insert into public.inventario_posicoes (sessao_id, grupo, localizacao, ordem, manual)
    values (p_sessao, p_grupo, v_loc, coalesce((select max(ordem) + 1 from public.inventario_posicoes where sessao_id = p_sessao and grupo = p_grupo), 0), true)
    on conflict (sessao_id, localizacao) do nothing returning id into v_id;
  if v_id is null then return '{"erro":"POSICAO_REPETIDA"}'; end if;
  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, posicao_id, dados_novos, operador, operador_nome)
    values (p_operacao, p_sessao, 'posicao_criada', 'posicao', v_id, jsonb_build_object('grupo', p_grupo, 'localizacao', v_loc), p_usuario, v_nome);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Confirmação do gestor de que dois endereços são o mesmo lugar (ex.: "1" = "LOC 1"). Só antes de abrir.
create or replace function public.inventario_juntar(p_usuario uuid, p_sessao bigint, p_de bigint, p_para bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario, true); n int; v_de text; v_para text;
begin
  perform public.inventario_preparando(p_sessao);
  select localizacao into v_de from public.inventario_posicoes where id = p_de and sessao_id = p_sessao and tipo = 'posicao';
  select localizacao into v_para from public.inventario_posicoes where id = p_para and sessao_id = p_sessao and tipo <> 'sacola';
  if v_de is null or v_para is null or p_de = p_para then return '{"erro":"DADOS"}'; end if;
  update public.inventario_produtos set posicao_id = p_para, localizacao_normalizada = v_para where posicao_id = p_de;
  get diagnostics n = row_count;
  if exists (select 1 from public.inventario_historico where posicao_id = p_de) then
    return jsonb_build_object('ok', true, 'produtos', n);
  end if;
  delete from public.inventario_posicoes where id = p_de;
  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, posicao_id, dados_anteriores, dados_novos, operador, operador_nome)
    values (gen_random_uuid(), p_sessao, 'posicoes_juntadas', 'posicao', p_para, jsonb_build_object('localizacao', v_de), jsonb_build_object('localizacao', v_para, 'produtos', n), p_usuario, v_nome);
  return jsonb_build_object('ok', true, 'produtos', n);
end $$;

create or replace function public.inventario_classificar(p_usuario uuid, p_produto bigint, p_inventariar boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario, true); p public.inventario_produtos; v_nova text := case when p_inventariar then 'inventariar' else 'servico' end;
begin
  select * into p from public.inventario_produtos where id = p_produto for update;
  if not found or p.produto_id_bling is null then return '{"erro":"DADOS"}'; end if;
  perform 1 from public.inventario_sessoes where id = p.sessao_id and status in ('preparando', 'aberta') for share;
  if not found then return '{"erro":"SESSAO_FECHADA"}'; end if;
  if not p_inventariar and exists (select 1 from public.inventario_contagens where produto_id = p.id and quantidade_contada > 0) then return '{"erro":"JA_CONTADO"}'; end if;
  update public.inventario_produtos set classificacao = v_nova where id = p.id;
  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, posicao_id, produto_id, dados_anteriores, dados_novos, operador, operador_nome)
    values (gen_random_uuid(), p.sessao_id, 'classificacao', 'produto', p.posicao_id, p.id, jsonb_build_object('classificacao', p.classificacao), jsonb_build_object('classificacao', v_nova), p_usuario, v_nome);
  return '{"ok":true}';
end $$;

-- ───────────── contar ─────────────
-- Toda operação trava primeiro a posição: duas pessoas na mesma posição entram uma depois da outra.
-- p_operacao nasce na tela. Se já está no histórico, a operação já valeu e nada é feito de novo.

create or replace function public.inventario_contagem_de(p_posicao bigint, p_produto bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('qtd', quantidade_contada, 'versao', versao, 'auto', automatico, 'por', operador_nome, 'em', atualizado_em)
    from public.inventario_contagens where posicao_id = p_posicao and produto_id = p_produto), '{"qtd":null,"versao":0}');
$$;

-- p_quantidade nula = voltar a pendente (só com a posição aberta). p_versao = a que a tela estava mostrando.
create or replace function public.inventario_contar(p_operacao uuid, p_usuario uuid, p_posicao bigint, p_produto bigint, p_quantidade numeric, p_versao int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario); o public.inventario_posicoes; c public.inventario_contagens; v_atual int;
begin
  select * into o from public.inventario_posicoes where id = p_posicao for update;
  if not found then return '{"erro":"DADOS"}'; end if;
  if exists (select 1 from public.inventario_historico where operacao = p_operacao) then
    return jsonb_build_object('ok', true, 'repetida', true, 'atual', public.inventario_contagem_de(p_posicao, p_produto));
  end if;
  perform 1 from public.inventario_sessoes where id = o.sessao_id and status = 'aberta' for share;
  if not found then return '{"erro":"SESSAO_FECHADA"}'; end if;
  if p_quantidade < 0 or p_quantidade > 999999 or not exists (select 1 from public.inventario_produtos where id = p_produto and sessao_id = o.sessao_id and classificacao <> 'servico') then return '{"erro":"DADOS"}'; end if;
  select * into c from public.inventario_contagens where posicao_id = p_posicao and produto_id = p_produto;
  v_atual := coalesce(c.versao, 0);
  if v_atual <> p_versao then return jsonb_build_object('erro', 'CONFLITO', 'atual', public.inventario_contagem_de(p_posicao, p_produto)); end if;
  if p_quantidade is null then
    if o.status = 'concluida' then return '{"erro":"POSICAO_CONCLUIDA"}'; end if;
    delete from public.inventario_contagens where id = c.id;
    -- Peça devolvida para cá volta a esperar a contagem: sem isto, viraria zero ao concluir.
    update public.inventario_reposicionamentos set status = 'pendente', destino_depois = null where posicao_destino = p_posicao and produto_id = p_produto;
  else
    insert into public.inventario_contagens as k (sessao_id, posicao_id, produto_id, quantidade_contada, operador, operador_nome)
      values (o.sessao_id, p_posicao, p_produto, p_quantidade, p_usuario, v_nome)
      on conflict (posicao_id, produto_id) do update set quantidade_contada = excluded.quantidade_contada, automatico = false,
        operador = excluded.operador, operador_nome = excluded.operador_nome, atualizado_em = now(), versao = k.versao + 1;
    -- As peças devolvidas para cá estão dentro desta contagem: não somam de novo.
    update public.inventario_reposicionamentos set status = 'conferido', destino_depois = p_quantidade
      where posicao_destino = p_posicao and produto_id = p_produto and status = 'pendente';
  end if;
  update public.inventario_posicoes set status = case when status = 'pendente' then 'em_contagem' else status end, iniciado_em = coalesce(iniciado_em, now()),
    operador = p_usuario, operador_nome = v_nome, versao = versao + 1 where id = p_posicao;
  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, posicao_id, produto_id, dados_anteriores, dados_novos, operador, operador_nome)
    values (p_operacao, o.sessao_id, case when c.id is null then 'contagem' else 'correcao' end, 'contagem', p_posicao, p_produto,
      jsonb_build_object('quantidade', c.quantidade_contada), jsonb_build_object('quantidade', p_quantidade), p_usuario, v_nome);
  return jsonb_build_object('ok', true, 'atual', public.inventario_contagem_de(p_posicao, p_produto));
end $$;

-- Fecha a posição: o que não foi contado vira zero.
create or replace function public.inventario_concluir(p_operacao uuid, p_usuario uuid, p_posicao bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario); o public.inventario_posicoes; v_zeros int; v_pend jsonb; v_abertas int;
begin
  select * into o from public.inventario_posicoes where id = p_posicao for update;
  if not found then return '{"erro":"DADOS"}'; end if;
  if o.status = 'concluida' then return '{"ok":true,"repetida":true,"zeros":0}'; end if;
  perform 1 from public.inventario_sessoes where id = o.sessao_id and status = 'aberta' for share;
  if not found then return '{"erro":"SESSAO_FECHADA"}'; end if;
  -- "Sem localização" não é um lugar: só depois de percorrer a loja se sabe o que não apareceu.
  if o.tipo = 'sem_local' then
    select count(*) into v_abertas from public.inventario_posicoes where sessao_id = o.sessao_id and status <> 'concluida' and id <> o.id;
    if v_abertas > 0 then return jsonb_build_object('erro', 'SEM_LOCAL_POR_ULTIMO', 'faltam', v_abertas); end if;
  end if;
  -- Peça devolvida para cá e ainda não contada: virar zero perderia a peça.
  select jsonb_agg(jsonb_build_object('sku', sku, 'qtd', q)) into v_pend from (
    select p.sku, sum(r.quantidade) q from public.inventario_reposicionamentos r join public.inventario_produtos p on p.id = r.produto_id
    where r.posicao_destino = p_posicao and r.status = 'pendente' group by p.sku) x;
  if v_pend is not null then return jsonb_build_object('erro', 'FALTA_CONTAR_DEVOLVIDAS', 'itens', v_pend); end if;
  insert into public.inventario_contagens (sessao_id, posicao_id, produto_id, quantidade_contada, automatico, operador, operador_nome)
    select o.sessao_id, p_posicao, x.id, 0, true, p_usuario, v_nome from (
      select p.id from public.inventario_produtos p where o.tipo <> 'sacola' and p.posicao_id = p_posicao and p.classificacao <> 'servico'
      union select b.produto_id from public.inventario_sacolas_base b where b.posicao_id = p_posicao) x
    on conflict (posicao_id, produto_id) do nothing;
  get diagnostics v_zeros = row_count;
  update public.inventario_posicoes set status = 'concluida', iniciado_em = coalesce(iniciado_em, now()), concluido_em = now(), operador = p_usuario, operador_nome = v_nome, versao = versao + 1 where id = p_posicao;
  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, posicao_id, dados_anteriores, dados_novos, operador, operador_nome)
    values (p_operacao, o.sessao_id, 'posicao_concluida', 'posicao', p_posicao, jsonb_build_object('status', o.status), jsonb_build_object('status', 'concluida', 'zeros', v_zeros), p_usuario, v_nome);
  return jsonb_build_object('ok', true, 'zeros', v_zeros);
end $$;

-- Concluiu por engano: os zeros automáticos voltam a pendente; o que foi contado fica.
create or replace function public.inventario_reabrir(p_operacao uuid, p_usuario uuid, p_posicao bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario); o public.inventario_posicoes; n int;
begin
  select * into o from public.inventario_posicoes where id = p_posicao for update;
  if not found then return '{"erro":"DADOS"}'; end if;
  if o.status <> 'concluida' then return '{"ok":true,"repetida":true}'; end if;
  perform 1 from public.inventario_sessoes where id = o.sessao_id and status = 'aberta' for share;
  if not found then return '{"erro":"SESSAO_FECHADA"}'; end if;
  delete from public.inventario_contagens where posicao_id = p_posicao and automatico;
  get diagnostics n = row_count;
  update public.inventario_posicoes set status = 'em_contagem', concluido_em = null, operador = p_usuario, operador_nome = v_nome, versao = versao + 1 where id = p_posicao;
  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, posicao_id, dados_anteriores, dados_novos, operador, operador_nome)
    values (p_operacao, o.sessao_id, 'posicao_reaberta', 'posicao', p_posicao, '{"status":"concluida"}', jsonb_build_object('status', 'em_contagem', 'zeros_desfeitos', n), p_usuario, v_nome);
  return jsonb_build_object('ok', true);
end $$;

-- ───────────── devolver ao lugar certo ─────────────

create or replace function public.inventario_reposicionar(p_operacao uuid, p_usuario uuid, p_produto bigint, p_origem bigint, p_destino bigint, p_quantidade numeric, p_contada boolean, p_motivo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario); o public.inventario_posicoes; d public.inventario_posicoes; co public.inventario_contagens; cd public.inventario_contagens; v_status text;
begin
  -- Sempre na mesma ordem, para duas devoluções cruzadas não travarem uma à outra.
  perform 1 from public.inventario_posicoes where id in (p_origem, p_destino) order by id for update;
  select * into o from public.inventario_posicoes where id = p_origem;
  select * into d from public.inventario_posicoes where id = p_destino;
  if o.id is null or d.id is null or o.id = d.id or o.sessao_id <> d.sessao_id or d.tipo = 'sem_local' or coalesce(p_quantidade, 0) <= 0 or p_quantidade > 999999
    or not exists (select 1 from public.inventario_produtos where id = p_produto and sessao_id = o.sessao_id and classificacao <> 'servico') then return '{"erro":"DADOS"}'; end if;
  select status into v_status from public.inventario_reposicionamentos where id = p_operacao;
  if found then return jsonb_build_object('ok', true, 'repetida', true, 'status', v_status); end if;
  perform 1 from public.inventario_sessoes where id = o.sessao_id and status = 'aberta' for share;
  if not found then return '{"erro":"SESSAO_FECHADA"}'; end if;
  select * into co from public.inventario_contagens where posicao_id = p_origem and produto_id = p_produto;
  select * into cd from public.inventario_contagens where posicao_id = p_destino and produto_id = p_produto;
  if p_contada then
    if coalesce(co.quantidade_contada, 0) < p_quantidade then return jsonb_build_object('erro', 'ORIGEM_INSUFICIENTE', 'atual', public.inventario_contagem_de(p_origem, p_produto)); end if;
    update public.inventario_contagens set quantidade_contada = quantidade_contada - p_quantidade, versao = versao + 1, atualizado_em = now(), operador = p_usuario, operador_nome = v_nome where id = co.id;
  end if;
  if cd.id is not null or d.status = 'concluida' then
    v_status := 'aplicado';
    insert into public.inventario_contagens as k (sessao_id, posicao_id, produto_id, quantidade_contada, operador, operador_nome)
      values (o.sessao_id, p_destino, p_produto, p_quantidade, p_usuario, v_nome)
      on conflict (posicao_id, produto_id) do update set quantidade_contada = k.quantidade_contada + p_quantidade, automatico = false,
        versao = k.versao + 1, atualizado_em = now(), operador = excluded.operador, operador_nome = excluded.operador_nome;
  else
    v_status := 'pendente';
  end if;
  update public.inventario_posicoes set versao = versao + 1 where id in (p_origem, p_destino);
  update public.inventario_posicoes set status = 'em_contagem', iniciado_em = coalesce(iniciado_em, now()), operador = p_usuario, operador_nome = v_nome where id = p_origem and status = 'pendente';
  insert into public.inventario_reposicionamentos (id, sessao_id, produto_id, posicao_origem, posicao_destino, quantidade, status, contada_na_origem, origem_antes, origem_depois, destino_antes, destino_depois, operador, operador_nome, observacao)
    values (p_operacao, o.sessao_id, p_produto, p_origem, p_destino, p_quantidade, v_status, p_contada, co.quantidade_contada,
      case when p_contada then co.quantidade_contada - p_quantidade else co.quantidade_contada end, cd.quantidade_contada,
      case when v_status = 'aplicado' then coalesce(cd.quantidade_contada, 0) + p_quantidade end, p_usuario, v_nome, left(btrim(coalesce(p_motivo, '')), 300));
  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, posicao_id, posicao_destino, produto_id, dados_anteriores, dados_novos, operador, operador_nome)
    select p_operacao, sessao_id, 'reposicionamento', 'reposicionamento', p_origem, p_destino, p_produto,
      jsonb_build_object('origem', origem_antes, 'destino', destino_antes),
      jsonb_build_object('quantidade', quantidade, 'de', o.localizacao, 'para', d.localizacao, 'origem', origem_depois, 'destino', destino_depois, 'status', status, 'motivo', observacao), p_usuario, v_nome
    from public.inventario_reposicionamentos where id = p_operacao;
  return jsonb_build_object('ok', true, 'status', v_status, 'origem', public.inventario_contagem_de(p_origem, p_produto), 'destino', public.inventario_contagem_de(p_destino, p_produto));
end $$;

-- ───────────── abrir, concluir, cancelar (gestor) ─────────────

create or replace function public.inventario_status(p_usuario uuid, p_sessao bigint, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario, true); s public.inventario_sessoes; a int; b int;
begin
  select * into s from public.inventario_sessoes where id = p_sessao for update;
  if not found then return '{"erro":"DADOS"}'; end if;
  if s.status = p_status then return '{"ok":true}'; end if;
  if p_status = 'aberta' and s.status = 'preparando' then
    if s.data_base is null then return '{"erro":"BASE_INCOMPLETA"}'; end if;
    update public.inventario_sessoes set status = 'aberta', data_inicio = now() where id = p_sessao;
  elsif p_status = 'concluida' and s.status = 'aberta' then
    select count(*) into a from public.inventario_posicoes where sessao_id = p_sessao and status <> 'concluida';
    select count(*) into b from public.inventario_produtos where sessao_id = p_sessao and classificacao = 'duvidoso';
    if a > 0 or b > 0 then return jsonb_build_object('erro', 'FALTA_TERMINAR', 'posicoes', a, 'duvidosos', b); end if;
    update public.inventario_sessoes set status = 'concluida', data_conclusao = now() where id = p_sessao;
  elsif p_status = 'cancelada' and s.status in ('preparando', 'aberta') then
    update public.inventario_sessoes set status = 'cancelada', data_conclusao = now() where id = p_sessao;
  else return '{"erro":"DADOS"}'; end if;
  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, dados_anteriores, dados_novos, operador, operador_nome)
    values (gen_random_uuid(), p_sessao, 'sessao_' || p_status, 'sessao', jsonb_build_object('status', s.status), jsonb_build_object('status', p_status), p_usuario, v_nome);
  return '{"ok":true}';
end $$;

-- ───────────── leituras ─────────────

-- Conta por produto. Peça em sacola continua no saldo do Bling (gestor, 29/12/2026), então entra na comparação;
-- só não entra o que o Bling não tem no saldo (Hunter, compra sem entrada, já baixada).
create or replace function public.inventario_contas(p_sessao bigint)
returns table (produto_id bigint, posicoes numeric, sacolas numeric, esperado numeric, fora_do_saldo numeric, onde text, completo boolean, divergencia numeric)
language sql stable security definer set search_path = '' as $$
  with c as (
    select k.produto_id, sum(k.quantidade_contada) filter (where o.tipo <> 'sacola') posicoes, sum(k.quantidade_contada) filter (where o.tipo = 'sacola') sacolas,
      string_agg(o.localizacao || ' (' || trim_scale(k.quantidade_contada) || ')', ', ' order by o.tipo, o.ordem) filter (where k.quantidade_contada > 0) onde
    from public.inventario_contagens k join public.inventario_posicoes o on o.id = k.posicao_id where k.sessao_id = p_sessao group by 1
  ), b as (
    select x.produto_id, sum(x.quantidade_esperada) esperado, coalesce(sum(x.quantidade_esperada) filter (where not x.no_saldo), 0) fora, bool_and(o.status = 'concluida') pronto
    from public.inventario_sacolas_base x join public.inventario_posicoes o on o.id = x.posicao_id where x.sessao_id = p_sessao group by 1
  )
  select p.id, c.posicoes, c.sacolas, coalesce(b.esperado, 0), coalesce(b.fora, 0), coalesce(c.onde, ''), t.completo,
    case when t.completo and p.saldo_bling is not null then coalesce(c.posicoes, 0) + greatest(coalesce(c.sacolas, 0) - coalesce(b.fora, 0), 0) - p.saldo_bling end
  from public.inventario_produtos p left join public.inventario_posicoes h on h.id = p.posicao_id left join c on c.produto_id = p.id left join b on b.produto_id = p.id
  cross join lateral (select (h.id is null or h.status = 'concluida') and coalesce(b.pronto, true)
    and not exists (select 1 from public.inventario_reposicionamentos r where r.produto_id = p.id and r.status = 'pendente') as completo) t
  where p.sessao_id = p_sessao and p.classificacao <> 'servico';
$$;

create or replace function public.inventario_painel(p_sessao bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with contas as materialized (select * from public.inventario_contas(p_sessao)),
  itens as (
    select posicao_id, id produto_id from public.inventario_produtos where sessao_id = p_sessao and classificacao <> 'servico' and posicao_id is not null
    union select posicao_id, produto_id from public.inventario_sacolas_base where sessao_id = p_sessao
  ), n as (select posicao_id, count(*) n from itens group by 1),
  k as (select posicao_id, count(*) n from public.inventario_contagens where sessao_id = p_sessao group by 1),
  d as (select posicao_destino, count(*) n from public.inventario_reposicionamentos where sessao_id = p_sessao and status = 'pendente' group by 1)
  select jsonb_build_object(
    'sessao', (select jsonb_build_object('id', id, 'nome', nome, 'ensaio', ensaio, 'status', status, 'base', data_base, 'inicio', data_inicio, 'fim', data_conclusao) from public.inventario_sessoes where id = p_sessao),
    'posicoes', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'g', o.grupo, 'l', o.localizacao, 't', o.tipo, 'os', o.ordem_servico, 's', o.status, 'v', o.versao,
        'por', o.operador_nome, 'em', o.concluido_em, 'n', coalesce(n.n, 0), 'c', coalesce(k.n, 0), 'd', coalesce(d.n, 0)) order by o.ordem, o.id)
      from public.inventario_posicoes o left join n on n.posicao_id = o.id left join k on k.posicao_id = o.id left join d on d.posicao_destino = o.id where o.sessao_id = p_sessao), '[]'),
    'skus', (select count(*) from contas),
    'conferidos', (select count(distinct produto_id) from public.inventario_contagens where sessao_id = p_sessao),
    'fora', (select count(*) from (
      select c.produto_id from public.inventario_contagens c join public.inventario_produtos p on p.id = c.produto_id join public.inventario_posicoes o on o.id = c.posicao_id
        where c.sessao_id = p_sessao and c.quantidade_contada > 0 and o.tipo = 'posicao' and p.posicao_id <> c.posicao_id
      union select produto_id from public.inventario_reposicionamentos where sessao_id = p_sessao) x),
    'reposicionamentos', (select count(*) from public.inventario_reposicionamentos where sessao_id = p_sessao),
    'divergencias', (select count(*) from contas where divergencia <> 0),
    'semLocal', (select count(*) from public.inventario_produtos p join public.inventario_posicoes o on o.id = p.posicao_id where p.sessao_id = p_sessao and o.tipo = 'sem_local' and p.classificacao <> 'servico'),
    'duvidosos', (select count(*) from public.inventario_produtos where sessao_id = p_sessao and classificacao = 'duvidoso'),
    'servicos', (select count(*) from public.inventario_produtos where sessao_id = p_sessao and classificacao = 'servico')
  );
$$;

create or replace function public.inventario_item(p public.inventario_produtos, p_posicao bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'sku', p.sku, 'nome', p.descricao, 'local', p.localizacao_normalizada, 'original', p.localizacao_original, 'pos', p.posicao_id,
    'casa', (select localizacao from public.inventario_posicoes where id = p.posicao_id), 'bling', p.saldo_bling, 'cls', p.classificacao,
    'esperado', (select sum(quantidade_esperada) from public.inventario_sacolas_base where produto_id = p.id and posicao_id = p_posicao),
    'sacolas', coalesce((select jsonb_agg(jsonb_build_object('s', sacola, 'os', ordem_servico, 'q', quantidade_esperada, 'o', origem, 'b', no_saldo) order by sacola) from public.inventario_sacolas_base where produto_id = p.id), '[]'),
    'devolvidas', (select sum(quantidade) from public.inventario_reposicionamentos where produto_id = p.id and posicao_destino = p_posicao and status = 'pendente'),
    'saiu', (select sum(quantidade) from public.inventario_reposicionamentos where produto_id = p.id and posicao_origem = p_posicao),
    'outros', coalesce((select jsonb_agg(jsonb_build_object('l', o.localizacao, 'q', c.quantidade_contada)) from public.inventario_contagens c join public.inventario_posicoes o on o.id = c.posicao_id where c.produto_id = p.id and c.posicao_id <> p_posicao and c.quantidade_contada > 0), '[]'),
    'cont', public.inventario_contagem_de(p_posicao, p.id));
$$;

create or replace function public.inventario_posicao(p_posicao bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'versao', o.versao, 'status', o.status, 'itens', coalesce((
    select jsonb_agg(public.inventario_item(p, o.id) order by p.sku, p.id) from public.inventario_produtos p
    where p.sessao_id = o.sessao_id and p.classificacao <> 'servico' and p.id in (
      select id from public.inventario_produtos where posicao_id = o.id
      union select produto_id from public.inventario_sacolas_base where posicao_id = o.id
      union select produto_id from public.inventario_contagens where posicao_id = o.id
      union select produto_id from public.inventario_reposicionamentos where o.id in (posicao_origem, posicao_destino))), '[]'))
  from public.inventario_posicoes o where o.id = p_posicao;
$$;

-- p_palavras já vem do servidor; todas têm que aparecer no código ou na descrição.
create or replace function public.inventario_buscar(p_sessao bigint, p_chave text, p_palavras text[], p_posicao bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.inventario_item(p, p_posicao) order by z.nota, p.sku, p.id), '[]') from (
    select q.id, case when q.chave = p_chave then 0 when p_chave <> '' and q.chave like p_chave || '%' then 1 else 2 end nota
    from public.inventario_produtos q where q.sessao_id = p_sessao and q.classificacao <> 'servico'
      and ((p_chave <> '' and q.chave like '%' || p_chave || '%')
        or (cardinality(p_palavras) > 0 and not exists (select 1 from unnest(p_palavras) w where strpos(translate(lower(q.descricao || ' ' || q.sku), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), w) = 0)))
    order by nota, q.sku, q.id limit 30) z
  join public.inventario_produtos p on p.id = z.id;
$$;

create or replace function public.inventario_historico_ler(p_sessao bigint, p_posicao bigint, p_produto bigint, p_antes bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'tipo', h.tipo_evento, 'pos', o.localizacao, 'para', d.localizacao, 'sku', p.sku, 'nome', p.descricao, 'antes', h.dados_anteriores, 'depois', h.dados_novos, 'por', h.operador_nome, 'em', h.data_hora) order by h.id desc), '[]')
  from (select * from public.inventario_historico where sessao_id = p_sessao and (p_posicao is null or p_posicao in (posicao_id, posicao_destino)) and (p_produto is null or produto_id = p_produto) and (p_antes is null or id < p_antes) order by id desc limit 100) h
  left join public.inventario_posicoes o on o.id = h.posicao_id left join public.inventario_posicoes d on d.id = h.posicao_destino left join public.inventario_produtos p on p.id = h.produto_id;
$$;

create or replace function public.inventario_relatorio(p_sessao bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'produtos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'id', p.produto_id_bling, 'nome', p.descricao, 'original', p.localizacao_original, 'local', o.localizacao, 'normalizada', p.localizacao_normalizada, 'onde', c.onde,
        'bling', p.saldo_bling, 'esperado', c.esperado, 'fora', c.fora_do_saldo, 'sacolas', c.sacolas, 'posicoes', c.posicoes, 'completo', c.completo, 'dif', c.divergencia, 'cls', p.classificacao, 'statusPos', o.status, 'rep', r.t, 'pend', r.pend) order by o.ordem, p.sku)
      from public.inventario_contas(p_sessao) c join public.inventario_produtos p on p.id = c.produto_id left join public.inventario_posicoes o on o.id = p.posicao_id
      left join (select x.produto_id, string_agg(trim_scale(x.quantidade) || ' de ' || a.localizacao || ' para ' || b.localizacao, '; ' order by x.data_hora) t, sum(x.quantidade) filter (where x.status = 'pendente') pend
        from public.inventario_reposicionamentos x join public.inventario_posicoes a on a.id = x.posicao_origem join public.inventario_posicoes b on b.id = x.posicao_destino where x.sessao_id = p_sessao group by 1) r on r.produto_id = p.id), '[]'),
    'reposicionamentos', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'sku', p.sku, 'produto', p.produto_id_bling, 'nome', p.descricao, 'de', a.localizacao, 'para', b.localizacao, 'qtd', x.quantidade, 'status', x.status, 'contada', x.contada_na_origem,
        'oa', x.origem_antes, 'od', x.origem_depois, 'da', x.destino_antes, 'dd', x.destino_depois, 'por', x.operador_nome, 'em', x.data_hora, 'motivo', x.observacao) order by x.data_hora)
      from public.inventario_reposicionamentos x join public.inventario_produtos p on p.id = x.produto_id join public.inventario_posicoes a on a.id = x.posicao_origem join public.inventario_posicoes b on b.id = x.posicao_destino where x.sessao_id = p_sessao), '[]'),
    'contagens', coalesce((select jsonb_agg(jsonb_build_object('pos', o.localizacao, 'os', o.ordem_servico, 'sku', p.sku, 'nome', p.descricao, 'qtd', c.quantidade_contada, 'auto', c.automatico, 'por', c.operador_nome, 'em', c.atualizado_em) order by o.ordem, p.sku)
      from public.inventario_contagens c join public.inventario_posicoes o on o.id = c.posicao_id join public.inventario_produtos p on p.id = c.produto_id where c.sessao_id = p_sessao), '[]')
  );
$$;

-- O que o gestor precisa validar antes de abrir e antes de fechar.
create or replace function public.inventario_validar(p_sessao bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'duvidosos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'sku', sku, 'nome', descricao, 'bling', saldo_bling) order by sku) from (select * from public.inventario_produtos where sessao_id = p_sessao and classificacao = 'duvidoso' order by sku limit 300) x), '[]'),
    'semCadastro', coalesce((select jsonb_agg(jsonb_build_object('sku', sku, 'nome', descricao) order by sku) from public.inventario_produtos where sessao_id = p_sessao and classificacao = 'sem_cadastro'), '[]'),
    'gav', coalesce((select jsonb_agg(jsonb_build_object('sku', sku, 'original', localizacao_original, 'local', localizacao_normalizada) order by sku) from public.inventario_produtos where sessao_id = p_sessao and localizacao_original ~* 'GAV'), '[]'),
    'semSaldo', (select count(*) from public.inventario_produtos where sessao_id = p_sessao and saldo_bling is null and classificacao in ('inventariar', 'duvidoso')),
    'negativos', (select count(*) from public.inventario_produtos where sessao_id = p_sessao and saldo_bling < 0 and classificacao <> 'servico'),
    'repetidos', coalesce((select jsonb_agg(jsonb_build_object('skus', s, 'n', n)) from (select string_agg(sku, ' | ' order by id) s, count(*) n from public.inventario_produtos where sessao_id = p_sessao and classificacao <> 'servico' and chave <> '' group by chave having count(*) > 1 order by chave limit 200) x), '[]')
  );
$$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'inventario\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f);
    if f::text !~ '(trava_|_quem|_preparando|_contas|_item|_contagem_de)' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

commit;
