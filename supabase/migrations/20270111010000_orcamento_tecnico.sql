-- Orçamento técnico no BSH Flow, de "Em aberto" até "Orçada" (diretrizes do gestor, 01/01/2027).
--
-- Cria rascunhos, versões que nunca são apagadas, a vez exclusiva de gravação por OS, a fila de envio ao Bling,
-- a localização da máquina com histórico, as autorizações de envio ao cliente e a cópia local de peças.
-- Tabelas novas, todas com RLS ligado e SEM política: só o servidor lê e grava, depois de conferir quem está logado.
-- Das tabelas atuais só revisoes_ia ganha uma coluna (o conteúdo que a IA revisou), e nada é ligado: o módulo começa DESLIGADO (parametros_loja.orcamento_tecnico).
-- Não há reserva, baixa nem compra de peça. Pode rodar de novo sem problema.
--
-- Desfazer (apaga os orçamentos técnicos feitos no sistema):
--   drop table if exists public.os_autorizacoes, public.os_fila, public.orcamento_versoes, public.orcamentos_tecnicos,
--     public.os_travas, public.os_localizacoes, public.pecas_base cascade;
--   drop function if exists public.os_trava_pegar(bigint, text, int), public.os_trava_soltar(bigint, text),
--     public.orc_editar(bigint, text, uuid, text, boolean), public.orc_salvar(bigint, text, int, jsonb),
--     public.orc_concluir(bigint, text, uuid, text, int, jsonb, jsonb, text, numeric, jsonb),
--     public.orc_reabrir(bigint, text, uuid, text, jsonb, jsonb), public.orc_versao_comercial(bigint, text, jsonb, jsonb, text, numeric),
--     public.os_local_mudar(bigint, text, uuid, text, boolean), public.os_obs_na_fila(bigint), public.fila_pegar(text, bigint), public.fila_fechar(bigint, text, text, text, int, jsonb),
--     public.os_autorizar(bigint, bigint, text, numeric, jsonb, uuid, text), public.orc_nao_muda(), public.pecas_base_gravar(jsonb, timestamptz, boolean);
--   alter table public.revisoes_ia drop column if exists impressao;
--   delete from public.parametros_loja where chave = 'orcamento_tecnico';

begin;

-- ───────────── a vez de cada OS ─────────────
-- Quem vai gravar numa OS pega a vez. Vale para a fila, a Revisão IA, a Oficina e qualquer outro recurso.
create table if not exists public.os_travas (
  bling_id bigint primary key,
  dono text not null,
  ate timestamptz not null
);
create or replace function public.os_trava_pegar(p_bling bigint, p_dono text, p_segundos int default 180)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into public.os_travas as t (bling_id, dono, ate) values (p_bling, p_dono, now() + make_interval(secs => p_segundos))
  on conflict (bling_id) do update set dono = excluded.dono, ate = excluded.ate where t.ate < now() or t.dono = excluded.dono;
  return found;
end $$;
create or replace function public.os_trava_soltar(p_bling bigint, p_dono text)
returns void language sql security definer set search_path = '' as $$
  delete from public.os_travas where bling_id = p_bling and dono = p_dono;
$$;

-- ───────────── rascunho e versões ─────────────
create table if not exists public.orcamentos_tecnicos (
  bling_id bigint primary key references public.os_bling (bling_id) on delete restrict,
  numero text not null,
  -- rascunho: o técnico ainda mexe. concluido: terminou o trabalho dele, com ou sem o Bling no ar.
  estado text not null default 'rascunho' check (estado in ('rascunho', 'concluido')),
  -- Separado de propósito: "orçamento concluído" não é "gravado no Bling".
  envio text not null default 'nada' check (envio in ('nada', 'fila', 'confirmado', 'divergente')),
  conteudo jsonb not null,
  -- Como a OS estava no Bling quando o orçamento começou: se mudar por lá, o envio não grava por cima.
  base jsonb not null,
  revisao int not null default 0,
  versao int not null default 0,
  -- Peças sem cadastro ou sem preço: [{uid, tipo, texto, codigo, nome, resolvida?}]. pendencias = quantas faltam.
  pendentes jsonb not null default '[]'::jsonb,
  pendencias int not null default 0,
  conferido_em timestamptz,
  editor text, editor_usuario uuid references public.usuarios (id), editor_nome text, editor_ate timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  concluido_em timestamptz
);
create table if not exists public.orcamento_versoes (
  id bigint generated always as identity primary key,
  bling_id bigint not null references public.orcamentos_tecnicos (bling_id) on delete restrict,
  versao int not null,
  tipo text not null check (tipo in ('tecnica', 'comercial')),
  conteudo jsonb not null,
  canonico jsonb not null,
  impressao text not null,
  total numeric(12, 2) not null,
  pendencias int not null default 0,
  autor text not null,
  usuario_id uuid references public.usuarios (id),
  em timestamptz not null default now(),
  unique (bling_id, versao)
);
create or replace function public.orc_nao_muda() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Versão de orçamento não pode ser alterada nem apagada.'; end $$;
drop trigger if exists orcamento_versoes_fixa on public.orcamento_versoes;
create trigger orcamento_versoes_fixa before update or delete on public.orcamento_versoes for each row execute function public.orc_nao_muda();

-- ───────────── fila de envio ─────────────
create table if not exists public.os_fila (
  id bigint generated always as identity primary key,
  bling_id bigint not null,
  tipo text not null check (tipo in ('orcamento', 'obs')),
  versao_id bigint references public.orcamento_versoes (id),
  estado text not null default 'pendente' check (estado in ('pendente', 'enviando', 'feito', 'divergente', 'cancelado')),
  tentativas int not null default 0,
  proxima_em timestamptz not null default now(),
  erro text,
  detalhe jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (tipo <> 'orcamento' or versao_id is not null)
);
-- A mesma versão nunca entra duas vezes, e só um envio de cada tipo espera por OS.
create unique index if not exists os_fila_versao on public.os_fila (versao_id) where versao_id is not null and estado <> 'cancelado';
create unique index if not exists os_fila_uma_por_tipo on public.os_fila (bling_id, tipo) where estado in ('pendente', 'enviando');
create unique index if not exists os_fila_um_enviando on public.os_fila (bling_id) where estado = 'enviando';
create index if not exists os_fila_proxima on public.os_fila (proxima_em) where estado in ('pendente', 'enviando');

-- Pega a edição: livre, vencida, da mesma aba, ou à força (a mesma pessoa em outra aba, ou o gestor).
create or replace function public.orc_editar(p_bling bigint, p_editor text, p_usuario uuid, p_nome text, p_forcar boolean default false)
returns public.orcamentos_tecnicos language plpgsql security definer set search_path = '' as $$
declare r public.orcamentos_tecnicos;
begin
  update public.orcamentos_tecnicos set editor = p_editor, editor_usuario = p_usuario, editor_nome = p_nome, editor_ate = now() + interval '15 minutes'
   where bling_id = p_bling and estado = 'rascunho' and (p_forcar or editor is null or editor = p_editor or editor_ate < now());
  select * into r from public.orcamentos_tecnicos where bling_id = p_bling;
  return r;
end $$;

-- Salva o rascunho. Devolve a revisão nova; recusa quem perdeu a edição ou está com uma cópia velha.
create or replace function public.orc_salvar(p_bling bigint, p_editor text, p_revisao int, p_conteudo jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare r public.orcamentos_tecnicos;
begin
  select * into r from public.orcamentos_tecnicos where bling_id = p_bling for update;
  if not found then raise exception 'ORC_SEM_RASCUNHO'; end if;
  if r.estado <> 'rascunho' then raise exception 'ORC_CONCLUIDO'; end if;
  if r.editor is distinct from p_editor then raise exception 'ORC_OUTRO_EDITOR'; end if;
  -- Resposta que se perdeu no caminho: o mesmo conteúdo de novo não é conflito.
  if r.revisao = p_revisao + 1 and r.conteudo = p_conteudo then return r.revisao; end if;
  if r.revisao <> p_revisao then raise exception 'ORC_REVISAO_VELHA'; end if;
  update public.orcamentos_tecnicos set conteudo = p_conteudo, revisao = revisao + 1, editor_ate = now() + interval '15 minutes', atualizado_em = now() where bling_id = p_bling;
  return p_revisao + 1;
end $$;

-- Conclui: versão técnica, fila e estado na mesma transação. Ou grava tudo, ou nada.
create or replace function public.orc_concluir(p_bling bigint, p_editor text, p_usuario uuid, p_autor text, p_revisao int, p_conteudo jsonb, p_canonico jsonb, p_impressao text, p_total numeric, p_pendentes jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare r public.orcamentos_tecnicos; v bigint;
begin
  perform public.orc_salvar(p_bling, p_editor, p_revisao, p_conteudo);
  select * into r from public.orcamentos_tecnicos where bling_id = p_bling;
  insert into public.orcamento_versoes (bling_id, versao, tipo, conteudo, canonico, impressao, total, pendencias, autor, usuario_id)
  values (p_bling, r.versao + 1, 'tecnica', p_conteudo, p_canonico, p_impressao, p_total, jsonb_array_length(p_pendentes), p_autor, p_usuario) returning id into v;
  insert into public.os_fila (bling_id, tipo, versao_id) values (p_bling, 'orcamento', v);
  update public.orcamentos_tecnicos set estado = 'concluido', envio = 'fila', versao = r.versao + 1, pendentes = p_pendentes, pendencias = jsonb_array_length(p_pendentes), conferido_em = null, concluido_em = now(), atualizado_em = now(),
    editor = null, editor_usuario = null, editor_nome = null, editor_ate = null where bling_id = p_bling;
  return v;
end $$;

-- Reabre para corrigir: cancela o que ainda não foi enviado. Com envio em andamento, espera.
create or replace function public.orc_reabrir(p_bling bigint, p_editor text, p_usuario uuid, p_nome text, p_conteudo jsonb, p_base jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.orcamentos_tecnicos where bling_id = p_bling for update;
  if exists (select 1 from public.os_fila where bling_id = p_bling and tipo = 'orcamento' and estado = 'enviando') then raise exception 'ORC_ENVIANDO'; end if;
  update public.os_fila set estado = 'cancelado', erro = 'Reaberto para correção', atualizado_em = now() where bling_id = p_bling and tipo = 'orcamento' and estado in ('pendente', 'divergente');
  update public.orcamentos_tecnicos set estado = 'rascunho', envio = 'nada', conteudo = coalesce(p_conteudo, conteudo), base = coalesce(p_base, base), revisao = revisao + 1, atualizado_em = now(),
    editor = p_editor, editor_usuario = p_usuario, editor_nome = p_nome, editor_ate = now() + interval '15 minutes' where bling_id = p_bling and estado = 'concluido';
  if not found then raise exception 'ORC_NAO_CONCLUIDO'; end if;
end $$;

-- O consultor mudou a OS no Bling depois de Orçada: vira versão comercial e anula a autorização anterior.
create or replace function public.orc_versao_comercial(p_bling bigint, p_autor text, p_conteudo jsonb, p_canonico jsonb, p_impressao text, p_total numeric)
returns bigint language plpgsql security definer set search_path = '' as $$
declare r public.orcamentos_tecnicos; u public.orcamento_versoes; v bigint;
begin
  select * into r from public.orcamentos_tecnicos where bling_id = p_bling for update;
  if not found or r.estado <> 'concluido' or r.envio <> 'confirmado' then return null; end if;
  select * into u from public.orcamento_versoes where bling_id = p_bling order by versao desc limit 1;
  if u.impressao = p_impressao then return null; end if;
  insert into public.orcamento_versoes (bling_id, versao, tipo, conteudo, canonico, impressao, total, pendencias, autor)
  values (p_bling, r.versao + 1, 'comercial', p_conteudo, p_canonico, p_impressao, p_total, r.pendencias, p_autor) returning id into v;
  update public.orcamentos_tecnicos set versao = r.versao + 1, atualizado_em = now() where bling_id = p_bling;
  update public.os_autorizacoes set anulada_em = now(), anulada_motivo = 'O orçamento mudou no Bling depois da liberação.' where bling_id = p_bling and anulada_em is null and impressao <> p_impressao;
  return v;
end $$;

-- ───────────── localização ─────────────
create table if not exists public.os_localizacoes (
  id bigint generated always as identity primary key,
  bling_id bigint not null references public.os_bling (bling_id) on delete restrict,
  local text not null check (char_length(btrim(local)) between 1 and 20),
  autor text not null,
  usuario_id uuid references public.usuarios (id),
  em timestamptz not null default now(),
  saiu_em timestamptz
);
create unique index if not exists os_localizacoes_atual on public.os_localizacoes (bling_id) where saiu_em is null;
create index if not exists os_localizacoes_os on public.os_localizacoes (bling_id, em desc);
-- Pede que as linhas do sistema nas observações internas sejam escritas de novo. Um pedido só por OS.
create or replace function public.os_obs_na_fila(p_bling bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Um envio que já saiu pode não levar a novidade: volta para pendente e vai de novo.
  update public.os_fila set estado = 'pendente', proxima_em = now() where bling_id = p_bling and tipo = 'obs' and estado in ('pendente', 'enviando');
  if not found then insert into public.os_fila (bling_id, tipo) values (p_bling, 'obs'); end if;
end $$;
-- Guarda a posição nova com histórico e, com o módulo ligado para a OS, põe a linha das observações na fila.
create or replace function public.os_local_mudar(p_bling bigint, p_autor text, p_usuario uuid, p_local text, p_fila boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare l text := upper(btrim(p_local));
begin
  perform pg_advisory_xact_lock(hashtextextended('os_local', p_bling));
  if exists (select 1 from public.os_localizacoes where bling_id = p_bling and saiu_em is null and local = l) then return false; end if;
  update public.os_localizacoes set saiu_em = now() where bling_id = p_bling and saiu_em is null;
  insert into public.os_localizacoes (bling_id, local, autor, usuario_id) values (p_bling, l, p_autor, p_usuario);
  if p_fila then perform public.os_obs_na_fila(p_bling); end if;
  return true;
end $$;

-- ───────────── pegar e fechar envios ─────────────
-- Entrega um envio por vez, com a vez da OS. O que ficou "enviando" e perdeu a vez (queda) volta a ser entregue.
create or replace function public.fila_pegar(p_dono text, p_bling bigint default null)
returns setof public.os_fila language plpgsql security definer set search_path = '' as $$
declare f public.os_fila;
begin
  for f in
    select q.* from public.os_fila q
     where q.estado in ('pendente', 'enviando') and q.proxima_em <= now() and (p_bling is null or q.bling_id = p_bling)
       and not exists (select 1 from public.os_travas t where t.bling_id = q.bling_id and t.ate >= now())
       and not exists (select 1 from public.os_fila o where o.bling_id = q.bling_id and o.id < q.id and o.estado in ('pendente', 'enviando'))
     order by q.proxima_em, q.id limit 20 for update of q skip locked
  loop
    if public.os_trava_pegar(f.bling_id, p_dono, 180) then
      update public.os_fila set estado = 'enviando', tentativas = tentativas + 1, atualizado_em = now() where id = f.id returning * into f;
      return next f;
      return;
    end if;
  end loop;
end $$;
-- Fecha o envio e solta a vez. Quem perdeu a vez não fecha nada.
create or replace function public.fila_fechar(p_id bigint, p_dono text, p_estado text, p_erro text, p_minutos int, p_detalhe jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare f public.os_fila;
begin
  select * into f from public.os_fila where id = p_id for update;
  if not exists (select 1 from public.os_travas where bling_id = f.bling_id and dono = p_dono) then return false; end if;
  -- Voltou para pendente no meio do caminho (posição nova): fica para a próxima volta.
  if f.estado = 'enviando' then
    update public.os_fila set estado = p_estado, erro = left(p_erro, 1000), detalhe = coalesce(p_detalhe, detalhe), atualizado_em = now(), proxima_em = now() + make_interval(mins => coalesce(p_minutos, 0)) where id = p_id;
    if f.tipo = 'orcamento' and p_estado in ('feito', 'divergente') then
      update public.orcamentos_tecnicos set envio = case p_estado when 'feito' then 'confirmado' else 'divergente' end, atualizado_em = now() where bling_id = f.bling_id;
    end if;
  end if;
  perform public.os_trava_soltar(f.bling_id, p_dono);
  return true;
end $$;

-- ───────────── autorização de envio ao cliente ─────────────
-- Vale para TODAS as OS, com ou sem orçamento técnico no sistema. Ligada ao conteúdo, não à situação.
create table if not exists public.os_autorizacoes (
  id bigint generated always as identity primary key,
  bling_id bigint not null,
  versao_id bigint references public.orcamento_versoes (id),
  revisao_id bigint,
  impressao text not null,
  canonico jsonb not null,
  total numeric(12, 2) not null,
  responsavel text not null,
  usuario_id uuid references public.usuarios (id),
  em timestamptz not null default now(),
  anulada_em timestamptz,
  anulada_motivo text
);
create unique index if not exists os_autorizacoes_valida on public.os_autorizacoes (bling_id) where anulada_em is null;
create or replace function public.os_autorizar(p_bling bigint, p_revisao bigint, p_impressao text, p_total numeric, p_canonico jsonb, p_usuario uuid, p_nome text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('os_autorizar', p_bling));
  update public.os_autorizacoes set anulada_em = now(), anulada_motivo = 'Nova liberação.' where bling_id = p_bling and anulada_em is null;
  insert into public.os_autorizacoes (bling_id, versao_id, revisao_id, impressao, canonico, total, responsavel, usuario_id)
  values (p_bling, (select id from public.orcamento_versoes where bling_id = p_bling and impressao = p_impressao order by versao desc limit 1), p_revisao, p_impressao, p_canonico, p_total, p_nome, p_usuario) returning id into v;
  return v;
end $$;

-- O conteúdo que a Revisão IA analisou: se mudar depois, a liberação pede nova revisão.
alter table public.revisoes_ia add column if not exists impressao text;

-- ───────────── cópia local das peças do Bling ─────────────
create table if not exists public.pecas_base (
  produto_id bigint primary key,
  codigo text not null default '',
  chave text not null default '',
  nome text not null default '',
  preco numeric(12, 2),
  fisico numeric(14, 3),
  virtual numeric(14, 3),
  ativo boolean not null default true,
  -- Aviso do Bling fora de ordem não pode trazer de volta um dado velho.
  cadastro_em timestamptz not null default now(),
  saldo_em timestamptz
);
create index if not exists pecas_base_chave on public.pecas_base (chave) where ativo;
-- Grava o que o Bling contou às `p_em`. Campo ausente não apaga o que já havia, e dado mais velho nunca vence o mais novo.
-- p_completa = passada por todos os produtos ativos: o que não veio nela saiu do cadastro.
create or replace function public.pecas_base_gravar(p_itens jsonb, p_em timestamptz, p_completa boolean default false)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.pecas_base as b (produto_id, codigo, chave, nome, preco, fisico, virtual, ativo, cadastro_em, saldo_em)
  select (i->>'id')::bigint, coalesce(i->>'codigo', ''), coalesce(i->>'chave', ''), coalesce(i->>'nome', ''), (i->>'preco')::numeric, (i->>'fisico')::numeric, (i->>'virtual')::numeric,
    coalesce((i->>'ativo')::boolean, true), case when i ? 'codigo' then p_em else '-infinity' end, case when i ? 'virtual' or i ? 'fisico' then p_em end
  from jsonb_array_elements(p_itens) i
  on conflict (produto_id) do update set
    codigo = case when excluded.cadastro_em >= b.cadastro_em then excluded.codigo else b.codigo end,
    chave = case when excluded.cadastro_em >= b.cadastro_em then excluded.chave else b.chave end,
    nome = case when excluded.cadastro_em >= b.cadastro_em then excluded.nome else b.nome end,
    preco = case when excluded.cadastro_em >= b.cadastro_em then coalesce(excluded.preco, b.preco) else b.preco end,
    ativo = case when excluded.cadastro_em >= b.cadastro_em then excluded.ativo else b.ativo end,
    cadastro_em = greatest(excluded.cadastro_em, b.cadastro_em),
    fisico = case when excluded.saldo_em >= coalesce(b.saldo_em, '-infinity') then coalesce(excluded.fisico, b.fisico) else b.fisico end,
    virtual = case when excluded.saldo_em >= coalesce(b.saldo_em, '-infinity') then coalesce(excluded.virtual, b.virtual) else b.virtual end,
    saldo_em = greatest(excluded.saldo_em, b.saldo_em);
  get diagnostics n = row_count;
  if p_completa then update public.pecas_base set ativo = false where cadastro_em < p_em and ativo; end if;
  return n;
end $$;

do $$
declare t text; f text;
begin
  foreach t in array array['os_travas', 'orcamentos_tecnicos', 'orcamento_versoes', 'os_fila', 'os_localizacoes', 'os_autorizacoes', 'pecas_base'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
    and p.proname in ('os_trava_pegar', 'os_trava_soltar', 'orc_editar', 'orc_salvar', 'orc_concluir', 'orc_reabrir', 'orc_versao_comercial', 'os_local_mudar', 'os_obs_na_fila', 'fila_pegar', 'fila_fechar', 'os_autorizar', 'pecas_base_gravar') loop
    execute format('revoke all on function %s from anon, authenticated, public', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Tudo desligado: o gestor liga por OS no piloto.
insert into public.parametros_loja (chave, valor) values ('orcamento_tecnico', '{"modo": "desligado", "so_os": [], "protecao": false, "consultores": []}'::jsonb) on conflict (chave) do nothing;

commit;
