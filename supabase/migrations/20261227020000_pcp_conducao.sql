-- "Faça agora", posição e lista da manhã do PCP (gestor, 26/12/2026: "pode programar fazendo tudo", passo 2).
-- Guarda o que o PCP respondeu em cada pergunta e o que deixou para depois. Nenhum dado atual muda, nada vai ao
-- Bling. Pode rodar de novo sem problema.
--
-- Desfazer: drop table if exists public.pcp_passos;

begin;

create table if not exists public.pcp_passos (
  id        bigint generated always as identity primary key,
  -- "sep:OS", "cot:lote:fornecedor", "via:lote:fornecedor", "manha", ou a chave da tarefa deixada para depois.
  chave     text not null check (length(chave) between 1 and 200),
  resposta  text not null check (length(resposta) between 1 and 40),
  -- Nova previsão de chegada dita pelo fornecedor.
  previsto  timestamptz,
  texto     text not null default '' check (length(texto) <= 300),
  em        timestamptz not null default now(),
  por       uuid references public.usuarios (id) on delete set null
);
comment on table public.pcp_passos is 'Respostas do PCP na posição de compra e separação, e tarefas deixadas para depois. Só o servidor lê e grava.';
create index if not exists pcp_passos_em on public.pcp_passos (em desc);

alter table public.pcp_passos enable row level security;
revoke all on public.pcp_passos from anon, authenticated, public;
grant select, insert on public.pcp_passos to service_role;

commit;
notify pgrst, 'reload schema';
