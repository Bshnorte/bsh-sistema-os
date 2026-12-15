-- Biblioteca técnica: vistas explodidas (piloto Bosch, 4 versões).
-- Autorizado pelo gestor em 15/12/2026 (spec "Orçamento pela vista explodida"
-- v0.1, pedaço 1 reduzido a 4 máquinas: GBH 2-24 D e GWS 850, 127 V e 220 V).
--
-- O que guarda (uma vez por versão, sem consultar a Bosch a cada OS):
--   biblioteca_versoes          máquina/versão (modelo, código da plaqueta, tensão, país, apelidos);
--   biblioteca_imagens          desenho de cada página (arquivo no armazenamento privado
--                               "biblioteca-tecnica", com origem e data da coleta);
--   biblioteca_pecas            peças da versão (posição, código, nome, quantidade,
--                               coordenadas do número no desenho, código substituto);
--   biblioteca_precos_referencia preço SUGERIDO público da Bosch, só referência
--                               (fica em tabela separada: o técnico, quando tiver
--                               acesso, NÃO lê esta tabela);
--   biblioteca_coletas          histórico de cada coleta (base da futura verificação mensal).
--   maquinas.codigo_produto     campo opcional "Código da máquina (plaqueta)".
--
-- Quem lê: todo usuário ativo. Preço de referência: só gestor e vendedor.
-- Quem grava: só o servidor, depois de conferir que é o gestor (tela Biblioteca).
-- Uso só de consulta interna (BSH é autorizada Bosch; decisão do gestor 14/12).
--
-- Desfazer:
--   drop policy if exists "usuario ativo ve desenho da biblioteca" on storage.objects;
--   delete from storage.objects where bucket_id = 'biblioteca-tecnica';
--   delete from storage.buckets where id = 'biblioteca-tecnica';
--   drop table if exists public.biblioteca_coletas;
--   drop table if exists public.biblioteca_precos_referencia;
--   drop table if exists public.biblioteca_pecas;
--   drop table if exists public.biblioteca_imagens;
--   drop table if exists public.biblioteca_versoes;
--   drop function if exists public.ve_preco_referencia();
--   alter table public.maquinas drop column if exists codigo_produto;

-- ---------- máquina / versão ----------
create table public.biblioteca_versoes (
  id               uuid primary key default gen_random_uuid(),
  fabricante       text not null check (fabricante in ('Bosch', 'Makita')),
  modelo           text not null check (char_length(btrim(modelo)) between 1 and 120),
  -- Código da plaqueta só com letras e números (ex.: 3601C775D0) e como a Bosch escreve (3 601 C77 5D0).
  codigo_produto   text not null check (codigo_produto ~ '^[A-Z0-9]{4,20}$'),
  codigo_formatado text not null default '' check (char_length(codigo_formatado) <= 40),
  tensao           text not null default '' check (char_length(tensao) <= 20),
  pais             text not null default '' check (char_length(pais) <= 10),
  descricao        text not null default '' check (char_length(descricao) <= 200),
  -- Como o modelo aparece no cadastro (só letras e números, maiúsculas): GWS850, GWS850BT, GBH224D.
  apelidos         text[] not null default '{}',
  origem_id        text not null default '' check (char_length(origem_id) <= 40),
  origem_url       text not null default '' check (char_length(origem_url) <= 400),
  ativa            boolean not null default true,
  coletado_em      timestamptz not null default now(),
  coletado_por     uuid references public.usuarios (id),
  criado_em        timestamptz not null default now(),
  unique (fabricante, codigo_produto)
);
comment on table public.biblioteca_versoes is 'Biblioteca técnica: uma linha por versão de máquina (código da plaqueta). Dados copiados do site do fabricante para consulta interna.';
create index biblioteca_versoes_apelidos on public.biblioteca_versoes using gin (apelidos);

-- ---------- desenhos ----------
create table public.biblioteca_imagens (
  versao_id    uuid not null references public.biblioteca_versoes (id) on delete cascade,
  pagina       integer not null check (pagina between 1 and 50),
  caminho      text not null check (char_length(caminho) <= 300),
  origem_url   text not null default '' check (char_length(origem_url) <= 400),
  largura      integer not null check (largura between 1 and 20000),
  altura       integer not null check (altura between 1 and 20000),
  bytes        integer not null check (bytes between 1 and 10485760),
  sha256       text not null default '' check (char_length(sha256) <= 64),
  coletado_em  timestamptz not null default now(),
  primary key (versao_id, pagina)
);
comment on table public.biblioteca_imagens is 'Desenho (vista explodida) de cada página da versão. O arquivo fica no armazenamento privado biblioteca-tecnica; coletas novas gravam arquivo novo (o antigo fica guardado).';

-- ---------- peças ----------
create table public.biblioteca_pecas (
  versao_id            uuid not null references public.biblioteca_versoes (id) on delete cascade,
  pagina               integer not null check (pagina between 1 and 50),
  ordem                integer not null check (ordem between 1 and 2000),
  posicao              text not null default '' check (char_length(posicao) <= 20),
  codigo               text not null check (char_length(codigo) between 1 and 40),
  codigo_formatado     text not null default '' check (char_length(codigo_formatado) <= 40),
  nome                 text not null default '' check (char_length(nome) <= 200),
  quantidade           numeric(10, 3),
  x_min                integer, x_max integer, y_min integer, y_max integer,
  substituto_codigo    text check (substituto_codigo is null or char_length(substituto_codigo) <= 40),
  substituto_formatado text check (substituto_formatado is null or char_length(substituto_formatado) <= 40),
  substituto_nome      text check (substituto_nome is null or char_length(substituto_nome) <= 200),
  observacao           text not null default '' check (char_length(observacao) <= 300),
  primary key (versao_id, pagina, ordem)
);
comment on table public.biblioteca_pecas is 'Lista de peças da versão: posição no desenho, código, nome, quantidade que a máquina usa e coordenadas do número no desenho (pixels da imagem). Sem preço.';
create index biblioteca_pecas_codigo on public.biblioteca_pecas (codigo);

-- ---------- preço sugerido do fabricante (só referência) ----------
create table public.biblioteca_precos_referencia (
  versao_id    uuid not null references public.biblioteca_versoes (id) on delete cascade,
  codigo       text not null check (char_length(codigo) between 1 and 40),
  preco        numeric(12, 2) not null check (preco >= 0),
  moeda        text not null default 'BRL' check (char_length(moeda) <= 5),
  coletado_em  timestamptz not null default now(),
  primary key (versao_id, codigo)
);
comment on table public.biblioteca_precos_referencia is 'Preço sugerido público do site do fabricante, na data da coleta. SÓ REFERÊNCIA: não é preço de venda da BSH. Técnico não lê.';

-- ---------- histórico das coletas ----------
create table public.biblioteca_coletas (
  id            bigint generated always as identity primary key,
  versao_id     uuid not null references public.biblioteca_versoes (id) on delete cascade,
  coletado_em   timestamptz not null default now(),
  coletado_por  uuid references public.usuarios (id),
  origem_url    text not null default '' check (char_length(origem_url) <= 400),
  paginas       integer not null default 0,
  pecas         integer not null default 0,
  assinatura    text not null default '' check (char_length(assinatura) <= 64),
  -- O que mudou em relação à coleta anterior (peças novas, que saíram, códigos substituídos).
  mudancas      jsonb not null default '{}'::jsonb
);
comment on table public.biblioteca_coletas is 'Cada coleta de uma versão, com o que mudou desde a anterior. Base da verificação mensal (pedaço futuro).';
create index biblioteca_coletas_versao on public.biblioteca_coletas (versao_id, coletado_em desc);

-- ---------- código da plaqueta na máquina ----------
alter table public.maquinas
  add column codigo_produto text check (codigo_produto is null or char_length(codigo_produto) <= 40);
comment on column public.maquinas.codigo_produto is 'Código da máquina na plaqueta (ex.: 3 601 C77 5D0). Opcional; liga a máquina à versão certa da biblioteca técnica.';
grant insert (codigo_produto) on public.maquinas to authenticated;
grant update (codigo_produto) on public.maquinas to authenticated;

-- ---------- segurança ----------
-- Quem pode ver o preço de referência: gestor e vendedor ativos (o perfil
-- Técnico, quando existir, fica de fora sem mudar nada aqui).
create function public.ve_preco_referencia()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.usuarios u
    where u.id = (select auth.uid()) and u.ativo and u.perfil::text in ('gestor', 'vendedor')
  );
$$;
revoke execute on function public.ve_preco_referencia() from public, anon;
grant execute on function public.ve_preco_referencia() to authenticated;

alter table public.biblioteca_versoes enable row level security;
alter table public.biblioteca_imagens enable row level security;
alter table public.biblioteca_pecas enable row level security;
alter table public.biblioteca_precos_referencia enable row level security;
alter table public.biblioteca_coletas enable row level security;

revoke all on public.biblioteca_versoes, public.biblioteca_imagens, public.biblioteca_pecas,
  public.biblioteca_precos_referencia, public.biblioteca_coletas from anon, authenticated, public;
grant select on public.biblioteca_versoes, public.biblioteca_imagens, public.biblioteca_pecas,
  public.biblioteca_precos_referencia, public.biblioteca_coletas to authenticated;
grant all on public.biblioteca_versoes, public.biblioteca_imagens, public.biblioteca_pecas,
  public.biblioteca_precos_referencia, public.biblioteca_coletas to service_role;

create policy "usuario ativo le versoes" on public.biblioteca_versoes for select to authenticated
  using ((select public.eh_usuario_ativo()));
create policy "usuario ativo le desenhos" on public.biblioteca_imagens for select to authenticated
  using ((select public.eh_usuario_ativo()));
create policy "usuario ativo le pecas" on public.biblioteca_pecas for select to authenticated
  using ((select public.eh_usuario_ativo()));
create policy "gestor e vendedor leem preco de referencia" on public.biblioteca_precos_referencia for select to authenticated
  using ((select public.ve_preco_referencia()));
create policy "gestor le coletas" on public.biblioteca_coletas for select to authenticated
  using ((select public.eh_gestor()));

-- ---------- armazenamento dos desenhos (privado) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('biblioteca-tecnica', 'biblioteca-tecnica', false, 10485760, array['image/gif', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- Só leitura para usuário ativo. Gravar: só o servidor (chave secreta), depois de conferir o gestor.
create policy "usuario ativo ve desenho da biblioteca" on storage.objects for select to authenticated
  using (bucket_id = 'biblioteca-tecnica' and (select public.eh_usuario_ativo()));
