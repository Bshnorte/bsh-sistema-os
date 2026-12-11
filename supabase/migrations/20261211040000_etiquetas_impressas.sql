-- Reimprimir etiqueta da OS na Argox (pedido do gestor aprovado em 11/12/2026).
--
-- etiquetas_impressas: cada reimpressão pedida pelo sistema (quem, quando, OS, trabalho no
-- PrintNode e o resultado). Todos os usuários ativos leem; só o servidor grava (a ação
-- confere o login antes). Nada muda no Bling nem no Make (sem boas-vindas).
--
-- Desfazer:
--   drop table if exists public.etiquetas_impressas;

create table public.etiquetas_impressas (
  id             uuid primary key default gen_random_uuid(),
  bling_id       bigint not null,
  numero         text not null,
  usuario_id     uuid not null references public.usuarios (id),
  usuario_nome   text not null,
  criado_em      timestamptz not null default now(),
  trabalho_id    bigint,
  estado         text not null default 'enviando'
                 check (estado in ('enviando', 'na_fila', 'impressa', 'falhou', 'sem_conexao')),
  detalhe        text check (char_length(detalhe) <= 500),
  atualizado_em  timestamptz not null default now()
);
comment on table public.etiquetas_impressas is 'Reimpressões da etiqueta da OS na Argox (PrintNode), com quem pediu e o resultado.';
create index etiquetas_impressas_bling_idx on public.etiquetas_impressas (bling_id, criado_em desc);

alter table public.etiquetas_impressas enable row level security;
revoke all on public.etiquetas_impressas from anon, authenticated, public, service_role;
grant select on public.etiquetas_impressas to authenticated;
grant select, insert, update on public.etiquetas_impressas to service_role;
create policy "usuarios ativos leem as reimpressoes" on public.etiquetas_impressas for select to authenticated
  using ((select public.eh_usuario_ativo()));
