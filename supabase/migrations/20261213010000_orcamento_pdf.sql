-- Orçamento em PDF para empresas (pedaço 1: gerar, imprimir e baixar; sem envio).
-- * orcamento_emails: e-mails de cada empresa (contato do Bling), Para ou Cópia,
--   guardados para o próximo orçamento.
-- * orcamento_eventos: histórico (impresso, baixado; enviado virá no pedaço 2).
-- * parametros_loja 'lista_excecao': IDs dos contatos do Bling da lista de exceção
--   (só e-mail, sem WhatsApp). Mesma lista dos robôs do Make (13/12/2026).
-- Só o servidor lê e grava (depois de conferir o login). Nada muda no Bling.
--
-- Desfazer:
--   drop table if exists public.orcamento_eventos;
--   drop table if exists public.orcamento_emails;
--   delete from public.parametros_loja where chave = 'lista_excecao';

create table public.orcamento_emails (
  contato_bling_id bigint not null,
  email            text not null check (email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' and length(email) <= 120),
  papel            text not null default 'para' check (papel in ('para', 'copia')),
  criado_em        timestamptz not null default now(),
  criado_por       uuid references public.usuarios (id),
  primary key (contato_bling_id, email)
);
comment on table public.orcamento_emails is 'E-mails de orçamento de cada empresa (contato do Bling). Só o servidor grava.';
alter table public.orcamento_emails enable row level security;
revoke all on public.orcamento_emails from anon, authenticated, public;
grant select, insert, update, delete on public.orcamento_emails to service_role;

create table public.orcamento_eventos (
  id           bigint generated always as identity primary key,
  os_bling_id  bigint not null,
  acao         text not null check (acao in ('impresso', 'baixado', 'enviado_email', 'enviado_whatsapp')),
  detalhe      jsonb,
  usuario_id   uuid references public.usuarios (id),
  em           timestamptz not null default now()
);
create index orcamento_eventos_os on public.orcamento_eventos (os_bling_id, em desc);
comment on table public.orcamento_eventos is 'Histórico do orçamento em PDF por OS. Só o servidor grava.';
alter table public.orcamento_eventos enable row level security;
revoke all on public.orcamento_eventos from anon, authenticated, public;
grant select, insert on public.orcamento_eventos to service_role;
grant usage on sequence public.orcamento_eventos_id_seq to service_role;

insert into public.parametros_loja (chave, valor, descricao) values (
  'lista_excecao',
  '[14131591522, 14131591500, 14131591493, 14131558921, 14131558909, 17426575224, 17162462845, 14131555078, 16544766752, 18582366831]'::jsonb,
  'Contatos do Bling da lista de exceção: orçamento e cobrança só por e-mail, nada por WhatsApp.'
) on conflict (chave) do nothing;
