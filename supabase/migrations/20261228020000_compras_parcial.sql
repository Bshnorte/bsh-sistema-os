-- Compra parcial, "pedido feito" e receber parte (gestor, 26/12/2026: "pode programar", compra de peças, parte 2 de 4).
--
-- Fornecedor que tem 3 de 5: compra 3 dele e 2 de outro. Chegaram 2 de 3: 2 vão para a sacola e 1 continua na compra.
-- Para isso o item da compra se divide em partes, sempre pela mesma função e de uma vez só.
--
-- Nada do que está gravado muda: todo item de hoje fica como parte 1. Pode rodar de novo. Rodar ANTES do merge.
--
-- Desfazer (só enquanto nenhum item foi dividido):
--   drop function if exists public.compras_dividir(bigint, numeric);
--   drop index if exists public.compras_itens_uma_vez; drop index if exists public.compras_itens_estoque;
--   create unique index compras_itens_uma_vez on public.compras_itens (bling_id, chave) where bling_id is not null and situacao in ('cotando', 'marcus', 'comprada');
--   create unique index compras_itens_estoque on public.compras_itens (lote_id, chave) where bling_id is null and situacao in ('cotando', 'marcus', 'comprada');
--   alter table public.compras_itens drop column if exists parte, drop column if exists pedido_em, drop column if exists pedido_por;
--   alter table public.oficina_pecas drop column if exists recebida;

begin;

alter table public.compras_itens add column if not exists parte smallint not null default 1 check (parte >= 1);
alter table public.compras_itens add column if not exists pedido_em timestamptz;
alter table public.compras_itens add column if not exists pedido_por uuid references public.usuarios (id);
comment on column public.compras_itens.parte is 'A mesma peça da mesma OS comprada em partes: 1, 2, 3...';
comment on column public.compras_itens.pedido_em is 'Quando o PCP fez o pedido ao fornecedor, depois da aprovação.';

alter table public.oficina_pecas add column if not exists recebida numeric(12,3) check (recebida > 0);
comment on column public.oficina_pecas.recebida is 'Unidades que já chegaram da compra enquanto a peça não está completa; soma com guardada. Vazio = completa ou só do estoque.';

-- A mesma parte nunca está em dois lotes ao mesmo tempo.
drop index if exists public.compras_itens_uma_vez;
create unique index compras_itens_uma_vez on public.compras_itens (bling_id, chave, parte)
  where bling_id is not null and situacao in ('cotando', 'marcus', 'comprada');
drop index if exists public.compras_itens_estoque;
create unique index compras_itens_estoque on public.compras_itens (lote_id, chave, parte)
  where bling_id is null and situacao in ('cotando', 'marcus', 'comprada');

-- Deixa p_qtd no item e põe o resto num item novo, igual em tudo. Devolve o número do novo.
create or replace function public.compras_dividir(p_item bigint, p_qtd numeric)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.compras_itens;
  novo bigint;
  proxima smallint;
begin
  select * into i from public.compras_itens where id = p_item for update;
  if i.id is null or i.situacao not in ('cotando', 'marcus', 'comprada') then raise exception 'item % não pode ser dividido', p_item; end if;
  if p_qtd is null or p_qtd <= 0 or p_qtd >= i.qtd then raise exception 'quantidade inválida para dividir'; end if;
  -- Duas divisões da mesma peça ao mesmo tempo esperam uma pela outra.
  perform pg_advisory_xact_lock(hashtextextended('compras_dividir:' || coalesce(i.bling_id::text, 'E' || i.lote_id) || ':' || i.chave, 0));
  select max(x.parte) + 1 into proxima from public.compras_itens x
    where x.chave = i.chave and (x.bling_id = i.bling_id or (i.bling_id is null and x.bling_id is null));
  insert into public.compras_itens (lote_id, bling_id, chave, codigo, nome, marca, qtd, codigo_usado, situacao, fornecedor, preco, prazo, hunter_os, cliente_aceitou_em, origem, criado_em, decidido_em, pedido_em, pedido_por, parte)
    values (i.lote_id, i.bling_id, i.chave, i.codigo, i.nome, i.marca, i.qtd - p_qtd, i.codigo_usado, i.situacao, i.fornecedor, i.preco, i.prazo, i.hunter_os, i.cliente_aceitou_em, i.origem, i.criado_em, i.decidido_em, i.pedido_em, i.pedido_por, proxima)
    returning id into novo;
  update public.compras_itens set qtd = p_qtd where id = p_item;
  -- O saldo do Bling guardado na aprovação vale para as duas partes.
  insert into public.compras_entradas (item_id, situacao, saldo_base, saldo_visto, sem_cadastro)
    select novo, 'a_caminho', e.saldo_base, e.saldo_visto, e.sem_cadastro from public.compras_entradas e where e.item_id = p_item and e.situacao = 'a_caminho';
  return novo;
end $$;
revoke execute on function public.compras_dividir(bigint, numeric) from public, anon, authenticated;
grant execute on function public.compras_dividir(bigint, numeric) to service_role;

commit;
notify pgrst, 'reload schema';
