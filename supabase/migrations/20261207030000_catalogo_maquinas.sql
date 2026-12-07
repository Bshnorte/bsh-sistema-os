-- =====================================================================
-- Migração 0006 — Catálogo de máquinas a partir dos serviços do Bling
-- Pedido do gestor em 07/12/2026: a máquina é escolhida na tabela de
-- SERVIÇOS do Bling (cada máquina tem o seu preço de orçamento).
-- Somente leitura no Bling: nada é escrito lá.
-- =====================================================================

-- Serviço do Bling que corresponde à máquina (opcional).
alter table public.maquinas
  add column servico_bling_id bigint references public.servicos_bling (bling_id) on delete set null;

grant insert (servico_bling_id) on public.maquinas to authenticated;
grant update (servico_bling_id) on public.maquinas to authenticated;

-- Nova OS de uma máquina do catálogo já nasce com o serviço (e o preço)
-- dela. A atendente pode trocar o serviço no atendimento.
create or replace function public.iniciar_atendimento(p_maquina uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid;
  v_servico bigint;
  v_id uuid;
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  select m.cliente_id, s.bling_id into v_cliente, v_servico
    from public.maquinas m
    left join public.servicos_bling s on s.bling_id = m.servico_bling_id and s.ativo
   where m.id = p_maquina;
  if v_cliente is null then
    raise exception 'Máquina não encontrada';
  end if;
  insert into public.ordens_servico (cliente_id, maquina_id, servico_bling_id, criado_por, atualizado_por)
  values (v_cliente, p_maquina, v_servico, (select auth.uid()), (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.iniciar_atendimento(uuid) from public, anon;
grant execute on function public.iniciar_atendimento(uuid) to authenticated;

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
