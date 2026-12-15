-- Biblioteca técnica: etiqueta de versão, foto de referência e versão escolhida
-- na máquina. Autorizado pelo gestor em 15/12/2026 ("pode fazer o tag... depois
-- vamos alimentar com fotos que escolhemos da internet").
--
-- Por quê: a plaqueta costuma estar apagada, então quando um modelo tem mais de
-- uma versão (ex. antiga e atual) a pessoa escolhe olhando a etiqueta e a foto.
--
--   biblioteca_versoes.etiqueta     'mais_recente' / 'mais_antiga' (o gestor define na
--                                   aba Biblioteca; vazio = sem etiqueta).
--   biblioteca_versoes.foto_*       foto de referência da máquina (arquivo no mesmo
--                                   armazenamento privado, com a origem: endereço da
--                                   internet ou "arquivo enviado", data e quem pôs).
--   maquinas.biblioteca_versao_id   versão escolhida para aquela máquina. A troca é
--                                   gravada na linha do tempo (eventos) com quem e
--                                   quando, pelo gatilho que já audita as máquinas.
--
-- Desfazer:
--   alter table public.maquinas drop column if exists biblioteca_versao_id;
--   alter table public.biblioteca_versoes drop column if exists etiqueta,
--     drop column if exists foto_caminho, drop column if exists foto_origem,
--     drop column if exists foto_em, drop column if exists foto_por;

alter table public.biblioteca_versoes
  add column if not exists etiqueta text check (etiqueta is null or etiqueta in ('mais_recente', 'mais_antiga')),
  add column if not exists foto_caminho text,
  add column if not exists foto_origem text check (foto_origem is null or char_length(foto_origem) <= 1000),
  add column if not exists foto_em timestamptz,
  add column if not exists foto_por uuid references public.usuarios (id);

comment on column public.biblioteca_versoes.etiqueta is 'Mais recente / mais antiga, para escolher a versão quando a plaqueta está apagada.';
comment on column public.biblioteca_versoes.foto_caminho is 'Foto de referência da máquina no armazenamento privado biblioteca-tecnica.';
comment on column public.biblioteca_versoes.foto_origem is 'De onde veio a foto (endereço da internet ou arquivo enviado).';

alter table public.maquinas
  add column if not exists biblioteca_versao_id uuid references public.biblioteca_versoes (id) on delete set null;
comment on column public.maquinas.biblioteca_versao_id is 'Versão da biblioteca técnica escolhida para esta máquina (troca fica na linha do tempo).';
grant update (biblioteca_versao_id) on public.maquinas to authenticated;
