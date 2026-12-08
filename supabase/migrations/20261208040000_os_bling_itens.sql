-- Peças e serviços das OS do Bling em linhas próprias (pedido do gestor, 08/12/2026):
-- código da peça pesquisável (ex.: "quais OS usaram a peça 2604011234?"), com
-- ID do produto no Bling, quantidade, valor unitário e desconto.
-- Os itens são refeitos a partir da resposta completa do Bling (os_bling.bruto)
-- a cada importação da OS: rodar de novo não duplica.
--
-- Desfazer:
--   drop function if exists public.gravar_itens_os_bling(bigint[]);
--   drop table if exists public.os_bling_itens;

create table public.os_bling_itens (
  os_bling_id      bigint not null references public.os_bling (bling_id) on delete cascade,
  tipo             text not null check (tipo in ('peca', 'servico')),
  ordem            int not null,
  produto_bling_id bigint,
  codigo           text,
  nome             text,
  quantidade       numeric(14, 3),
  valor_unitario   numeric(14, 2),
  desconto         numeric(14, 2),
  primary key (os_bling_id, tipo, ordem)
);
create index os_bling_itens_codigo on public.os_bling_itens (codigo);
create index os_bling_itens_produto on public.os_bling_itens (produto_bling_id);
comment on table public.os_bling_itens is 'Peças e serviços das OS copiadas do Bling, um por linha (código pesquisável). Só o servidor grava.';
alter table public.os_bling_itens enable row level security;
revoke all on public.os_bling_itens from anon, authenticated, public;
grant select, insert, update, delete on public.os_bling_itens to service_role;

create or replace function public.gravar_itens_os_bling(p_ids bigint[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  delete from public.os_bling_itens where os_bling_id = any (p_ids);
  insert into public.os_bling_itens (os_bling_id, tipo, ordem, produto_bling_id, codigo, nome, quantidade, valor_unitario, desconto)
  select o.bling_id, x.tipo, x.ordem::int,
         case when x.item -> 'produto' ->> 'id' ~ '^\d{1,18}$' then (x.item -> 'produto' ->> 'id')::bigint end,
         nullif(btrim(x.item -> 'produto' ->> 'codigo'), ''),
         nullif(btrim(x.item -> 'produto' ->> 'nome'), ''),
         case when coalesce(x.item ->> 'quantidade', x.item ->> 'horas') ~ '^-?\d+(\.\d+)?$' then coalesce(x.item ->> 'quantidade', x.item ->> 'horas')::numeric end,
         case when x.item ->> 'valorUnitario' ~ '^-?\d+(\.\d+)?$' then (x.item ->> 'valorUnitario')::numeric end,
         case when x.item ->> 'desconto' ~ '^-?\d+(\.\d+)?$' then (x.item ->> 'desconto')::numeric end
    from public.os_bling o
    cross join lateral (
      select 'peca'::text as tipo, e.item, e.ordem from jsonb_array_elements(coalesce(o.bruto -> 'pecas', '[]'::jsonb)) with ordinality as e(item, ordem)
      union all
      select 'servico', e.item, e.ordem from jsonb_array_elements(coalesce(o.bruto -> 'servicos', '[]'::jsonb)) with ordinality as e(item, ordem)
    ) x
   where o.bling_id = any (p_ids) and o.bruto is not null and jsonb_typeof(x.item) = 'object';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public.gravar_itens_os_bling(bigint[]) from public, anon, authenticated;
grant execute on function public.gravar_itens_os_bling(bigint[]) to service_role;

-- As OS já importadas ganham os itens agora.
select public.gravar_itens_os_bling(array(select bling_id from public.os_bling where bruto is not null));
