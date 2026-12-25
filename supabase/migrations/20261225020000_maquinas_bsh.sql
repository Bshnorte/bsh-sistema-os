-- Máquina que passa para a BSH (gestor, 25/12/2026): ao trocar o dono pela PP Olympio, guardar a
-- justificativa e a foto da conversa que confirma a mudança.
--
-- Tabela nova, RLS ligado e SEM política: só o servidor lê e grava, depois de conferir quem está logado.
-- Armazenamento novo e privado para as fotos. Nada das tabelas atuais muda. Pode rodar de novo sem problema.
--
-- Desfazer:
--   drop table if exists public.maquinas_bsh;
--   (e apagar o armazenamento "maquinas-bsh" pela tela Storage do Supabase)

begin;

create table if not exists public.maquinas_bsh (
  id bigint generated always as identity primary key,
  bling_id bigint not null references public.os_bling (bling_id) on delete restrict,
  dono_anterior text not null,
  justificativa text not null check (length(btrim(justificativa)) >= 10),
  provas text[] not null check (cardinality(provas) between 1 and 5),
  por uuid not null references public.usuarios (id),
  em timestamptz not null default now(),
  desfeita_por uuid references public.usuarios (id),
  desfeita_em timestamptz
);
comment on table public.maquinas_bsh is 'Máquina que passou para a PP Olympio: justificativa e prova da conversa. Nada é apagado; desfazer só marca.';
create unique index if not exists maquinas_bsh_uma_por_os on public.maquinas_bsh (bling_id) where desfeita_em is null;

alter table public.maquinas_bsh enable row level security;
revoke all on public.maquinas_bsh from anon, authenticated, public;
grant select, insert, update on public.maquinas_bsh to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('maquinas-bsh', 'maquinas-bsh', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

commit;
