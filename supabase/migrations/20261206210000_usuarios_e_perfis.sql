-- =====================================================================
-- Pedaço 1 da fundação: usuários e perfis (Gestor e Vendedor)
-- Sistema de OS da BSH Norte — migração 0001
--
-- O que faz:
--   1. Cria a tabela public.usuarios, ligada ao login do Supabase (auth.users).
--   2. Liga o RLS (regra de acesso linha a linha) na tabela.
--   3. Sem login, nada é lido. Cada pessoa vê o próprio cadastro;
--      o gestor ativo vê todos. Ninguém altera pela chave pública:
--      criar, desativar e mudar perfil só pelo servidor, depois de
--      conferir que quem pediu é gestor.
--   4. Toda conta criada no login ganha um cadastro aqui. A primeira
--      conta da base vira Gestor; as demais nascem Vendedor, a menos
--      que o servidor marque perfil "gestor" ao criar.
--
-- Como desfazer (somente em DEV, apaga os cadastros):
--   drop trigger if exists ao_criar_login on auth.users;
--   drop table if exists public.usuarios cascade;
--   drop function if exists public.criar_usuario_do_login();
--   drop function if exists public.eh_gestor();
--   drop function if exists public.marcar_atualizado_em();
--   drop type if exists public.perfil_usuario;
-- =====================================================================

create type public.perfil_usuario as enum ('gestor', 'vendedor');

create table public.usuarios (
  id             uuid primary key references auth.users (id) on delete cascade,
  nome           text not null check (char_length(btrim(nome)) between 2 and 120),
  email          text not null unique,
  perfil         public.perfil_usuario not null default 'vendedor',
  ativo          boolean not null default true,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  criado_por     uuid references public.usuarios (id) on delete set null,
  atualizado_por uuid references public.usuarios (id) on delete set null
);

comment on table public.usuarios is
  'Pessoas que entram no Sistema de OS. Perfil Gestor ou Vendedor. Só o gestor cria e desativa (pelo servidor).';

-- RLS ligado desde a primeira migração (AGENTS.md, Plano da Fundação v0.1).
alter table public.usuarios enable row level security;

-- Visitante sem login não tem nenhum acesso.
revoke all on table public.usuarios from anon;
-- Usuário logado só pode LER (e o RLS ainda filtra quais linhas).
revoke all on table public.usuarios from authenticated;
grant select on table public.usuarios to authenticated;

-- ---------------------------------------------------------------------
-- eh_gestor(): diz se quem está logado é gestor ativo.
-- security definer para poder ler a tabela sem cair no próprio RLS.
-- ---------------------------------------------------------------------
create function public.eh_gestor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.usuarios u
    where u.id = (select auth.uid())
      and u.perfil = 'gestor'
      and u.ativo
  );
$$;

revoke execute on function public.eh_gestor() from public, anon;
grant execute on function public.eh_gestor() to authenticated;

create policy "cada pessoa ve o proprio cadastro"
  on public.usuarios
  for select
  to authenticated
  using (id = (select auth.uid()));

create policy "gestor ativo ve todos os cadastros"
  on public.usuarios
  for select
  to authenticated
  using ((select public.eh_gestor()));

-- ---------------------------------------------------------------------
-- atualizado_em sempre correto
-- ---------------------------------------------------------------------
create function public.marcar_atualizado_em()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

create trigger usuarios_atualizado_em
  before update on public.usuarios
  for each row execute function public.marcar_atualizado_em();

-- ---------------------------------------------------------------------
-- Toda conta nova do login ganha cadastro em public.usuarios.
-- O perfil vem de app_metadata (só o servidor consegue gravar ali),
-- nunca de user_metadata (que a própria pessoa poderia alterar).
-- ---------------------------------------------------------------------
create function public.criar_usuario_do_login()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_perfil public.perfil_usuario;
  v_nome   text;
begin
  if new.email is null then
    raise exception 'Conta sem e-mail não é aceita no Sistema de OS';
  end if;

  if not exists (select 1 from public.usuarios where perfil = 'gestor') then
    v_perfil := 'gestor';              -- primeira conta da base
  elsif coalesce(new.raw_app_meta_data ->> 'perfil', '') = 'gestor' then
    v_perfil := 'gestor';
  else
    v_perfil := 'vendedor';
  end if;

  v_nome := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'nome'), ''),
    split_part(new.email, '@', 1)
  );
  if char_length(v_nome) < 2 then
    v_nome := new.email;
  end if;

  insert into public.usuarios (id, nome, email, perfil)
  values (new.id, left(v_nome, 120), lower(new.email), v_perfil);

  return new;
end;
$$;

revoke execute on function public.criar_usuario_do_login() from public, anon, authenticated;

create trigger ao_criar_login
  after insert on auth.users
  for each row execute function public.criar_usuario_do_login();

-- ---------------------------------------------------------------------
-- Contas que já existiam antes desta migração ganham cadastro.
-- A mais antiga vira Gestor se ainda não houver gestor.
-- ---------------------------------------------------------------------
insert into public.usuarios (id, nome, email, perfil)
select
  u.id,
  left(coalesce(nullif(btrim(u.raw_user_meta_data ->> 'nome'), ''), u.email), 120),
  lower(u.email),
  case when row_number() over (order by u.created_at) = 1
       then 'gestor'::public.perfil_usuario
       else 'vendedor'::public.perfil_usuario end
from auth.users u
where u.email is not null
  and not exists (select 1 from public.usuarios x where x.id = u.id);
