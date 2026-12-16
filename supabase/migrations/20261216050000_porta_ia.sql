-- Porta de IA: ChatGPT (OpenAI) e Claude (Anthropic) lado a lado (gestor, 16/12/2026).
-- Decisões do gestor em 16/12: provedor escolhido POR TAREFA; chaves próprias do sistema
-- (OPENAI_API_KEY e ANTHROPIC_API_KEY, só na Vercel); teto de US$ 50 por mês para os
-- dois juntos; contador de gasto só para o gestor; primeira etapa SÓ LEITURA; teste cego
-- com 12 casos reais antes de ligar para os atendentes.
--
-- * ia_chamadas: cada chamada à IA (tarefa, provedor, modelo, tokens, custo em US$, tempo).
--   É a base do contador e do teto do mês. Nenhum texto de cliente é guardado aqui.
-- * ia_testes / ia_teste_respostas: rodadas do teste cego. Cada caso tem a resposta A e a B;
--   qual provedor é A ou B é sorteado e só aparece depois de "Revelar".
-- * parametros_loja 'ia': teto do mês, provedor e modelo de cada tarefa, reserva.
--
-- Quem vê: só o gestor, sempre pelo servidor (depois de exigirGestor). O RLS fica ligado e
-- nenhum usuário logado lê ou grava direto. Nada vai ao Bling e nenhuma mensagem sai.
--
-- Desfazer:
--   drop table if exists public.ia_teste_respostas, public.ia_testes, public.ia_chamadas;
--   delete from public.parametros_loja where chave = 'ia';

create table public.ia_chamadas (
  id              bigint generated always as identity primary key,
  criado_em       timestamptz not null default now(),
  usuario_id      uuid references public.usuarios (id),
  tarefa          text not null,
  provedor        text not null check (provedor in ('openai', 'anthropic')),
  modelo          text not null,
  origem          text not null default 'uso' check (origem in ('uso', 'teste')),
  tokens_entrada  integer not null default 0,
  tokens_saida    integer not null default 0,
  custo_usd       numeric(12, 6) not null default 0,
  ms              integer,
  ok              boolean not null default true,
  erro            text
);
create index ia_chamadas_quando on public.ia_chamadas (criado_em desc);
comment on table public.ia_chamadas is 'Cada chamada à IA (sem o texto): custo e tokens para o contador e o teto do mês. Só o servidor grava.';

create table public.ia_testes (
  rodada      integer generated always as identity primary key,
  criado_em   timestamptz not null default now(),
  criado_por  uuid references public.usuarios (id),
  revelado    boolean not null default false,
  revelado_em timestamptz
);
comment on table public.ia_testes is 'Rodadas do teste cego ChatGPT x Claude.';

create table public.ia_teste_respostas (
  id           uuid primary key default gen_random_uuid(),
  rodada       integer not null references public.ia_testes (rodada) on delete cascade,
  caso         text not null,
  tarefa       text not null,
  rotulo       text not null check (rotulo in ('A', 'B')),
  provedor     text not null check (provedor in ('openai', 'anthropic')),
  modelo       text not null,
  resposta     text,
  erro         text,
  custo_usd    numeric(12, 6) not null default 0,
  ms           integer,
  nota         smallint check (nota between 1 and 5),
  erro_grave   boolean not null default false,
  comentario   text check (comentario is null or length(comentario) <= 500),
  criado_em    timestamptz not null default now(),
  avaliado_em  timestamptz,
  unique (rodada, caso, rotulo)
);
comment on table public.ia_teste_respostas is 'Respostas A e B de cada caso do teste cego, com a nota do gestor.';

alter table public.ia_chamadas enable row level security;
alter table public.ia_testes enable row level security;
alter table public.ia_teste_respostas enable row level security;
revoke all on public.ia_chamadas, public.ia_testes, public.ia_teste_respostas from anon, authenticated, public;
grant select, insert, update, delete on public.ia_chamadas, public.ia_testes, public.ia_teste_respostas to service_role;

insert into public.parametros_loja (chave, valor, descricao) values (
  'ia',
  '{
    "teto_usd": 50,
    "reserva": false,
    "tarefas": {
      "chavinha":  {"provedor": null, "modelo_openai": "gpt-6.2-sol", "modelo_anthropic": "claude-sonnet-5-5"},
      "revisao":   {"provedor": null, "modelo_openai": "gpt-6.2-sol", "modelo_anthropic": "claude-sonnet-5-5"},
      "hunter":    {"provedor": null, "modelo_openai": "gpt-6.2-sol", "modelo_anthropic": "claude-sonnet-5-5"},
      "tecnico":   {"provedor": null, "modelo_openai": "gpt-6.2-sol", "modelo_anthropic": "claude-sonnet-5-5"}
    }
  }'::jsonb,
  'Porta de IA: teto do mês em US$ (os dois provedores juntos), provedor e modelo de cada tarefa. Provedor vazio = escolher depois do teste cego.'
) on conflict (chave) do nothing;
