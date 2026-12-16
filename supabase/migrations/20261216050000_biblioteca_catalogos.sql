-- Biblioteca técnica: texto dos catálogos dos fabricantes (fonte para o futuro "Técnico").
-- Autorizado pelo gestor em 16/12/2026: coletar catálogos Makita (Bosch depois).
-- Decisão do gestor (16/12): NÃO há seção "Catálogos" visível; o texto é só FONTE
-- por trás da futura aba Técnico (perguntas, comparações, acessórios, consumíveis).
-- Nada de IA nem tela agora: só guardar o texto, página por página.
--
-- O que guarda:
--   biblioteca_catalogos         um registro por catálogo (fabricante, título, ano,
--                                endereço do livro digital, nº de páginas, data da coleta);
--   biblioteca_catalogo_paginas  texto de cada página + códigos citados (modelos de
--                                máquina e códigos de acessório/peça achados no texto)
--                                + índice de busca em português.
--
-- Quem lê: todo usuário ativo. Quem grava: só o servidor / SQL do gestor.
--
-- Desfazer:
--   drop table if exists public.biblioteca_catalogo_paginas;
--   drop table if exists public.biblioteca_catalogos;
--   drop function if exists public.codigos_no_texto(text);

create table public.biblioteca_catalogos (
  id            text primary key,              -- ex.: 'makita-ekca'
  fabricante    text not null,                 -- 'Makita' | 'Bosch'
  titulo        text not null,                 -- 'Catálogo de Produtos 2026'
  tipo          text,                          -- 'produtos' | 'acessorios' | 'bateria' | ...
  ano           int,
  url           text not null,                 -- livro digital (página N = url || '#p=N')
  paginas       int,
  coletado_em   timestamptz not null default now(),
  observacao    text
);

create table public.biblioteca_catalogo_paginas (
  catalogo_id   text not null references public.biblioteca_catalogos(id) on delete cascade,
  pagina        int  not null,
  texto         text not null default '',
  codigos       text[] not null default '{}',
  busca         tsvector generated always as (to_tsvector('portuguese', coalesce(texto, ''))) stored,
  primary key (catalogo_id, pagina)
);

create index biblioteca_catalogo_paginas_busca_idx   on public.biblioteca_catalogo_paginas using gin (busca);
create index biblioteca_catalogo_paginas_codigos_idx on public.biblioteca_catalogo_paginas using gin (codigos);

-- Códigos citados no texto (em maiúsculas, sem repetição):
--   modelos de máquina: HR2470, DHP490, GA7020, 9557HN, 4100NH3, DF001D, MLT100 ...
--   códigos Makita de acessório/peça: D-12345, B-12345, P-12345, A-12345, E-12345, 191F36-7 ...
create function public.codigos_no_texto(t text)
returns text[]
language sql
immutable
as $$
  select coalesce(array_agg(distinct c order by c), '{}')
  from (
    select upper(m[1]) as c
    from regexp_matches(coalesce(t, ''),
      '(?:^|[^A-Za-z0-9-])([A-Z]{1,4}[0-9]{3,5}[A-Z0-9]{0,5}|[0-9]{4}[A-Z]{1,4}[0-9]?|[A-Z]-[0-9]{5}|[0-9A-Z]{6}-[0-9])(?![A-Za-z0-9])',
      'g') as m
  ) x
  where c !~ '^(19|20)[0-9]{2}$'
$$;

alter table public.biblioteca_catalogos enable row level security;
alter table public.biblioteca_catalogo_paginas enable row level security;

revoke all on public.biblioteca_catalogos, public.biblioteca_catalogo_paginas from anon, authenticated, public;
grant select on public.biblioteca_catalogos, public.biblioteca_catalogo_paginas to authenticated;
grant all on public.biblioteca_catalogos, public.biblioteca_catalogo_paginas to service_role;
revoke execute on function public.codigos_no_texto(text) from public, anon;
grant execute on function public.codigos_no_texto(text) to authenticated, service_role;

create policy "usuario ativo le catalogos" on public.biblioteca_catalogos for select to authenticated
  using ((select public.eh_usuario_ativo()));
create policy "usuario ativo le paginas de catalogo" on public.biblioteca_catalogo_paginas for select to authenticated
  using ((select public.eh_usuario_ativo()));
