-- Perfil do cliente e oportunidades de venda (pedido do gestor, 08/12/2026).
-- Notas curtas sobre o cliente, anotadas aos poucos em cada atendimento:
-- "gosta de Makita", "é serralheiro", "vai comprar um martelete"...
-- Cada nota guarda data, quem anotou e um tipo. A nota não é editada nem apagada.
-- Só a OPORTUNIDADE muda de situação (aberta → oferecida → aceitou / não quis agora).
-- Tudo continua indo também para a linha do tempo (eventos), como as notas de antes.
-- Versão manual: sem IA, sem sugestão automática (premissa do projeto).
-- As notas antigas (eventos 'nota_cliente') são copiadas para a tabela nova.
--
-- Desfazer (só se ainda não houver notas novas):
--   drop function if exists public.mudar_status_oportunidade(uuid, text);
--   drop function if exists public.anotar_cliente(uuid, text, text, text);
--   drop table if exists public.notas_cliente;
--   e recriar adicionar_nota_cliente como na migração 20261206230000.

create table public.notas_cliente (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references public.clientes (id),
  tipo        text not null check (tipo in ('nota', 'preferencia', 'reclamacao', 'elogio', 'atencao', 'oportunidade')),
  texto       text not null check (char_length(btrim(texto)) between 2 and 1000),
  produto     text check (produto is null or char_length(btrim(produto)) between 2 and 200),
  status      text check (status in ('aberta', 'oferecida', 'aceitou', 'nao_quis')),
  criado_em   timestamptz not null default now(),
  criado_por  uuid references public.usuarios (id),
  status_em   timestamptz,
  status_por  uuid references public.usuarios (id),
  check ((tipo = 'oportunidade') = (status is not null)),
  check (tipo = 'oportunidade' or produto is null)
);
create index notas_cliente_cliente_idx on public.notas_cliente (cliente_id, criado_em desc);
comment on table public.notas_cliente is 'Perfil do cliente: notas com data e autor; oportunidades de venda manuais com situação. Só se grava pelas funções.';

alter table public.notas_cliente enable row level security;
revoke all on table public.notas_cliente from anon, authenticated;
grant select on table public.notas_cliente to authenticated;
grant select, insert, update on table public.notas_cliente to service_role;
create policy "usuario ativo le notas do cliente" on public.notas_cliente
  for select to authenticated using ((select public.eh_usuario_ativo()));

-- Notas que já existiam (linha do tempo) entram no perfil.
insert into public.notas_cliente (cliente_id, tipo, texto, criado_em, criado_por)
select e.cliente_id,
       case when e.dados ->> 'categoria' in ('preferencia', 'reclamacao', 'elogio', 'atencao') then e.dados ->> 'categoria' else 'nota' end,
       left(btrim(e.dados ->> 'texto'), 1000), e.criado_em, e.usuario_id
  from public.eventos e
 where e.tipo = 'nota_cliente' and e.cliente_id is not null and char_length(btrim(coalesce(e.dados ->> 'texto', ''))) >= 2;

-- Anotar no cliente (tela de atendimento e ficha). Oportunidade nasce "aberta".
create or replace function public.anotar_cliente(p_cliente uuid, p_tipo text, p_texto text, p_produto text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_produto text := nullif(btrim(coalesce(p_produto, '')), '');
  v_texto text := nullif(btrim(coalesce(p_texto, '')), '');
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if p_tipo not in ('nota', 'preferencia', 'reclamacao', 'elogio', 'atencao', 'oportunidade') then
    raise exception 'Tipo de nota inválido';
  end if;
  if p_tipo <> 'oportunidade' then v_produto := null; end if;
  v_texto := coalesce(v_texto, v_produto);
  if v_texto is null or char_length(v_texto) < 2 or char_length(v_texto) > 1000 then
    raise exception 'Texto da nota inválido';
  end if;
  if not exists (select 1 from public.clientes where id = p_cliente) then
    raise exception 'Cliente não encontrado';
  end if;
  insert into public.notas_cliente (cliente_id, tipo, texto, produto, status, criado_por)
  values (p_cliente, p_tipo, v_texto, v_produto, case when p_tipo = 'oportunidade' then 'aberta' end, (select auth.uid()))
  returning id into v_id;
  perform public.registrar_evento('nota_cliente', p_cliente, null, null,
    jsonb_strip_nulls(jsonb_build_object('categoria', p_tipo, 'texto', v_texto, 'produto', v_produto, 'nota_id', v_id)));
  return v_id;
end;
$$;
revoke execute on function public.anotar_cliente(uuid, text, text, text) from public, anon;
grant execute on function public.anotar_cliente(uuid, text, text, text) to authenticated;

-- A função antiga da ficha passa a gravar no perfil também ('outra' vira 'nota').
create or replace function public.adicionar_nota_cliente(p_cliente uuid, p_categoria text, p_texto text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.anotar_cliente(p_cliente, case when p_categoria = 'outra' then 'nota' else p_categoria end, p_texto, null);
end;
$$;

-- Muda a situação da oportunidade (único "update" permitido).
create or replace function public.mudar_status_oportunidade(p_nota uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if p_status not in ('aberta', 'oferecida', 'aceitou', 'nao_quis') then
    raise exception 'Situação inválida';
  end if;
  update public.notas_cliente
     set status = p_status, status_em = now(), status_por = (select auth.uid())
   where id = p_nota and tipo = 'oportunidade'
  returning cliente_id into v_cliente;
  if v_cliente is null then raise exception 'Oportunidade não encontrada'; end if;
  perform public.registrar_evento('oportunidade_situacao', v_cliente, null, null,
    jsonb_build_object('nota_id', p_nota, 'situacao', p_status));
end;
$$;
revoke execute on function public.mudar_status_oportunidade(uuid, text) from public, anon;
grant execute on function public.mudar_status_oportunidade(uuid, text) to authenticated;
