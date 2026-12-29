-- Hunter liberado pessoa a pessoa (gestor, 29/12/2026: "preciso dar acesso ao hunter pro neto").
-- Rodar antes do merge. Pode rodar de novo. Sozinha não libera ninguém: quem libera é o gestor, na tela Usuários.
--
-- As duas funções do Hunter aceitavam só o gestor; agora aceitam também o vendedor ativo que estiver na lista
-- parametros_loja.hunter_usuarios. O resto delas não muda. Nenhum dado é alterado.
--
-- Desfazer: rodar de novo as duas funções do 20261209030000 e drop function public.pode_usar_hunter();

begin;

create or replace function public.pode_usar_hunter()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.eh_gestor() or exists (
    select 1
    from public.usuarios u
    join public.parametros_loja p on p.chave = 'hunter_usuarios'
    where u.id = (select auth.uid()) and u.ativo and u.perfil = 'vendedor'
      and coalesce(p.valor -> 'ids', '[]'::jsonb) ? u.id::text
  );
$$;
revoke execute on function public.pode_usar_hunter() from public, anon;
grant execute on function public.pode_usar_hunter() to authenticated;

create or replace function public.marcar_peca_usada(p_os bigint, p_codigo text, p_usada boolean, p_destino bigint default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.pode_usar_hunter() then
    raise exception 'Sem acesso ao Hunter';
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
  if not public.pode_usar_hunter() then
    raise exception 'Sem acesso ao Hunter';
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

commit;
