-- Central de Fechamento, etapa 2 (gestor, 27/12/2026: "temos que programar tudo"): a venda em andamento fica guardada
-- e volta à fila no dia combinado, em vez de existir só no navegador de quem fez a cotação.
--
-- Uma linha por venda (o código COT-... é o mesmo da cotação rápida, que vai nas observações internas do pedido do
-- Bling) e uma linha por conversa. Nada vai ao Bling por aqui: o pedido continua saindo só da prévia com Confirmar.
-- `versao` impede que duas pessoas apaguem a mudança uma da outra.
--
-- Tabelas novas, RLS ligado e SEM política: só o servidor lê e grava. Pode rodar de novo.
-- Sem este SQL a Central de Fechamento e a Cotação rápida funcionam como antes.
--
-- Desfazer: drop table if exists public.fechamento_vendas_contatos, public.fechamento_vendas;

begin;

create table if not exists public.fechamento_vendas (
  id bigint generated always as identity primary key,
  codigo text not null unique check (codigo ~ '^COT-\d{6}-[A-Z0-9]{4}$'),
  contato_bling_id bigint,
  cliente_nome text check (char_length(cliente_nome) <= 120),
  celular text check (celular ~ '^\d{0,13}$'),
  vendedor bigint,
  itens jsonb not null default '[]'::jsonb check (jsonb_typeof(itens) = 'array' and jsonb_array_length(itens) <= 80),
  total numeric(12, 2) not null default 0,
  situacao text not null default 'aberta' check (situacao in ('aberta', 'fechada', 'perdida')),
  motivo_perda text check (char_length(motivo_perda) <= 40),
  detalhe_perda text check (char_length(detalhe_perda) <= 300),
  pedido_bling_id bigint,
  pedido_numero text,
  versao integer not null default 1,
  criado_por uuid not null references public.usuarios (id),
  criado_em timestamptz not null default now(),
  atualizado_por uuid not null references public.usuarios (id),
  atualizado_em timestamptz not null default now(),
  check ((situacao = 'perdida') = (motivo_perda is not null)),
  check (situacao <> 'fechada' or pedido_bling_id is not null)
);
create index if not exists fechamento_vendas_abertas on public.fechamento_vendas (id desc) where situacao = 'aberta';
create index if not exists fechamento_vendas_contato on public.fechamento_vendas (contato_bling_id);
comment on table public.fechamento_vendas is 'Vendas em negociação (cotação rápida guardada). O pedido só nasce no Bling pela prévia com Confirmar.';

create table if not exists public.fechamento_vendas_contatos (
  id bigint generated always as identity primary key,
  venda_id bigint not null references public.fechamento_vendas (id),
  segura text check (char_length(segura) <= 40),
  obs text check (char_length(obs) <= 300),
  volta_em date not null,
  feito_por uuid not null references public.usuarios (id),
  feito_em timestamptz not null default now()
);
create index if not exists fechamento_vendas_contatos_venda on public.fechamento_vendas_contatos (venda_id, id desc);
comment on column public.fechamento_vendas_contatos.segura is 'O que segura a venda: preço, prazo, vai pensar, concorrente.';

alter table public.fechamento_vendas enable row level security;
alter table public.fechamento_vendas_contatos enable row level security;
revoke all on public.fechamento_vendas, public.fechamento_vendas_contatos from anon, authenticated, public, service_role;
grant select, insert, update on public.fechamento_vendas to service_role;
grant select, insert on public.fechamento_vendas_contatos to service_role;

commit;
notify pgrst, 'reload schema';
