-- Nº da nota fiscal / remessa na entrada da máquina (pedido do gestor, 07/12/2026).
-- Serve para remessa de fábrica (várias máquinas na mesma nota) e para garantia
-- (a foto da nota continua sendo a exigência da garantia de fábrica; aqui fica o
-- número para busca). Fica na OS: cada entrada tem a sua nota/remessa.

alter table public.ordens_servico
  add column nota_fiscal text check (nota_fiscal is null or char_length(nota_fiscal) between 1 and 60),
  add column nota_fiscal_normalizada text
    generated always as (nullif(upper(regexp_replace(coalesce(nota_fiscal, ''), '[^A-Za-z0-9]', '', 'g')), '')) stored;

create index ordens_servico_nota_fiscal_idx on public.ordens_servico (nota_fiscal_normalizada)
  where nota_fiscal_normalizada is not null;

grant update (nota_fiscal) on public.ordens_servico to authenticated;
