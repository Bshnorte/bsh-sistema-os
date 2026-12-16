-- Pedaço 5 (teste autorizado pelo gestor em 16/12/2026): gravar no Bling a OS
-- aberta no balcão. O servidor (chave secreta) é o único que grava aqui.
--
-- * ordens_servico ganha a marca de gravação (quem, quando, situação lida do Bling,
--   se é teste, quando foi cancelada) e uma trava contra clique duplo.
-- * gravacoes_bling: diário de cada tentativa (o que foi enviado e o que voltou).
--   Também conta as OS de teste (máx. 3 na conta real).
-- * Uma tentativa INCERTA (ligação caiu no meio) bloqueia nova gravação da mesma
--   OS até alguém conferir no Bling: evita OS duplicada.
--
-- Desfazer (antes de qualquer OS real gravada):
--   drop function if exists public.reservar_gravacao_bling(uuid, uuid, boolean, jsonb), public.registrar_os_bling(uuid, bigint, text, text, uuid, boolean, bigint),
--     public.soltar_gravacao_bling(uuid, bigint, boolean, int, text), public.registrar_cancelamento_bling(uuid, text, uuid);
--   drop table if exists public.gravacoes_bling;
--   alter table public.ordens_servico drop column if exists bling_gravada_em, drop column if exists bling_gravada_por,
--     drop column if exists bling_situacao_nome, drop column if exists bling_teste, drop column if exists bling_cancelada_em,
--     drop column if exists bling_gravando_em;

alter table public.ordens_servico
  add column bling_gravada_em    timestamptz,
  add column bling_gravada_por   uuid references public.usuarios (id),
  add column bling_situacao_nome text,
  add column bling_teste         boolean not null default false,
  add column bling_cancelada_em  timestamptz,
  add column bling_gravando_em   timestamptz;

create table public.gravacoes_bling (
  id           bigint generated always as identity primary key,
  ordem_id     uuid not null references public.ordens_servico (id),
  acao         text not null check (acao in ('criar', 'cancelar')),
  situacao     text not null default 'enviando' check (situacao in ('enviando', 'ok', 'erro', 'incerta', 'conferida')),
  teste        boolean not null default false,
  corpo        jsonb,
  bling_os_id  bigint,
  bling_numero text,
  http_status  int,
  erro         text,
  criado_por   uuid references public.usuarios (id),
  criado_em    timestamptz not null default now(),
  terminado_em timestamptz
);
create index gravacoes_bling_ordem on public.gravacoes_bling (ordem_id, criado_em desc);
alter table public.gravacoes_bling enable row level security;
comment on table public.gravacoes_bling is 'Diário das gravações no Bling (pedaço 5). Só o servidor lê e grava.';
grant select, insert, update on public.gravacoes_bling to service_role;

-- Trava: devolve o id da tentativa, ou um motivo de recusa em exceção.
create function public.reservar_gravacao_bling(p_ordem uuid, p_usuario uuid, p_teste boolean, p_corpo jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
  v_id bigint;
begin
  select * into o from public.ordens_servico where id = p_ordem for update;
  if o.id is null then raise exception 'GRAVACAO: OS não encontrada'; end if;
  if o.situacao <> 'aguardando_bling' then raise exception 'GRAVACAO: a OS não está aberta aguardando o Bling'; end if;
  if o.bling_os_id is not null then raise exception 'GRAVACAO: esta OS já está no Bling (nº %)', o.bling_numero; end if;
  if o.bling_gravando_em is not null and o.bling_gravando_em > now() - interval '3 minutes' then
    raise exception 'GRAVACAO: já tem uma gravação desta OS em andamento';
  end if;
  if exists (select 1 from public.gravacoes_bling g where g.ordem_id = p_ordem and g.acao = 'criar' and g.situacao = 'incerta') then
    raise exception 'GRAVACAO: a última tentativa ficou incerta; confira no Bling se a OS foi criada antes de tentar de novo';
  end if;
  if p_teste and (select count(*) from public.gravacoes_bling g where g.acao = 'criar' and g.teste and g.situacao in ('ok', 'incerta', 'enviando')) >= 3 then
    raise exception 'GRAVACAO: limite de 3 OS de teste no Bling já foi usado';
  end if;

  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico set bling_gravando_em = now() where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);

  insert into public.gravacoes_bling (ordem_id, acao, teste, corpo, criado_por)
  values (p_ordem, 'criar', p_teste, p_corpo, p_usuario)
  returning id into v_id;
  return v_id;
end;
$$;

create function public.registrar_os_bling(p_ordem uuid, p_bling_id bigint, p_numero text, p_situacao_nome text, p_usuario uuid, p_teste boolean, p_gravacao bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
begin
  select * into o from public.ordens_servico where id = p_ordem for update;
  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico
     set bling_os_id = p_bling_id, bling_numero = p_numero, bling_situacao_nome = p_situacao_nome,
         bling_gravada_em = now(), bling_gravada_por = p_usuario, bling_teste = p_teste, bling_gravando_em = null
   where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);

  update public.gravacoes_bling
     set situacao = 'ok', bling_os_id = p_bling_id, bling_numero = p_numero, http_status = 201, terminado_em = now()
   where id = p_gravacao;

  insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
  values ('os_gravada_bling', o.cliente_id, o.maquina_id, o.id, p_usuario,
          jsonb_build_object('codigo', o.codigo, 'bling_id', p_bling_id, 'numero', p_numero,
                             'situacao', p_situacao_nome, 'teste', p_teste));
end;
$$;

-- Tentativa que não gravou (erro) ou que ficou sem resposta (incerta).
create function public.soltar_gravacao_bling(p_ordem uuid, p_gravacao bigint, p_incerta boolean, p_status int, p_erro text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico set bling_gravando_em = null where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);
  update public.gravacoes_bling
     set situacao = case when p_incerta then 'incerta' else 'erro' end,
         http_status = p_status, erro = left(p_erro, 500), terminado_em = now()
   where id = p_gravacao;
end;
$$;

create function public.registrar_cancelamento_bling(p_ordem uuid, p_situacao_nome text, p_usuario uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
begin
  select * into o from public.ordens_servico where id = p_ordem for update;
  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico set bling_cancelada_em = now(), bling_situacao_nome = p_situacao_nome where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);
  insert into public.gravacoes_bling (ordem_id, acao, situacao, teste, bling_os_id, bling_numero, criado_por, terminado_em)
  values (p_ordem, 'cancelar', 'ok', o.bling_teste, o.bling_os_id, o.bling_numero, p_usuario, now());
  insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
  values ('os_cancelada_bling', o.cliente_id, o.maquina_id, o.id, p_usuario,
          jsonb_build_object('codigo', o.codigo, 'bling_id', o.bling_os_id, 'numero', o.bling_numero, 'situacao', p_situacao_nome));
end;
$$;

revoke all on function public.reservar_gravacao_bling(uuid, uuid, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.registrar_os_bling(uuid, bigint, text, text, uuid, boolean, bigint) from public, anon, authenticated;
revoke all on function public.soltar_gravacao_bling(uuid, bigint, boolean, int, text) from public, anon, authenticated;
revoke all on function public.registrar_cancelamento_bling(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.reservar_gravacao_bling(uuid, uuid, boolean, jsonb) to service_role;
grant execute on function public.registrar_os_bling(uuid, bigint, text, text, uuid, boolean, bigint) to service_role;
grant execute on function public.soltar_gravacao_bling(uuid, bigint, boolean, int, text) to service_role;
grant execute on function public.registrar_cancelamento_bling(uuid, text, uuid) to service_role;
