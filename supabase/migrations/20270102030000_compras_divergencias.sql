-- O que veio diferente do combinado (gestor, 28/12/2026, entrega 4 da compra do PCP): preço, peça errada ou com defeito.
-- Tabela nova, RLS ligado e SEM política: só o servidor lê e grava. Só acrescenta; a única mudança é marcar a peça devolvida.
-- Pode rodar de novo. Rodar ANTES do merge.
--
-- Desfazer: drop table if exists public.compras_divergencias;

begin;

create table if not exists public.compras_divergencias (
  id bigint generated always as identity primary key,
  lote_id bigint not null references public.compras_lotes (id) on delete cascade,
  bling_id bigint,
  codigo text not null,
  nome text not null,
  fornecedor text not null references public.fornecedores (nome),
  tipo text not null check (tipo in ('preco', 'errada', 'defeito')),
  qtd numeric(12,3) not null check (qtd > 0),
  preco_combinado numeric(12,2),
  preco_cobrado numeric(12,2),
  em timestamptz not null default now(),
  por uuid references public.usuarios (id),
  devolvida_em timestamptz,
  devolvida_por uuid references public.usuarios (id)
);
comment on table public.compras_divergencias is 'Recebimento da compra: preço diferente do aprovado, peça errada ou com defeito, e se já voltou ao fornecedor.';
create index if not exists compras_divergencias_lote on public.compras_divergencias (lote_id, id desc);

alter table public.compras_divergencias enable row level security;
revoke all on public.compras_divergencias from anon, authenticated, public, service_role;
grant select, insert on public.compras_divergencias to service_role;
grant update (devolvida_em, devolvida_por) on public.compras_divergencias to service_role;

commit;
notify pgrst, 'reload schema';
