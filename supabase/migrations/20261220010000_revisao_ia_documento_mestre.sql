-- Documento mestre da revisão da IA (gestor, 20/12/2026).
--
-- O gestor cola na tela IA o texto das regras e princípios da loja para a IA que revisa as
-- OS orçadas. Cada "Salvar" cria uma VERSÃO nova (nada é sobrescrito); a mais recente é a
-- que vale. A revisão só usa o documento quando o gestor liga "Usar nas revisões"
-- (parametros_loja.revisao_ia.documento_mestre, começa DESLIGADO). Cada revisão anota a
-- versão usada em revisoes_ia.documento_versao.
--
-- Rodar no SQL Editor do Supabase (bsh-os-dev) ANTES do merge. Sem este SQL a caixa da
-- tela IA avisa que falta o SQL e as revisões seguem como hoje (sem documento).
--
-- Desfazer:
--   alter table public.revisoes_ia drop column if exists documento_versao;
--   drop table if exists public.revisao_ia_documentos;

create table if not exists public.revisao_ia_documentos (
  versao      int generated always as identity primary key,
  texto       text not null check (char_length(texto) between 1 and 80000),
  nota        text check (nota is null or char_length(nota) <= 200),
  criado_por  uuid references public.usuarios (id),
  criado_em   timestamptz not null default now()
);
comment on table public.revisao_ia_documentos is
  'Documento mestre da revisão da IA: uma linha por versão salva pelo gestor; a maior versão é a atual. Só o servidor lê e grava.';

alter table public.revisao_ia_documentos enable row level security;
revoke all on public.revisao_ia_documentos from anon, authenticated, public;
grant select, insert on public.revisao_ia_documentos to service_role;

alter table public.revisoes_ia add column if not exists documento_versao int;
comment on column public.revisoes_ia.documento_versao is
  'Versão do documento mestre usada nesta revisão (null = sem documento).';
