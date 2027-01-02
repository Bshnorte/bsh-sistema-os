-- Salvar a OS tem prioridade sobre as leituras automáticas do Bling (gestor, 01/01/2027: "Sim, salvar primeiro").
-- O Bling aceita 3 pedidos por segundo, divididos com o Make. Enquanto alguém abre a prévia ou grava uma OS, as
-- leituras automáticas do sistema esperam. E cada aviso de "O Bling está ocupado" fica anotado com a hora.
-- Só duas tabelas novas: nenhum dado atual muda e nada muda no Bling. Pode rodar de novo sem problema.
--
-- Desfazer: drop table if exists public.salvar_prioridade, public.bling_ocupado;

begin;

create table if not exists public.salvar_prioridade (
  id   int primary key default 1 check (id = 1),
  ate  timestamptz
);
comment on table public.salvar_prioridade is 'Até quando as leituras automáticas do Bling esperam quem está salvando uma OS (uma linha só). Vence sozinha.';
insert into public.salvar_prioridade (id) values (1) on conflict (id) do nothing;

create table if not exists public.bling_ocupado (
  id       bigint generated always as identity primary key,
  em       timestamptz not null default now(),
  metodo   text not null,
  caminho  text not null
);
create index if not exists bling_ocupado_em on public.bling_ocupado (em desc);
comment on table public.bling_ocupado is 'Cada vez que o Bling recusou 4 vezes seguidas por limite de pedidos (HTTP 429). Sem dados do cliente: só o método e o caminho.';

alter table public.salvar_prioridade enable row level security;
alter table public.bling_ocupado enable row level security;
revoke all on public.salvar_prioridade, public.bling_ocupado from anon, authenticated, public;
grant select, insert, update on public.salvar_prioridade, public.bling_ocupado to service_role;

commit;
notify pgrst, 'reload schema';
