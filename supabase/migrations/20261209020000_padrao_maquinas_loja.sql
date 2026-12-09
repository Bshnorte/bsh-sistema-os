-- Nome padrão das máquinas antigas que ainda estão na loja
-- (Hunter, pedaço 2; spec v0.8 aprovada pelo gestor em 09/12/2026).
-- Nome padrão = Função + Modelo + Tensão + Marca. O sistema sugere, o gestor
-- confere, corrige e aplica de uma vez. Fica só no nosso banco: nada vai ao Bling.
--
-- Desfazer:
--   drop function if exists public.aplicar_padrao_os_bling(jsonb);
--   drop table if exists public.os_bling_padrao;

create table public.os_bling_padrao (
  os_bling_id      bigint primary key references public.os_bling (bling_id) on delete cascade,
  funcao           text not null check (char_length(btrim(funcao)) between 1 and 80),
  modelo           text not null check (char_length(btrim(modelo)) between 1 and 80),
  tensao           text check (tensao is null or tensao in ('127V', '220V', 'bivolt', 'bateria')),
  marca            text check (marca is null or char_length(marca) <= 40),
  servico_bling_id bigint references public.servicos_bling (bling_id) on delete set null,
  origem           text check (origem is null or char_length(origem) <= 80),
  aplicado_por     uuid not null references public.usuarios (id),
  aplicado_em      timestamptz not null default now()
);
comment on table public.os_bling_padrao is 'Nome padrão (função, modelo, tensão, marca) das OS antigas do Bling, aplicado pelo gestor. Base do Hunter.';

alter table public.os_bling_padrao enable row level security;
revoke all on public.os_bling_padrao from anon, authenticated, public;
grant select on public.os_bling_padrao to authenticated;
grant select, insert, update, delete on public.os_bling_padrao to service_role;
create policy "usuario ativo le nome padrao" on public.os_bling_padrao for select to authenticated
  using ((select public.eh_usuario_ativo()));

-- Aplica uma lista de nomes padrão de uma vez. Só gestor.
-- p_itens: [{"os": 123, "funcao": "...", "modelo": "...", "tensao": "220V"|null, "marca": "..."|null, "servico": 9|null, "origem": "..."}]
create or replace function public.aplicar_padrao_os_bling(p_itens jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_qtd int := 0;
  v_tensao text;
  v_servico bigint;
begin
  if not public.eh_gestor() then
    raise exception 'Só o gestor aplica o nome padrão';
  end if;
  if jsonb_typeof(p_itens) <> 'array' then
    raise exception 'Lista inválida';
  end if;
  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_tensao := nullif(btrim(coalesce(v_item->>'tensao', '')), '');
    if v_tensao is not null and v_tensao not in ('127V', '220V', 'bivolt', 'bateria') then
      v_tensao := null;
    end if;
    v_servico := nullif(v_item->>'servico', '')::bigint;
    if v_servico is not null and not exists (select 1 from public.servicos_bling s where s.bling_id = v_servico) then
      v_servico := null;
    end if;
    insert into public.os_bling_padrao (os_bling_id, funcao, modelo, tensao, marca, servico_bling_id, origem, aplicado_por, aplicado_em)
    values (
      (v_item->>'os')::bigint,
      btrim(v_item->>'funcao'),
      upper(btrim(v_item->>'modelo')),
      v_tensao,
      nullif(btrim(coalesce(v_item->>'marca', '')), ''),
      v_servico,
      left(nullif(btrim(coalesce(v_item->>'origem', '')), ''), 80),
      (select auth.uid()),
      now()
    )
    on conflict (os_bling_id) do update set
      funcao = excluded.funcao, modelo = excluded.modelo, tensao = excluded.tensao, marca = excluded.marca,
      servico_bling_id = excluded.servico_bling_id, origem = excluded.origem,
      aplicado_por = excluded.aplicado_por, aplicado_em = excluded.aplicado_em;
    v_qtd := v_qtd + 1;
  end loop;
  return v_qtd;
end;
$$;
revoke execute on function public.aplicar_padrao_os_bling(jsonb) from public, anon;
grant execute on function public.aplicar_padrao_os_bling(jsonb) to authenticated;
