-- Contatos com o cliente registrados no Painel de OS (protótipo V3 aprovado pelo gestor em 27/12/2026, parte 2 de 2).
--
-- Cada linha é uma conversa: quem falou, quando, o que o cliente respondeu e o dia em que a OS volta ao "Fazer hoje".
-- É só anotação nossa: nada vai ao Bling e nenhuma mensagem sai para o cliente.
-- Desfazer um registro não apaga a linha: marca desfeito_em, e ela deixa de valer.
--
-- Tabela nova, RLS ligado e SEM política: só o servidor lê e grava. Nada do que existe muda. Pode rodar de novo.
-- Sem esta tabela o Painel funciona como antes, sem o botão Registrar.
--
-- Desfazer: drop table if exists public.painel_contatos;

begin;

create table if not exists public.painel_contatos (
  id bigint generated always as identity primary key,
  bling_id bigint not null,
  numero text not null,
  fila text not null check (fila in ('ap', 'ri', 'pr', 're', 'tx')),
  resultado text not null check (char_length(resultado) between 1 and 40),
  dia date,
  motivo text check (char_length(motivo) <= 40),
  obs text check (char_length(obs) <= 300),
  volta_em date,
  feito_por uuid not null references public.usuarios (id),
  feito_em timestamptz not null default now(),
  desfeito_em timestamptz,
  desfeito_por uuid references public.usuarios (id)
);
comment on table public.painel_contatos is 'Resultado de cada contato com o cliente, registrado no Painel de OS. Anotação interna: não vai ao Bling.';
comment on column public.painel_contatos.dia is 'Dia combinado com o cliente (retirada, nova data ou retorno).';
comment on column public.painel_contatos.volta_em is 'Dia em que a OS volta ao "Fazer hoje".';
create index if not exists painel_contatos_os on public.painel_contatos (bling_id, id desc);
create index if not exists painel_contatos_feito on public.painel_contatos (feito_em desc);

alter table public.painel_contatos enable row level security;
revoke all on public.painel_contatos from anon, authenticated, public, service_role;
grant select, insert, update on public.painel_contatos to service_role;

commit;
notify pgrst, 'reload schema';
