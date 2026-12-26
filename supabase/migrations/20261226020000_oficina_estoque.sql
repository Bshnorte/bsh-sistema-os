-- Saída de peça lançada pelo próprio sistema no estoque do Bling (gestor, 26/12/2026: "ok, pode testar").
-- Pela API, mudar a OS para "Consertar equipamento" não baixa o estoque: o Bling não oferece essa permissão
-- a aplicativos. O sistema lança a saída peça por peça e guarda aqui cada lançamento, para nunca baixar
-- duas vezes e devolver só o que ele mesmo tirou.
--
-- Tabela nova, RLS ligado e SEM política: só o servidor lê e grava. Nada das tabelas atuais muda e NADA é
-- ligado aqui: a chave "bling_estoque" (parametros_loja, oficina) continua desligada. Pode rodar de novo.
--
-- Desfazer: drop table if exists public.oficina_estoque;

begin;

create table if not exists public.oficina_estoque (
  id bigint generated always as identity primary key,
  bling_id bigint not null references public.os_bling (bling_id) on delete restrict,
  produto_id bigint not null,
  deposito_id bigint not null,
  codigo text not null default '',
  nome text not null default '',
  operacao text not null check (operacao in ('S', 'E')),
  quantidade numeric(14, 3) not null check (quantidade > 0),
  -- enviando: pedido em andamento. incerto: o Bling pode ter gravado; uma pessoa confere, o sistema não repete.
  situacao text not null default 'enviando' check (situacao in ('enviando', 'feito', 'recusado', 'incerto')),
  estoque_id bigint,
  motivo text,
  -- Na entrada, a saída que ela devolve. Na saída, quando foi devolvida.
  devolve bigint references public.oficina_estoque (id) on delete restrict,
  devolvida_em timestamptz,
  autor text not null,
  criado_em timestamptz not null default now(),
  terminado_em timestamptz,
  check ((operacao = 'E') = (devolve is not null))
);
comment on table public.oficina_estoque is 'Saídas e devoluções de peça que o sistema lançou no estoque do Bling, uma por peça da OS. Nada é apagado.';
-- Uma saída aberta por peça da OS, e uma devolução por saída, mesmo com dois cliques ao mesmo tempo.
create unique index if not exists oficina_estoque_uma_saida on public.oficina_estoque (bling_id, produto_id)
  where operacao = 'S' and situacao <> 'recusado' and devolvida_em is null;
create unique index if not exists oficina_estoque_uma_devolucao on public.oficina_estoque (devolve)
  where operacao = 'E' and situacao <> 'recusado';

alter table public.oficina_estoque enable row level security;
revoke all on public.oficina_estoque from anon, authenticated, public;
grant select, insert, update on public.oficina_estoque to service_role;

commit;
