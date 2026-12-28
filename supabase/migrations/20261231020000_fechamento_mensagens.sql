-- Central de Fechamento, etapa 3 (gestor, 27/12/2026: "Comunicação integrada Kommo"): quem mandou o quê pela tela.
--
-- A conversa continua morando no Kommo; aqui fica só o registro do que saiu POR ESTA TELA, porque no Kommo a mensagem
-- mandada pela integração não diz qual vendedor escreveu. A linha entra ANTES do envio, com uma chave única: dois
-- cliques no mesmo botão não mandam duas vezes, e um envio que ficou sem resposta não some.
--
-- Tabela nova, RLS ligado e SEM política: só o servidor lê e grava. Pode rodar de novo.
-- Sem este SQL a tela mostra a conversa, mas não deixa mandar.
--
-- Desfazer: drop table if exists public.fechamento_mensagens;

begin;

create table if not exists public.fechamento_mensagens (
  id bigint generated always as identity primary key,
  chave uuid not null unique,
  bling_id bigint,
  venda_id bigint references public.fechamento_vendas (id),
  talk_id bigint not null,
  contato_kommo_id bigint not null,
  texto text not null default '' check (char_length(texto) <= 4000),
  anexo text check (char_length(anexo) <= 120),
  situacao text not null default 'enviando' check (situacao in ('enviando', 'enviada', 'recusada', 'incerta')),
  kommo_id text,
  erro text check (char_length(erro) <= 400),
  feito_por uuid not null references public.usuarios (id),
  feito_em timestamptz not null default now(),
  check ((bling_id is null) <> (venda_id is null)),
  check (texto <> '' or anexo is not null)
);
create index if not exists fechamento_mensagens_talk on public.fechamento_mensagens (talk_id, id desc);
comment on table public.fechamento_mensagens is 'Mensagens mandadas ao cliente pela Central de Fechamento. "incerta" = o Kommo não respondeu: pode ter saído.';

alter table public.fechamento_mensagens enable row level security;
revoke all on public.fechamento_mensagens from anon, authenticated, public, service_role;
grant select, insert, update on public.fechamento_mensagens to service_role;

commit;
notify pgrst, 'reload schema';
