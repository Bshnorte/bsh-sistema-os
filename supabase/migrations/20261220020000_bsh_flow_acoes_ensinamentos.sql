-- BSH Flow (especificação visual v1.0, gestor 20/12/2026): plano de ação e "Ensinar à IA".
--
-- 1) revisao_ia_acoes: livro do plano de ação de cada OS. Cada mudança de estado é uma
--    LINHA NOVA (nada é sobrescrito): o estado atual de uma ação é a linha mais recente de
--    (bling_id, chave). Nada é marcado como feito sozinho: só quem clica.
-- 2) revisao_ia_ensinamentos: decisão humana e motivo sobre uma recomendação da IA. Só os
--    VALIDADOS pelo gestor voltam para as próximas revisões (escopo modelo ou regra geral);
--    "só esta OS" fica como exceção registrada. Nunca altera o documento mestre.
--
-- Rodar no SQL Editor do Supabase (bsh-os-dev) ANTES do merge do PR do plano de ação.
-- Sem este SQL o plano aparece sem salvar e a caixa "Ensinar à IA" avisa que falta o SQL.
--
-- Desfazer:
--   drop table if exists public.revisao_ia_ensinamentos;
--   drop table if exists public.revisao_ia_acoes;

create table if not exists public.revisao_ia_acoes (
  id            bigint generated always as identity primary key,
  bling_id      bigint not null,
  revisao_id    bigint,
  chave         text not null check (char_length(chave) between 1 and 40),
  texto         text not null check (char_length(texto) between 1 and 300),
  responsavel   text not null check (char_length(responsavel) between 1 and 40),
  estado        text not null check (estado in ('pendente', 'andamento', 'feito', 'nao_se_aplica')),
  nota          text check (nota is null or char_length(nota) <= 300),
  criado_por    uuid references public.usuarios (id),
  criado_em     timestamptz not null default now()
);
create index if not exists revisao_ia_acoes_os on public.revisao_ia_acoes (bling_id, chave, criado_em desc);
comment on table public.revisao_ia_acoes is
  'Plano de ação do relatório da revisão (BSH Flow): uma linha por mudança de estado; o atual é a mais recente de (bling_id, chave). Só o servidor lê e grava.';

alter table public.revisao_ia_acoes enable row level security;
revoke all on public.revisao_ia_acoes from anon, authenticated, public;
grant select, insert on public.revisao_ia_acoes to service_role;

create table if not exists public.revisao_ia_ensinamentos (
  id             bigint generated always as identity primary key,
  bling_id       bigint,
  revisao_id     bigint,
  modelo         text check (modelo is null or char_length(modelo) <= 80),
  tipo           text not null check (tipo in ('tecnico', 'comercial', 'estrategico')),
  escopo         text not null check (escopo in ('esta_os', 'modelo', 'regra_geral')),
  recomendacao   text check (recomendacao is null or char_length(recomendacao) <= 600),
  decisao        text not null check (char_length(decisao) between 1 and 600),
  motivo         text not null check (char_length(motivo) between 1 and 1000),
  validado       boolean not null default false,
  validado_por   uuid references public.usuarios (id),
  validado_em    timestamptz,
  criado_por     uuid references public.usuarios (id),
  criado_em      timestamptz not null default now()
);
create index if not exists revisao_ia_ensinamentos_busca on public.revisao_ia_ensinamentos (validado, escopo, modelo);
comment on table public.revisao_ia_ensinamentos is
  'Ensinar à IA (BSH Flow): decisão humana e motivo; só os validados pelo gestor (escopo modelo/regra geral) entram nas próximas revisões. Só o servidor lê e grava.';

alter table public.revisao_ia_ensinamentos enable row level security;
revoke all on public.revisao_ia_ensinamentos from anon, authenticated, public;
grant select, insert, update on public.revisao_ia_ensinamentos to service_role;
