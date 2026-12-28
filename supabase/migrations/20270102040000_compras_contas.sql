-- Qual conta a pagar do Bling é de cada compra, quando a Patricia escolhe à mão (gestor, 28/12/2026, entrega 7 da compra do PCP).
-- O Bling continua SOMENTE LEITURA: aqui fica só o número da conta. Pago ou em aberto é lido no Bling na hora.
-- Tabela nova, RLS ligado e SEM política: só o servidor lê e grava. Pode rodar de novo. Rodar ANTES do merge.
--
-- Desfazer: drop table if exists public.compras_contas;

begin;

create table if not exists public.compras_contas (
  lote_id bigint not null references public.compras_lotes (id) on delete cascade,
  fornecedor text not null references public.fornecedores (nome),
  conta_id bigint not null check (conta_id > 0),
  em timestamptz not null default now(),
  por uuid references public.usuarios (id),
  primary key (lote_id, fornecedor, conta_id)
);
comment on table public.compras_contas is 'Conta a pagar do Bling escolhida à mão para uma compra (lote e fornecedor). A que bate pelo valor não é gravada.';

alter table public.compras_contas enable row level security;
revoke all on public.compras_contas from anon, authenticated, public, service_role;
grant select, insert, delete on public.compras_contas to service_role;

commit;
notify pgrst, 'reload schema';
