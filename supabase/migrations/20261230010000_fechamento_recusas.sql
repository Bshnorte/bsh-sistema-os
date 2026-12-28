-- Central de Fechamento Comercial, etapa 1: recusa definitiva do orçamento (gestor, 27/12/2026).
--
-- Cada linha diz o que foi combinado com a máquina de quem não aprovou: motivo, destino (cliente busca, motoboy leva
-- ou fica com a BSH), dia, taxa de análise cobrada ou isenta e como se paga. A recusa encerra a negociação, e não a
-- responsabilidade pela máquina: ela segue na Central até sair da loja.
-- É registro nosso: nada vai ao Bling e nenhuma mensagem sai para o cliente.
-- A recusa e o contato no histórico do Painel (painel_contatos) são gravados juntos, ou nenhum dos dois.
--
-- Precisa antes: 20261229010000_painel_contatos.sql. Tabela nova, RLS ligado e SEM política: só o servidor lê e grava.
-- Nada do que existe muda. Pode rodar de novo. Sem este SQL a tela abre e avisa.
--
-- Desfazer:
--   drop function if exists public.fechamento_recusar(jsonb, uuid), public.fechamento_desfazer_recusa(bigint, uuid);
--   drop table if exists public.fechamento_recusas;

begin;

create table if not exists public.fechamento_recusas (
  id bigint generated always as identity primary key,
  bling_id bigint not null,
  numero text not null,
  motivo text not null check (char_length(motivo) between 1 and 40),
  detalhe text check (char_length(detalhe) <= 300),
  destino text not null check (destino in ('busca', 'motoboy', 'fica')),
  dia date,
  taxa numeric(10, 2) not null default 0 check (taxa >= 0),
  motoboy numeric(10, 2) not null default 0 check (motoboy >= 0),
  isenta boolean not null default false,
  porque_isentou text check (char_length(porque_isentou) <= 300),
  pagamento text check (pagamento in ('pix', 'dinheiro', 'depois')),
  contato_id bigint references public.painel_contatos (id),
  feito_por uuid not null references public.usuarios (id),
  feito_em timestamptz not null default now(),
  desfeito_em timestamptz,
  desfeito_por uuid references public.usuarios (id),
  constraint recusa_com_dia check (destino = 'fica' or dia is not null),
  constraint isencao_com_motivo check (not isenta or (taxa = 0 and porque_isentou is not null)),
  constraint cobranca_com_forma check (taxa + motoboy = 0 or pagamento is not null)
);
comment on table public.fechamento_recusas is 'Recusa definitiva do orçamento, registrada na Central de Fechamento. Registro interno: não vai ao Bling.';
comment on column public.fechamento_recusas.dia is 'Dia combinado para a máquina sair (retirada ou entrega). Vazio quando fica com a BSH.';
comment on column public.fechamento_recusas.taxa is 'Taxa de análise a cobrar no dia do registro; 0 quando isenta ou já paga.';
-- Uma recusa valendo por OS: dois cliques, ou duas pessoas ao mesmo tempo, gravam uma só.
create unique index if not exists fechamento_recusas_valendo on public.fechamento_recusas (bling_id) where desfeito_em is null;

alter table public.fechamento_recusas enable row level security;
revoke all on public.fechamento_recusas from anon, authenticated, public, service_role;
grant select, insert, update on public.fechamento_recusas to service_role;

create or replace function public.fechamento_recusar(p jsonb, p_usuario uuid) returns bigint
language plpgsql set search_path = '' as $$
declare v_contato bigint; v_id bigint;
begin
  insert into public.painel_contatos (bling_id, numero, fila, resultado, motivo, obs, volta_em, feito_por)
  values ((p->>'bling_id')::bigint, p->>'numero', p->>'fila', p->>'resultado', p->>'motivo_contato', p->>'detalhe', (p->>'volta')::date, p_usuario)
  returning id into v_contato;
  insert into public.fechamento_recusas (bling_id, numero, motivo, detalhe, destino, dia, taxa, motoboy, isenta, porque_isentou, pagamento, contato_id, feito_por)
  values ((p->>'bling_id')::bigint, p->>'numero', p->>'motivo', p->>'detalhe', p->>'destino', (p->>'dia')::date, (p->>'taxa')::numeric,
          (p->>'motoboy')::numeric, (p->>'isenta')::boolean, p->>'porque_isentou', p->>'pagamento', v_contato, p_usuario)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.fechamento_desfazer_recusa(p_id bigint, p_usuario uuid) returns boolean
language plpgsql set search_path = '' as $$
declare v_contato bigint;
begin
  update public.fechamento_recusas set desfeito_em = now(), desfeito_por = p_usuario
   where id = p_id and desfeito_em is null returning contato_id into v_contato;
  if not found then return false; end if;
  update public.painel_contatos set desfeito_em = now(), desfeito_por = p_usuario where id = v_contato and desfeito_em is null;
  return true;
end $$;

revoke all on function public.fechamento_recusar(jsonb, uuid), public.fechamento_desfazer_recusa(bigint, uuid) from public, anon, authenticated;
grant execute on function public.fechamento_recusar(jsonb, uuid), public.fechamento_desfazer_recusa(bigint, uuid) to service_role;

commit;
notify pgrst, 'reload schema';
