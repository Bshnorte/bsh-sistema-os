-- Exemplos de problemas para mostrar ao cliente (gestor, 27/12/2026: "colocar na biblioteca técnica vídeo e fotos de
-- problemas principais das máquinas", "separado das fotos da máquina do cliente").
--
-- Cada linha é uma foto ou um vídeo curto, com o texto que o vendedor manda junto e os modelos em que serve.
-- O que o vendedor põe só aparece para os outros depois que o gestor libera; o que o gestor põe já vale.
-- Tirar um exemplo não apaga a linha nem o arquivo: marca tirado_em.
--
-- Tabela e balde novos, privados, RLS ligado e SEM política: só o servidor lê e grava. O arquivo sobe direto do
-- navegador com um endereço de uso único dado pelo servidor. Pode rodar de novo. Sem este SQL a aba avisa.
--
-- Desfazer: drop table if exists public.exemplos_problemas; o balde se apaga vazio, em Storage.

begin;

create table if not exists public.exemplos_problemas (
  id bigint generated always as identity primary key,
  titulo text not null check (char_length(titulo) between 3 and 80),
  explicacao text not null check (char_length(explicacao) between 3 and 500),
  modelos text not null default '' check (char_length(modelos) <= 200),
  tipo text not null check (tipo in ('foto', 'video')),
  caminho text not null unique,
  posto_por uuid not null references public.usuarios (id),
  posto_em timestamptz not null default now(),
  liberado_em timestamptz,
  liberado_por uuid references public.usuarios (id),
  tirado_em timestamptz,
  tirado_por uuid references public.usuarios (id)
);
comment on table public.exemplos_problemas is 'Fotos e vídeos curtos de problemas comuns, de outras máquinas, para explicar ao cliente.';
comment on column public.exemplos_problemas.modelos is 'Modelos em que o exemplo serve, separados por vírgula. Vazio = qualquer máquina.';

alter table public.exemplos_problemas enable row level security;
revoke all on public.exemplos_problemas from anon, authenticated, public, service_role;
grant select, insert, update on public.exemplos_problemas to service_role;

-- 16 MB: limite de vídeo do WhatsApp. Maior que isso o cliente não receberia.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exemplos-problemas', 'exemplos-problemas', false, 16777216, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

commit;
notify pgrst, 'reload schema';
