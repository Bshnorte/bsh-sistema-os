-- Biblioteca técnica: manuais e informativos técnicos dos fabricantes, por modelo.
-- Autorizado pelo gestor em 16/12/2026 ("pode coletar"): 20 modelos mais frequentes
-- (10 Bosch + 10 Makita), guardando só o LINK OFICIAL e o TEXTO pesquisável.
-- O PDF continua no site do fabricante (não vai para o banco nem para o Storage).
--
-- O que guarda:
--   biblioteca_documentos          um registro por documento (manual, boletim, vídeo...),
--                                  com os modelos e os códigos de produto que ele cobre;
--   biblioteca_documento_paginas   texto de cada página (só as páginas em português nos
--                                  manuais multilíngues) + índice de busca em português.
--
-- Como liga à máquina:
--   Bosch: codigos_produto do documento x biblioteca_versoes.codigo_produto.
--          Código completo (3611BA02D0) casa igual; código com pontos no manual
--          ("3 611 BA0 0..") vira prefixo (3611BA00) e casa pelo começo.
--   Makita (e Bosch sem código no manual): modelos (HR2470, GWS850...) x apelidos da versão.
--   Só entram no banco os documentos escolhidos para os modelos que temos (o mais novo
--   que cita o código da nossa versão; sem código, o mais novo do modelo).
--   A view biblioteca_documentos_por_versao faz as duas ligações.
--
-- Uso: manuais de instrução são públicos (pode mandar o link ao cliente);
-- boletins/Infotec/CI-Técnica (etapa 2) são de área de revendedor: só uso interno.
--
-- Quem lê: todo usuário ativo. Quem grava: só o servidor / SQL do gestor.
--
-- Desfazer:
--   drop view if exists public.biblioteca_documentos_por_versao;
--   drop table if exists public.biblioteca_documento_paginas;
--   drop table if exists public.biblioteca_documentos;

create table public.biblioteca_documentos (
  id               text primary key,                 -- ex.: 'bosch-1600A00X6Z', 'makita-HR2470094846'
  fabricante       text not null check (fabricante in ('Bosch', 'Makita')),
  tipo             text not null default 'manual'
                   check (tipo in ('manual', 'boletim', 'manual_servico', 'recomendacao', 'video')),
  titulo           text not null,
  numero           text not null default '',         -- nº do documento (Bosch: 1 600 A00 X6Z)
  ano              int,
  idioma           text not null default 'pt-BR',
  url              text not null,                    -- link oficial (PDF ou vídeo)
  modelos          text[] not null default '{}',     -- só letras e números, maiúsculas: GBH224D, HR2470
  codigos_produto  text[] not null default '{}',     -- Bosch: 3611BA02D0 (exato) ou 3611BA00 (prefixo)
  paginas          int,
  tamanho_bytes    bigint,
  uso              text not null default 'publico' check (uso in ('publico', 'interno')),
  coletado_em      timestamptz not null default now(),
  observacao       text not null default ''
);

create table public.biblioteca_documento_paginas (
  documento_id  text not null references public.biblioteca_documentos(id) on delete cascade,
  pagina        int  not null,                       -- nº da página no PDF original
  texto         text not null default '',
  busca         tsvector generated always as (to_tsvector('portuguese', coalesce(texto, ''))) stored,
  primary key (documento_id, pagina)
);

create index biblioteca_documentos_modelos_idx  on public.biblioteca_documentos using gin (modelos);
create index biblioteca_documentos_codigos_idx  on public.biblioteca_documentos using gin (codigos_produto);
create index biblioteca_documento_paginas_busca_idx on public.biblioteca_documento_paginas using gin (busca);

create view public.biblioteca_documentos_por_versao
with (security_invoker = true) as
select v.id as versao_id, d.id as documento_id,
       case when v.codigo_produto = any (d.codigos_produto) then 'codigo_exato'
            when exists (select 1 from unnest(d.codigos_produto) c
                         where char_length(c) < 10 and v.codigo_produto like c || '%') then 'codigo_familia'
            else 'modelo' end as ligacao
from public.biblioteca_versoes v
join public.biblioteca_documentos d
  on d.fabricante = v.fabricante
 and ( v.codigo_produto = any (d.codigos_produto)
    or exists (select 1 from unnest(d.codigos_produto) c
               where char_length(c) < 10 and v.codigo_produto like c || '%')
    or v.apelidos && d.modelos );

alter table public.biblioteca_documentos enable row level security;
alter table public.biblioteca_documento_paginas enable row level security;

revoke all on public.biblioteca_documentos, public.biblioteca_documento_paginas from anon, authenticated, public;
revoke all on public.biblioteca_documentos_por_versao from anon, public;
grant select on public.biblioteca_documentos, public.biblioteca_documento_paginas,
  public.biblioteca_documentos_por_versao to authenticated;
grant all on public.biblioteca_documentos, public.biblioteca_documento_paginas to service_role;
grant select on public.biblioteca_documentos_por_versao to service_role;

create policy "usuario ativo le documentos" on public.biblioteca_documentos for select to authenticated
  using ((select public.eh_usuario_ativo()));
create policy "usuario ativo le paginas de documento" on public.biblioteca_documento_paginas for select to authenticated
  using ((select public.eh_usuario_ativo()));
