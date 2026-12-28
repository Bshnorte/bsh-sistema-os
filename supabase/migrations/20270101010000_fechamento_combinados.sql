-- Central de Fechamento Comercial, etapa 4, parte 2: desconto OU brinde combinado na OS (gestor, 28/12/2026).
--
-- fechamento_brindes: a lista do gestor, com o custo e o preço de venda de cada brinde.
-- fechamento_combinados: o que o vendedor combinou com o cliente numa OS: desconto ou brinde, nunca os dois. Nada
-- trava pelo valor: fica guardada a margem que sobrou, para o gestor acompanhar. Um combinado novo encerra o anterior.
-- É registro nosso: nada vai ao Bling e nenhuma mensagem sai para o cliente.
--
-- Tabelas novas, RLS ligado e SEM política: só o servidor lê e grava. Nada do que existe muda. Pode rodar de novo.
-- Sem este SQL a tela abre, avisa, e o Pix e o PDF seguem como antes.
--
-- Desfazer:
--   drop function if exists public.fechamento_combinar(jsonb, uuid);
--   drop table if exists public.fechamento_combinados, public.fechamento_brindes;

begin;

create table if not exists public.fechamento_brindes (
  id bigint generated always as identity primary key,
  nome text not null check (char_length(nome) between 3 and 80),
  custo numeric(10, 2) not null check (custo > 0),
  venda numeric(10, 2) not null check (venda > 0),
  posto_por uuid not null references public.usuarios (id),
  posto_em timestamptz not null default now(),
  tirado_em timestamptz,
  tirado_por uuid references public.usuarios (id)
);
comment on table public.fechamento_brindes is 'Brindes que o vendedor pode oferecer no lugar do desconto. Só o gestor põe e tira.';

create table if not exists public.fechamento_combinados (
  id bigint generated always as identity primary key,
  bling_id bigint not null,
  numero text not null,
  tipo text not null check (tipo in ('desconto', 'brinde')),
  cheio numeric(10, 2) not null check (cheio > 0),
  desconto numeric(10, 2) not null default 0 check (desconto >= 0 and desconto < cheio),
  brinde_id bigint references public.fechamento_brindes (id),
  brinde_nome text,
  brinde_custo numeric(10, 2),
  custo_pecas numeric(10, 2),
  margem numeric(6, 1),
  feito_por uuid not null references public.usuarios (id),
  feito_em timestamptz not null default now(),
  desfeito_em timestamptz,
  desfeito_por uuid references public.usuarios (id),
  constraint desconto_ou_brinde check ((tipo = 'desconto' and desconto > 0 and brinde_id is null) or (tipo = 'brinde' and desconto = 0 and brinde_id is not null and brinde_nome is not null))
);
comment on table public.fechamento_combinados is 'Desconto ou brinde combinado com o cliente na Central de Fechamento. Registro interno: não vai ao Bling.';
comment on column public.fechamento_combinados.cheio is 'Valor da OS sem nenhum desconto, no momento do combinado.';
comment on column public.fechamento_combinados.margem is 'Margem que sobra, em %. Vazia quando alguma peça está sem custo.';
create unique index if not exists fechamento_combinados_valendo on public.fechamento_combinados (bling_id) where desfeito_em is null;

alter table public.fechamento_brindes enable row level security;
alter table public.fechamento_combinados enable row level security;
revoke all on public.fechamento_brindes, public.fechamento_combinados from anon, authenticated, public, service_role;
grant select, insert, update on public.fechamento_brindes, public.fechamento_combinados to service_role;

-- Encerra o combinado que valia e grava o novo, ou nenhum dos dois.
create or replace function public.fechamento_combinar(p jsonb, p_usuario uuid) returns bigint
language plpgsql set search_path = '' as $$
declare v_id bigint;
begin
  update public.fechamento_combinados set desfeito_em = now(), desfeito_por = p_usuario
   where bling_id = (p->>'bling_id')::bigint and desfeito_em is null;
  insert into public.fechamento_combinados (bling_id, numero, tipo, cheio, desconto, brinde_id, brinde_nome, brinde_custo, custo_pecas, margem, feito_por)
  values ((p->>'bling_id')::bigint, p->>'numero', p->>'tipo', (p->>'cheio')::numeric, (p->>'desconto')::numeric, (p->>'brinde_id')::bigint, p->>'brinde_nome',
          (p->>'brinde_custo')::numeric, (p->>'custo_pecas')::numeric, (p->>'margem')::numeric, p_usuario)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.fechamento_combinar(jsonb, uuid) from public, anon, authenticated;
grant execute on function public.fechamento_combinar(jsonb, uuid) to service_role;

commit;
notify pgrst, 'reload schema';
