-- Toda resposta de fornecedor fica guardada (gestor, 26/12/2026: "pode programar", compra de peças, parte 1 de 4).
-- Antes, a resposta nova apagava a anterior em compras_cotacoes. Aqui ela só é acrescentada, nunca alterada.
--
-- Tabela nova, RLS ligado e SEM política: só o servidor lê e grava. Copia as respostas que já existem, uma vez.
-- Pode rodar de novo. Rodar ANTES do merge.
--
-- Desfazer: drop table if exists public.compras_respostas;

begin;

create table if not exists public.compras_respostas (
  id bigint generated always as identity primary key,
  lote_id bigint not null references public.compras_lotes (id) on delete cascade,
  grupo text not null,
  codigo text not null,
  fornecedor text not null references public.fornecedores (nome),
  nao_tem boolean not null default false,
  preco numeric(12,2) check (preco > 0),
  qtd_tem numeric(12,3),
  prazo text,
  respondido_em timestamptz not null default now(),
  por uuid references public.usuarios (id)
);
comment on table public.compras_respostas is 'Histórico das respostas dos fornecedores: só acrescenta. A que vale agora está em compras_cotacoes.';
create index if not exists compras_respostas_lote on public.compras_respostas (lote_id, id desc);

insert into public.compras_respostas (lote_id, grupo, codigo, fornecedor, nao_tem, preco, qtd_tem, prazo, respondido_em)
select c.lote_id, c.grupo, regexp_replace(c.grupo, '^E:', ''), c.fornecedor, c.nao_tem, c.preco, c.qtd_tem, c.prazo, c.respondido_em
from public.compras_cotacoes c
where c.respondido_em is not null and not exists (select 1 from public.compras_respostas);

alter table public.compras_respostas enable row level security;
revoke all on public.compras_respostas from anon, authenticated, public, service_role;
grant select, insert on public.compras_respostas to service_role;

commit;
notify pgrst, 'reload schema';
