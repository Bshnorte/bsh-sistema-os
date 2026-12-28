-- Matriz de compra do PCP (gestor, 28/12/2026): conferência da peça do Hunter e valor real de cada busca.
-- Só acrescenta colunas; pode rodar mais de uma vez.
begin;

alter table public.compras_itens
  add column if not exists hunter_conferida_em timestamptz,
  add column if not exists hunter_conferida_por uuid references public.usuarios (id);
comment on column public.compras_itens.hunter_conferida_em is 'Alguém olhou a peça usada na bancada e disse que serve. Vazio = reservada, falta conferir.';

alter table public.compras_lotes
  add column if not exists fretes jsonb not null default '{}'::jsonb;
comment on column public.compras_lotes.fretes is 'Valor real da busca por fornecedor neste lote, ex.: {"Gama": 18}. Sem valor, vale o parâmetro "compras" da loja.';

alter table public.hunter_pecas_usadas
  add column if not exists nao_serve boolean not null default false;
comment on column public.hunter_pecas_usadas.nao_serve is 'A peça foi conferida e não serve: a máquina não é oferecida de novo para ela.';

commit;
notify pgrst, 'reload schema';
