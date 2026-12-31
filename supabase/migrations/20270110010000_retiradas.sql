-- Retirada de máquinas no Painel de OS (especificação v1.0 do gestor, fase 2, 31/12/2026).
--
-- retiradas: cada pedido de retirada, um por OS (quem pediu, quando, máquina e o saldo consultado na hora).
-- retirada_papeis: cada papel mandado para a térmica MP-4200, o primeiro e as reimpressões, com o resultado.
-- É registro nosso: nada vai ao Bling, a situação da OS não muda e nenhuma mensagem sai para o cliente.
-- O índice retiradas_ativa impede dois pedidos valendo para a mesma OS, mesmo com dois cliques ao mesmo tempo.
--
-- Tabelas novas, RLS ligado e SEM política: só o servidor lê e grava. Nada do que existe muda. Pode rodar de novo.
-- Sem este SQL o Painel funciona como antes, sem o botão Retirar.
--
-- Desfazer: drop table if exists public.retirada_papeis, public.retiradas;

begin;

create table if not exists public.retiradas (
  id uuid primary key default gen_random_uuid(),
  lote uuid,
  bling_id bigint not null,
  numero text not null,
  cliente text not null,
  maquina text not null,
  situacao text not null,
  saldo numeric(10, 2) check (saldo >= 0),
  conferir text check (char_length(conferir) <= 200),
  atendente text not null,
  pedida_por uuid not null references public.usuarios (id),
  pedida_em timestamptz not null default now(),
  cancelada_em timestamptz,
  cancelada_por uuid references public.usuarios (id),
  cancelada_motivo text check (char_length(cancelada_motivo) between 3 and 200),
  constraint retiradas_saldo_ou_conferir check ((saldo is null) = (conferir is not null)),
  constraint retiradas_cancelada_com_motivo check ((cancelada_em is null) = (cancelada_por is null) and (cancelada_em is null) = (cancelada_motivo is null))
);
-- O que forma o saldo, linha a linha, para o papel e a reimpressão saírem iguais.
alter table public.retiradas add column if not exists linhas jsonb check (jsonb_typeof(linhas) = 'array');
comment on table public.retiradas is 'Pedidos de retirada de máquina feitos no Painel de OS. Registro interno: não muda a OS no Bling.';
comment on column public.retiradas.lote is 'O mesmo em todas as máquinas pedidas juntas; vazio quando foi uma só.';
comment on column public.retiradas.saldo is 'Saldo em aberto consultado no pedido. Vazio = a conferir, e o porquê fica em conferir.';
create unique index if not exists retiradas_ativa on public.retiradas (bling_id) where cancelada_em is null;
create index if not exists retiradas_pedida on public.retiradas (pedida_em desc);

create table if not exists public.retirada_papeis (
  id bigint generated always as identity primary key,
  retirada_id uuid not null references public.retiradas (id),
  reimpressao boolean not null default false,
  trabalho_id bigint,
  estado text not null default 'enviando' check (estado in ('enviando', 'na_fila', 'impressa', 'falhou', 'sem_conexao')),
  detalhe text check (char_length(detalhe) <= 500),
  pedido_por uuid not null references public.usuarios (id),
  pedido_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table public.retirada_papeis is 'Papéis de retirada mandados para a térmica MP-4200 pelo PrintNode, com o resultado de cada um.';
create index if not exists retirada_papeis_retirada on public.retirada_papeis (retirada_id, id desc);

alter table public.retiradas enable row level security;
alter table public.retirada_papeis enable row level security;
revoke all on public.retiradas, public.retirada_papeis from anon, authenticated, public, service_role;
grant select, insert, update on public.retiradas, public.retirada_papeis to service_role;

commit;
notify pgrst, 'reload schema';
