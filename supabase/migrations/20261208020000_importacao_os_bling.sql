-- Importação das OS do Bling para a base nova (pedido do gestor, 08/12/2026).
-- SOMENTE LEITURA no Bling: o sistema só lê e copia para os_bling.
-- 1º passo autorizado: teste com 10 OS para medir tempo, chamadas e espaço.
--
-- * os_bling ganha: origem ('leitura' = lida na tela do cliente; 'importacao' =
--   trazida pela importação), importado_em, cliente_id (ID interno do cliente,
--   quando já existe na base nova), observações, data prevista e a resposta
--   completa do Bling (bruto), para não perder nenhum campo.
--   OS criadas pelo sistema ficam em ordens_servico: não se misturam.
-- * importacoes_bling: registro de cada rodada (números da medição).
-- * tamanho_os_bling(): tamanho em bytes das linhas no banco (só o servidor).
--
-- Rodar de novo não duplica: a chave de os_bling é o ID da OS no Bling.
--
-- Desfazer:
--   drop function if exists public.tamanho_os_bling(bigint[]);
--   drop table if exists public.importacoes_bling;
--   delete from public.os_bling where origem = 'importacao';
--   alter table public.os_bling drop column if exists origem, drop column if exists importado_em,
--     drop column if exists cliente_id, drop column if exists observacoes,
--     drop column if exists observacoes_internas, drop column if exists data_prevista, drop column if exists bruto;

alter table public.os_bling
  add column origem text not null default 'leitura' check (origem in ('leitura', 'importacao')),
  add column importado_em timestamptz,
  add column cliente_id uuid references public.clientes (id),
  add column observacoes text,
  add column observacoes_internas text,
  add column data_prevista date,
  add column bruto jsonb;
create index os_bling_cliente on public.os_bling (cliente_id, data desc);
create index os_bling_numero on public.os_bling (numero);

create table public.importacoes_bling (
  id             uuid primary key default gen_random_uuid(),
  iniciado_em    timestamptz not null default now(),
  terminado_em   timestamptz,
  pedidas        int not null,
  importadas     int not null default 0,
  ligadas_cliente int not null default 0,
  chamadas       int not null default 0,
  limites_429    int not null default 0,
  ms_total       int,
  ms_por_os      int[] not null default '{}',
  total_os_bling int,
  chamadas_contagem int,
  bytes_medio    int,
  bytes_tabela   bigint,
  erro           text,
  criado_por     uuid references public.usuarios (id)
);
comment on table public.importacoes_bling is 'Cada rodada de importação de OS do Bling, com a medição. Só o servidor grava e lê.';
alter table public.importacoes_bling enable row level security;
revoke all on public.importacoes_bling from anon, authenticated, public;
-- No Supabase hospedado a tabela nova não dá acesso ao servidor sozinha.
grant select, insert, update on public.importacoes_bling to service_role;

create or replace function public.tamanho_os_bling(p_ids bigint[])
returns json
language sql
security definer
set search_path = ''
as $$
  select json_build_object(
    'bytes_medio', (select coalesce(round(avg(pg_column_size(o.*))), 0) from public.os_bling o where o.bling_id = any (p_ids)),
    'bytes_tabela', pg_total_relation_size('public.os_bling'),
    'linhas', (select count(*) from public.os_bling)
  );
$$;
revoke execute on function public.tamanho_os_bling(bigint[]) from public, anon, authenticated;
grant execute on function public.tamanho_os_bling(bigint[]) to service_role;
