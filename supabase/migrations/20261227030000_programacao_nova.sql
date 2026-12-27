-- Programação nova do PCP (gestor, 26/12/2026: "pode programar fazendo tudo", passo 3).
-- Cadeado por OS, falta de parte do dia, lavar antes e pedido de autorização ao gestor. Nenhum dado atual muda e
-- nada vai ao Bling. A ordem arrastada na tela antiga (oficina_plano) deixa de ser usada, mas continua guardada.
-- Pode rodar de novo sem problema.
--
-- Desfazer:
--   drop table if exists public.oficina_travas, public.programacao_pedidos;
--   delete from public.oficina_ausencias where de_min is not null;
--   alter table public.oficina_ausencias drop column if exists de_min, drop column if exists ate_min;
--   alter table public.oficina_os drop column if exists lavar_antes;

begin;

create table if not exists public.oficina_travas (
  -- Trabalho + OS: "m123" = montagem da OS de id 123 (o orçamento, l lavagem, r remontagem).
  chave     text primary key check (chave ~ '^[omlr][0-9]{1,15}$'),
  bling_id  bigint not null,
  pessoa    text not null check (length(pessoa) between 1 and 80),
  inicio    timestamptz not null,
  -- Cadeado do arraste: vale até as 17h deste dia. Vazio = até alguém soltar.
  ate       date,
  em        timestamptz not null default now(),
  por       uuid references public.usuarios (id) on delete set null
);
comment on table public.oficina_travas is 'Cadeado: trabalho fixado num horário e numa pessoa. O sistema encaixa os outros em volta.';

create table if not exists public.programacao_pedidos (
  id           bigint generated always as identity primary key,
  -- O que foi pedido na tela. A conta é refeita na hora em que o gestor decide.
  intencao     jsonb not null,
  titulo       text not null check (length(titulo) between 1 and 300),
  situacao     text not null default 'espera' check (situacao in ('espera', 'sim', 'outro', 'nao', 'cancelado')),
  resposta     text not null default '' check (length(resposta) <= 300),
  por          uuid references public.usuarios (id) on delete set null,
  em           timestamptz not null default now(),
  decidido_por uuid references public.usuarios (id) on delete set null,
  decidido_em  timestamptz,
  -- Quem pediu tocou em "Entendi".
  visto_em     timestamptz
);
comment on table public.programacao_pedidos is 'Mudança que faz um cliente esperar: o PCP pede e o gestor decide.';
create index if not exists programacao_pedidos_abertos on public.programacao_pedidos (em desc) where visto_em is null;

-- Falta de parte do dia, em minutos (780 = 13h). Vazio = o dia todo.
alter table public.oficina_ausencias add column if not exists de_min smallint;
alter table public.oficina_ausencias add column if not exists ate_min smallint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'oficina_ausencias_horas') then
    alter table public.oficina_ausencias add constraint oficina_ausencias_horas
      check ((de_min is null and ate_min is null) or (de_min >= 0 and de_min < ate_min and ate_min <= 1440));
  end if;
end $$;

alter table public.oficina_os add column if not exists lavar_antes boolean not null default false;

alter table public.oficina_travas enable row level security;
alter table public.programacao_pedidos enable row level security;
revoke all on public.oficina_travas, public.programacao_pedidos from anon, authenticated, public;
grant select, insert, update, delete on public.oficina_travas, public.programacao_pedidos to service_role;

commit;
notify pgrst, 'reload schema';
