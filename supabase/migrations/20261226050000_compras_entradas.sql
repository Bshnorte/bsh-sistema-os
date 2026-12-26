-- Peça comprada que chega sem nota (gestor, 26/12/2026: "pode programar"). A peça vai para a sacola e para a
-- montagem antes da entrada no Bling. Aqui fica, por peça comprada, se a nota chegou, se a entrada apareceu e
-- se falta lançar a saída.
--
-- Tabela nova, RLS ligado e SEM política: só o servidor lê e grava. Nenhum dado atual muda. Pode rodar de novo.
--
-- Desfazer: drop function if exists public.chavinha_encerrar_sistema(uuid, uuid[]); drop table if exists public.compras_entradas;

begin;

create table if not exists public.compras_entradas (
  item_id bigint primary key references public.compras_itens (id) on delete cascade,
  -- a_caminho: comprada, ainda não chegou. sem_nota: o PCP cobra. falta: nota na loja, falta a entrada no Bling.
  situacao text not null default 'a_caminho' check (situacao in ('a_caminho', 'sem_nota', 'falta', 'feita')),
  -- Saldo do Bling a partir do qual a entrada é contada, e o da última leitura. null = ainda não lido.
  saldo_base numeric(14, 3),
  saldo_visto numeric(14, 3),
  sem_cadastro boolean not null default false,
  -- Última vez que o saldo caiu a quantidade da peça: sinal de que o Bling baixou a OS.
  caiu_em timestamptz,
  chegou_em timestamptz,
  nota_em timestamptz,
  nota_por uuid references public.usuarios (id),
  entrada_em timestamptz,
  -- null = vista pelo saldo.
  entrada_por uuid references public.usuarios (id),
  -- Entrada feita com a máquina já em conserto: a saída também precisa ser lançada.
  saida text check (saida in ('falta', 'feita')),
  saida_em timestamptz,
  cobrada_em timestamptz,
  -- Mensagens abertas da Chavinha sobre esta peça.
  avisos uuid[] not null default '{}',
  criado_em timestamptz not null default now()
);
comment on table public.compras_entradas is 'Nota, entrada e saída no Bling de cada peça comprada. O sistema só lê o saldo; quem lança é a pessoa.';
create index if not exists compras_entradas_abertas on public.compras_entradas (situacao) where situacao <> 'feita' or saida = 'falta';

alter table public.compras_entradas enable row level security;
revoke all on public.compras_entradas from anon, authenticated, public;
grant select, insert, update on public.compras_entradas to service_role;

-- O aviso do sistema se encerra sozinho quando a entrada aparece. Só mensagem do próprio sistema.
create or replace function public.chavinha_encerrar_sistema(p_robo uuid, p_ids uuid[])
returns integer
language sql
security definer
set search_path = ''
as $$
  with m as (
    update public.chavinha_mensagens
      set resolvido_em = now(), resolvido_por = p_robo,
          recebido_em = coalesce(recebido_em, now()), recebido_por = coalesce(recebido_por, p_robo)
      where id = any (p_ids) and autor_id = p_robo and fio_id is null and resolvido_em is null
      returning 1
  )
  select count(*)::integer from m;
$$;
revoke execute on function public.chavinha_encerrar_sistema(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.chavinha_encerrar_sistema(uuid, uuid[]) to service_role;

commit;
