-- =====================================================================
-- Pedaço 4 (parte 1): guarda da conexão com o Bling
-- Sistema de OS da BSH Norte — migração 0004
--
-- A conexão do sistema com o Bling (app próprio "BSH Painel OS", separado
-- do Make) gera um token de acesso (~6 h) e um token de renovação
-- (~30 dias). Eles ficam SÓ aqui, cifrados pelo servidor (AES-256-GCM),
-- e só o servidor (chave secreta do Supabase) lê ou grava.
--   * RLS ligado e NENHUMA política: login comum não enxerga nada.
--   * Nenhum privilégio para anon nem authenticated.
--   * Nada é escrito no Bling por este pedaço (somente leitura).
--
-- Como desfazer (somente em DEV):
--   drop table if exists public.credenciais_integracao;
-- =====================================================================

create table public.credenciais_integracao (
  servico              text primary key check (servico in ('bling')),
  dados_cifrados       text not null,
  expira_em            timestamptz not null,
  renovacao_expira_em  timestamptz,
  versao               integer not null default 1,
  conectado_por        uuid references public.usuarios (id),
  conectado_em         timestamptz not null default now(),
  renovado_em          timestamptz,
  ultimo_erro          text
);

comment on table public.credenciais_integracao is
  'Tokens de integração (cifrados). Só o servidor acessa. Nunca exibir.';

alter table public.credenciais_integracao enable row level security;
revoke all on public.credenciais_integracao from anon, authenticated, public;
-- Só o servidor (service_role). No Supabase hospedado novas tabelas não
-- ganham esse acesso sozinhas: sem esta linha a conexão falha (erro-banco).
grant select, insert, update, delete on public.credenciais_integracao to service_role;
