-- Liga as OS copiadas do Bling ao cliente da base nova (ID interno), pelo
-- ID do contato no Bling. O teste de 08/12 mostrou que o servidor não lia
-- a tabela clientes no Supabase hospedado (falta de grant), então nenhuma OS
-- foi ligada. A ligação agora é feita no banco, depois de cada importação,
-- e vale também para clientes cadastrados depois.
--
-- Desfazer: drop function if exists public.ligar_os_bling_clientes(bigint[]);

create or replace function public.ligar_os_bling_clientes(p_ids bigint[] default null)
returns int
language sql
security definer
set search_path = ''
as $$
  with feitos as (
    update public.os_bling o
       set cliente_id = c.id
      from public.clientes c
     where c.bling_contato_id = o.contato_bling_id
       and o.cliente_id is distinct from c.id
       and (p_ids is null or o.bling_id = any (p_ids))
    returning o.bling_id
  )
  select (select count(*) from feitos)::int
       + (select count(*) from public.os_bling o
           where o.cliente_id is not null and (p_ids is null or o.bling_id = any (p_ids))
             and not exists (select 1 from feitos f where f.bling_id = o.bling_id))::int;
$$;
revoke execute on function public.ligar_os_bling_clientes(bigint[]) from public, anon, authenticated;
grant execute on function public.ligar_os_bling_clientes(bigint[]) to service_role;
