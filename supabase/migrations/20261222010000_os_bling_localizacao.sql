-- Hunter: prateleira de cada máquina ("sempre mostrar a localização", gestor em 22/12/2026).
-- O campo "Localização" da OS é um campo customizado do Bling, e a API do Bling não o
-- envia (conferido em 22/12/2026). Esta tabela guarda uma cópia para o Hunter mostrar.
-- Só cria coisa nova: não altera nem apaga nada que já existe. Nada vai ao Bling.
--
-- Desfazer: drop table if exists public.os_bling_localizacao;

create table if not exists public.os_bling_localizacao (
  os_bling_id bigint primary key references public.os_bling (bling_id) on delete cascade,
  local       text not null check (char_length(btrim(local)) between 1 and 20),
  copiado_em  timestamptz not null default now()
);
comment on table public.os_bling_localizacao is 'Cópia do campo customizado "Localização" da OS do Bling (prateleira). O Bling é a fonte.';

alter table public.os_bling_localizacao enable row level security;
revoke all on public.os_bling_localizacao from anon, authenticated, public;
grant select, insert, update, delete on public.os_bling_localizacao to service_role;
