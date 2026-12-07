-- =====================================================================
-- Pedaço 4 (parte 2): o que o sistema LÊ do Bling
-- Sistema de OS da BSH Norte — migração 0005
--
-- Spec da recepção v0.13: CA-04 (cliente que só existe no Bling vem para
-- a base nova com o mesmo ID, sem criar nada no Bling), tabela de
-- serviços e preços do Bling, e CA-12 (retorno: 90 dias contados da
-- CONCLUSÃO da OS anterior; sem mau uso, sem taxa).
--
-- O servidor lê o Bling (só GET) e guarda cópias aqui:
--   * servicos_bling  — serviços (produtos tipo S) e preços. Todos leem.
--   * contatos_bling  — contatos achados numa busca. Ninguém lê direto:
--                       só as funções de importar/ligar cliente usam.
--   * os_bling        — OS anteriores do cliente (com data de conclusão,
--                       serviços e peças). Todos leem.
-- Só o servidor (service_role) grava nessas cópias. Nada é escrito no Bling.
--
-- Regras novas no atendimento:
--   * Serviço escolhido da tabela do Bling: descrição e valor da mão de
--     obra vêm do Bling (o atendente não muda o valor). Sem serviço do
--     Bling, continua o valor digitado (provisório para serviço que não
--     está cadastrado).
--   * Retorno ligado a uma OS do Bling com data de conclusão: o banco
--     calcula "dentro de 90 dias" sozinho (hora de Manaus). Sem data de
--     conclusão, o atendente decide (como antes).
--
-- Como desfazer (somente em DEV):
--   drop function if exists public.importar_cliente_bling(bigint), public.ligar_cliente_bling(uuid, bigint),
--     public.vincular_os_anterior(uuid, bigint), public.desvincular_os_anterior(uuid);
--   alter table public.ordens_servico drop column if exists servico_bling_id,
--     drop column if exists os_anterior_bling_id, drop column if exists os_anterior_conclusao,
--     drop column if exists retorno_prazo_fonte;
--   drop table if exists public.servicos_bling, public.contatos_bling, public.os_bling;
--   (e recriar public.preparar_os() como na migração 0003)
-- =====================================================================

create table public.servicos_bling (
  bling_id      bigint primary key,
  codigo        text,
  nome          text not null,
  preco         numeric(10, 2) not null default 0,
  ativo         boolean not null default true,
  atualizado_em timestamptz not null default now()
);
comment on table public.servicos_bling is 'Cópia dos serviços (produtos tipo S) do Bling. Só o servidor grava.';

create table public.contatos_bling (
  bling_id   bigint primary key,
  nome       text not null,
  tipo       text,
  documento  text,
  celular    text,
  telefone   text,
  lido_em    timestamptz not null default now()
);
comment on table public.contatos_bling is 'Contatos do Bling achados em buscas. Só o servidor grava; ninguém lê direto.';

create table public.os_bling (
  bling_id            bigint primary key,
  numero              text not null,
  contato_bling_id    bigint,
  data                date,
  data_conclusao      date,
  situacao_id         bigint,
  situacao_nome       text,
  equipamento         text,
  numero_serie        text,
  problema            text,
  observacoes_servico text,
  servicos            jsonb not null default '[]'::jsonb,
  pecas               jsonb not null default '[]'::jsonb,
  total               numeric(12, 2),
  lido_em             timestamptz not null default now()
);
create index os_bling_contato on public.os_bling (contato_bling_id, data desc);
comment on table public.os_bling is 'Cópia de OS do Bling (para retorno de serviço). Só o servidor grava.';

alter table public.servicos_bling enable row level security;
alter table public.contatos_bling enable row level security;
alter table public.os_bling enable row level security;
revoke all on public.servicos_bling, public.contatos_bling, public.os_bling from anon, authenticated, public;
-- No Supabase hospedado a tabela nova não dá acesso ao servidor sozinha.
grant select, insert, update, delete on public.servicos_bling, public.contatos_bling, public.os_bling to service_role;
grant select on public.servicos_bling, public.os_bling to authenticated;
create policy "usuario ativo le servicos" on public.servicos_bling for select to authenticated
  using ((select public.eh_usuario_ativo()));
create policy "usuario ativo le OS do Bling" on public.os_bling for select to authenticated
  using ((select public.eh_usuario_ativo()));

-- ---------------------------------------------------------------------
-- Atendimento: serviço do Bling e OS anterior do Bling
-- ---------------------------------------------------------------------
alter table public.ordens_servico
  add column servico_bling_id      bigint references public.servicos_bling (bling_id),
  add column os_anterior_bling_id  bigint references public.os_bling (bling_id),
  add column os_anterior_conclusao date,
  add column retorno_prazo_fonte   text check (retorno_prazo_fonte is null or retorno_prazo_fonte in ('bling_conclusao', 'atendente'));

grant update (servico_bling_id) on public.ordens_servico to authenticated;

create or replace function public.preparar_os()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_mudou_valor boolean;
  v_servico public.servicos_bling;
  v_os public.os_bling;
begin
  if tg_op = 'UPDATE' then
    if old.situacao <> 'rascunho' and coalesce(current_setting('bsh.transicao_os', true), '') <> 'sim' then
      raise exception 'OS fora de rascunho não pode ser alterada por aqui';
    end if;
    if new.cliente_id is distinct from old.cliente_id or new.maquina_id is distinct from old.maquina_id then
      raise exception 'Cliente e máquina da OS não mudam';
    end if;
  end if;

  -- Serviço da tabela do Bling: descrição e valor vêm do Bling.
  if new.servico_bling_id is not null then
    select * into v_servico from public.servicos_bling where bling_id = new.servico_bling_id;
    if not found then
      raise exception 'SERVICO_DESCONHECIDO' using errcode = 'P0001';
    end if;
    new.servico_descricao := left(v_servico.nome, 200);
    new.valor_servico := v_servico.preco;
  end if;

  -- Retorno ligado a OS do Bling: número e conclusão vêm do Bling.
  if new.tipo_atendimento <> 'retorno' then
    new.os_anterior_bling_id := null;
  end if;
  if new.os_anterior_bling_id is not null then
    select * into v_os from public.os_bling where bling_id = new.os_anterior_bling_id;
    new.os_anterior_numero := left(v_os.numero, 30);
    new.os_anterior_conclusao := v_os.data_conclusao;
  else
    new.os_anterior_conclusao := null;
  end if;

  -- CA-12: 90 dias contados da CONCLUSÃO (fonte: data de conclusão no Bling).
  if new.tipo_atendimento = 'retorno' and new.os_anterior_conclusao is not null then
    new.retorno_dentro_prazo := ((now() at time zone 'America/Manaus')::date - new.os_anterior_conclusao) <= 90;
    new.retorno_prazo_fonte := 'bling_conclusao';
  elsif new.tipo_atendimento = 'retorno' and new.retorno_dentro_prazo is not null then
    new.retorno_prazo_fonte := 'atendente';
  else
    new.retorno_prazo_fonte := null;
  end if;

  -- REC-05: retorno no prazo e sem mau uso não paga taxa.
  if new.tipo_atendimento = 'retorno' and new.retorno_dentro_prazo is true and new.mau_uso is false then
    new.taxa_analise := 0;
    new.taxa_isenta_motivo := 'retorno dentro do prazo, sem mau uso';
  else
    new.taxa_analise := public.calcular_taxa(new.valor_servico);
    new.taxa_isenta_motivo := null;
  end if;

  -- A ciência vale para o valor mostrado ao cliente; se mudou, cai.
  if tg_op = 'UPDATE' then
    v_mudou_valor := new.taxa_analise is distinct from old.taxa_analise;
    if v_mudou_valor and new.ciencia_em is not null
       and coalesce(current_setting('bsh.transicao_os', true), '') <> 'sim' then
      new.ciencia_em := null;
      new.ciencia_por := null;
      new.ciencia_valor := null;
    end if;
  end if;
  return new;
end;
$$;

-- Liga o retorno a uma OS do Bling (só OS do mesmo contato do Bling).
create function public.vincular_os_anterior(p_ordem uuid, p_os_bling bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ordem public.ordens_servico;
  v_contato bigint;
  v_os public.os_bling;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  select * into v_ordem from public.ordens_servico where id = p_ordem;
  if not found or v_ordem.situacao <> 'rascunho' then
    raise exception 'OS_NAO_EDITAVEL' using errcode = 'P0001';
  end if;
  select bling_contato_id into v_contato from public.clientes where id = v_ordem.cliente_id;
  select * into v_os from public.os_bling where bling_id = p_os_bling;
  if not found or v_contato is null or v_os.contato_bling_id is distinct from v_contato then
    raise exception 'OS_DE_OUTRO_CLIENTE' using errcode = 'P0001';
  end if;
  update public.ordens_servico
     set tipo_atendimento = 'retorno', os_anterior_bling_id = p_os_bling, atualizado_por = (select auth.uid())
   where id = p_ordem;
end;
$$;
revoke execute on function public.vincular_os_anterior(uuid, bigint) from public, anon;
grant execute on function public.vincular_os_anterior(uuid, bigint) to authenticated;

create function public.desvincular_os_anterior(p_ordem uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  update public.ordens_servico
     set os_anterior_bling_id = null, os_anterior_numero = null, retorno_dentro_prazo = null,
         atualizado_por = (select auth.uid())
   where id = p_ordem and situacao = 'rascunho';
  if not found then
    raise exception 'OS_NAO_EDITAVEL' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.desvincular_os_anterior(uuid) from public, anon;
grant execute on function public.desvincular_os_anterior(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- CA-04: cliente que só existe no Bling vem com o mesmo ID do Bling
-- ---------------------------------------------------------------------
create function public.celular_do_bling(p_celular text, p_telefone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  foreach v in array array[public.so_digitos(p_celular), public.so_digitos(p_telefone)] loop
    if v is not null and v ~ '^55\d{10,11}$' then
      v := substr(v, 3);
    end if;
    if v is not null and v ~ '^\d{10,11}$' then
      return v;
    end if;
  end loop;
  return null;
end;
$$;

create function public.importar_cliente_bling(p_bling_id bigint)
returns public.clientes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.contatos_bling;
  v_cliente public.clientes;
  v_celular text;
  v_doc text;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  select * into v_cliente from public.clientes where bling_contato_id = p_bling_id;
  if found then
    return v_cliente;  -- já está na base nova
  end if;
  select * into v_c from public.contatos_bling where bling_id = p_bling_id;
  if not found then
    raise exception 'CONTATO_NAO_LIDO' using errcode = 'P0001';
  end if;
  v_celular := public.celular_do_bling(v_c.celular, v_c.telefone);
  if v_celular is null then
    raise exception 'SEM_CELULAR' using errcode = 'P0001';
  end if;
  v_doc := public.so_digitos(v_c.documento);
  if v_doc is not null and not (v_doc ~ '^\d{11}$|^\d{14}$' and public.documento_valido(v_doc)) then
    v_doc := null;
  end if;
  if v_doc is not null and exists (select 1 from public.clientes where documento = v_doc) then
    raise exception 'DOCUMENTO_REPETIDO' using errcode = 'P0001';
  end if;

  insert into public.clientes (nome, tipo_pessoa, documento, celular, bling_contato_id, criado_por)
  values (
    left(btrim(regexp_replace(v_c.nome, '\s+', ' ', 'g')), 150),
    case when v_c.tipo = 'J' then 'juridica' else 'fisica' end::public.tipo_pessoa,
    v_doc, v_celular, p_bling_id, (select auth.uid())
  )
  returning * into v_cliente;
  perform public.registrar_evento('cliente_trazido_do_bling', v_cliente.id, null, null,
    jsonb_build_object('bling_contato_id', p_bling_id));
  return v_cliente;
end;
$$;
revoke execute on function public.importar_cliente_bling(bigint) from public, anon;
grant execute on function public.importar_cliente_bling(bigint) to authenticated;

-- Liga um cliente que já existe na base nova ao contato do Bling.
create function public.ligar_cliente_bling(p_cliente uuid, p_bling_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if not exists (select 1 from public.contatos_bling where bling_id = p_bling_id) then
    raise exception 'CONTATO_NAO_LIDO' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.clientes where bling_contato_id = p_bling_id and id <> p_cliente) then
    raise exception 'CONTATO_JA_LIGADO' using errcode = 'P0001';
  end if;
  update public.clientes
     set bling_contato_id = p_bling_id, atualizado_por = (select auth.uid())
   where id = p_cliente and bling_contato_id is null;
  if not found then
    raise exception 'CLIENTE_JA_LIGADO' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.ligar_cliente_bling(uuid, bigint) from public, anon;
grant execute on function public.ligar_cliente_bling(uuid, bigint) to authenticated;

-- ---------------------------------------------------------------------
-- Busca de clientes por TODAS as palavras (nome + sobrenome, em qualquer
-- ordem, sem acento e sem maiúscula). Pedido do gestor em 07/12/2026.
-- ---------------------------------------------------------------------
create or replace function public.buscar_clientes(p_termo text)
returns setof public.clientes
language plpgsql
stable
set search_path = ''
as $$
declare
  v_digitos text := public.so_digitos(p_termo);
  v_texto text := public.normalizar_texto(p_termo);
  v_palavras text[] := array(select w from unnest(string_to_array(public.normalizar_texto(p_termo), ' ')) w where w <> '');
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if char_length(coalesce(v_texto, '')) < 2 then
    return;
  end if;
  return query
    select c.* from public.clientes c
    where (v_digitos is not null and char_length(v_digitos) >= 4 and (
            c.celular like '%' || v_digitos || '%'
            or c.documento like v_digitos || '%'
            or (char_length(v_digitos) >= 8 and c.celular_final8 = right(v_digitos, 8))))
       or upper(c.codigo) = upper(btrim(p_termo))
       or public.normalizar_texto(c.nome) like '%' || v_texto || '%'
       or (cardinality(v_palavras) > 1 and not exists (
             select 1 from unnest(v_palavras) w
             where public.normalizar_texto(c.nome) not like '%' || w || '%'))
       or extensions.similarity(public.normalizar_texto(c.nome), v_texto) > 0.45
    order by c.nome
    limit 30;
end;
$$;
