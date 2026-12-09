-- Hunter, pedaço 3 (spec v0.8 aprovada pelo gestor em 09/12/2026).
-- Tela que sugere peças e máquinas paradas na loja para reaproveitar.
-- É só uma LISTA SUGESTIVA: não dá baixa em estoque e nada vai ao Bling.
-- Aqui ficam: (1) o registro "Usei esta peça" (aquela peça daquela OS deixa
-- de ser sugerida) e (2) a lista de peças já lançadas para um modelo.
--
-- Desfazer:
--   drop function if exists public.marcar_peca_usada(bigint, text, boolean, bigint);
--   drop function if exists public.hunter_pecas_do_modelo(text);
--   drop table if exists public.hunter_pecas_usadas;

create table public.hunter_pecas_usadas (
  os_bling_id         bigint not null references public.os_bling (bling_id) on delete cascade,
  codigo              text not null check (char_length(btrim(codigo)) between 1 and 60),
  destino_os_bling_id bigint references public.os_bling (bling_id) on delete set null,
  usado_por           uuid not null references public.usuarios (id),
  usado_em            timestamptz not null default now(),
  primary key (os_bling_id, codigo)
);
comment on table public.hunter_pecas_usadas is 'Hunter: peça (código Bling) já tirada de uma máquina parada. Não é baixa de estoque.';
create index hunter_pecas_usadas_destino on public.hunter_pecas_usadas (destino_os_bling_id);

alter table public.hunter_pecas_usadas enable row level security;
revoke all on public.hunter_pecas_usadas from anon, authenticated, public;
grant select on public.hunter_pecas_usadas to authenticated;
grant select, insert, update, delete on public.hunter_pecas_usadas to service_role;
create policy "usuario ativo le pecas usadas" on public.hunter_pecas_usadas for select to authenticated
  using ((select public.eh_usuario_ativo()));

-- Marca (ou desmarca) "Usei esta peça". Só gestor.
create or replace function public.marcar_peca_usada(p_os bigint, p_codigo text, p_usada boolean, p_destino bigint default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_gestor() then
    raise exception 'Só o gestor usa o Hunter';
  end if;
  if coalesce(btrim(p_codigo), '') = '' then
    raise exception 'Peça sem código';
  end if;
  if p_usada then
    insert into public.hunter_pecas_usadas (os_bling_id, codigo, destino_os_bling_id, usado_por)
    values (p_os, btrim(p_codigo), p_destino, (select auth.uid()))
    on conflict (os_bling_id, codigo) do update set
      destino_os_bling_id = excluded.destino_os_bling_id, usado_por = excluded.usado_por, usado_em = now();
  else
    delete from public.hunter_pecas_usadas where os_bling_id = p_os and codigo = btrim(p_codigo);
  end if;
end;
$$;
revoke execute on function public.marcar_peca_usada(bigint, text, boolean, bigint) from public, anon;
grant execute on function public.marcar_peca_usada(bigint, text, boolean, bigint) to authenticated;

-- Peças já lançadas em OS do mesmo modelo (todo o histórico), mais usadas primeiro.
-- O modelo é comparado só por letras e números (GBH 2-24 D = GBH224D), na 1ª linha
-- do equipamento ou pelo nome padrão aplicado. Só gestor.
create or replace function public.hunter_pecas_do_modelo(p_modelo text)
returns table (codigo text, nome text, vezes bigint, valor numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_chave text := regexp_replace(upper(coalesce(p_modelo, '')), '[^A-Z0-9]', '', 'g');
begin
  if not public.eh_gestor() then
    raise exception 'Só o gestor usa o Hunter';
  end if;
  if char_length(v_chave) < 3 then
    return;
  end if;
  return query
    with os_do_modelo as (
      select o.bling_id from public.os_bling o
      where strpos(regexp_replace(upper(split_part(coalesce(o.equipamento, ''), E'\n', 1)), '[^A-Z0-9]', '', 'g'), v_chave) > 0
      union
      select p.os_bling_id from public.os_bling_padrao p
      where regexp_replace(upper(p.modelo), '[^A-Z0-9]', '', 'g') = v_chave
    ), itens as (
      select btrim(i.codigo) as codigo, i.nome, i.valor_unitario, o.data
      from public.os_bling_itens i
      join os_do_modelo m on m.bling_id = i.os_bling_id
      join public.os_bling o on o.bling_id = i.os_bling_id
      where i.tipo = 'peca' and coalesce(btrim(i.codigo), '') <> ''
    )
    select x.codigo,
           (array_agg(x.nome order by x.data desc nulls last))[1],
           count(*),
           (array_agg(x.valor_unitario order by x.data desc nulls last) filter (where x.valor_unitario > 0))[1]
    from itens x
    group by x.codigo
    order by count(*) desc, x.codigo
    limit 300;
end;
$$;
revoke execute on function public.hunter_pecas_do_modelo(text) from public, anon;
grant execute on function public.hunter_pecas_do_modelo(text) to authenticated;
