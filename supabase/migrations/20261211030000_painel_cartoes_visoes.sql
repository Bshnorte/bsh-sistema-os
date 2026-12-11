-- Painel de OS: nova organização da visão operacional (resumo aprovado pelo gestor em 11/12/2026).
--
-- * painel_preferencias: os 2 cartões que CADA usuário escolhe no topo do painel.
-- * painel_visoes: visões salvas (nome + filtros) de cada usuário.
--   Cada pessoa só vê e mexe nas próprias linhas (RLS).
-- * parametros_loja.feriados: completa 2025 e 2026 (a média de OS por dia de loja aberta
--   olha os 12 meses anteriores). Feriados nacionais, do Amazonas e de Manaus.
-- * parametros_loja.situacoes_fora_painel: nomes de situações do Bling que o painel não
--   mostra (ex.: a situação "não gerida pelo sistema" do inventário). Começa vazia.
--
-- Requer a migração 20261211020000 (parametros_loja e vendedores_bling) aplicada antes.
-- Nada muda no Bling.
--
-- Desfazer:
--   drop table if exists public.painel_visoes;
--   drop table if exists public.painel_preferencias;
--   delete from public.parametros_loja where chave = 'situacoes_fora_painel';

create table public.painel_preferencias (
  usuario_id     uuid primary key references public.usuarios (id) on delete cascade,
  cartoes        text[] not null default '{atrasadas,em_aberto}' check (cardinality(cartoes) <= 2),
  atualizado_em  timestamptz not null default now()
);
comment on table public.painel_preferencias is 'Os 2 cartões que cada usuário escolhe no topo do Painel de OS.';

alter table public.painel_preferencias enable row level security;
revoke all on public.painel_preferencias from anon, authenticated, public, service_role;
grant select, insert, update on public.painel_preferencias to authenticated;
grant select on public.painel_preferencias to service_role;
create policy "cada usuario le os proprios cartoes" on public.painel_preferencias for select to authenticated
  using (usuario_id = (select auth.uid()) and (select public.eh_usuario_ativo()));
create policy "cada usuario grava os proprios cartoes" on public.painel_preferencias for insert to authenticated
  with check (usuario_id = (select auth.uid()) and (select public.eh_usuario_ativo()));
create policy "cada usuario muda os proprios cartoes" on public.painel_preferencias for update to authenticated
  using (usuario_id = (select auth.uid()) and (select public.eh_usuario_ativo()))
  with check (usuario_id = (select auth.uid()));

create table public.painel_visoes (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null default auth.uid() references public.usuarios (id) on delete cascade,
  nome        text not null check (char_length(btrim(nome)) between 1 and 40),
  filtros     text not null default '' check (char_length(filtros) <= 1500),
  criado_em   timestamptz not null default now(),
  unique (usuario_id, nome)
);
comment on table public.painel_visoes is 'Visões salvas do Painel de OS (nome + filtros da página), de cada usuário.';

alter table public.painel_visoes enable row level security;
revoke all on public.painel_visoes from anon, authenticated, public, service_role;
grant select, insert, update, delete on public.painel_visoes to authenticated;
grant select on public.painel_visoes to service_role;
create policy "cada usuario le as proprias visoes" on public.painel_visoes for select to authenticated
  using (usuario_id = (select auth.uid()) and (select public.eh_usuario_ativo()));
create policy "cada usuario cria as proprias visoes" on public.painel_visoes for insert to authenticated
  with check (usuario_id = (select auth.uid()) and (select public.eh_usuario_ativo()));
create policy "cada usuario muda as proprias visoes" on public.painel_visoes for update to authenticated
  using (usuario_id = (select auth.uid()) and (select public.eh_usuario_ativo()))
  with check (usuario_id = (select auth.uid()));
create policy "cada usuario apaga as proprias visoes" on public.painel_visoes for delete to authenticated
  using (usuario_id = (select auth.uid()) and (select public.eh_usuario_ativo()));

-- Feriados completos de 2025 a 2027 (o gestor pode editar depois).
insert into public.parametros_loja (chave, valor, descricao) values
('feriados', '[
  "2025-01-01", "2025-04-18", "2025-04-21", "2025-05-01", "2025-09-05", "2025-09-07", "2025-10-12",
  "2025-10-24", "2025-11-02", "2025-11-15", "2025-11-20", "2025-12-08", "2025-12-25",
  "2026-01-01", "2026-04-03", "2026-04-21", "2026-05-01", "2026-09-05", "2026-09-07", "2026-10-12",
  "2026-10-24", "2026-11-02", "2026-11-15", "2026-11-20", "2026-12-08", "2026-12-25",
  "2027-01-01", "2027-03-26", "2027-04-21", "2027-05-01", "2027-09-05", "2027-09-07", "2027-10-12",
  "2027-10-24", "2027-11-02", "2027-11-15", "2027-11-20", "2027-12-08", "2027-12-25"
]'::jsonb, 'Dias em que a loja não abre (nacionais, Amazonas e Manaus). Não contam como dia útil nem como dia de loja aberta.'),
('situacoes_fora_painel', '[]'::jsonb, 'Nomes de situações do Bling que o painel não mostra (além das finalizadas).')
on conflict (chave) do update set valor = excluded.valor, descricao = excluded.descricao, atualizado_em = now()
  where public.parametros_loja.chave = 'feriados';
