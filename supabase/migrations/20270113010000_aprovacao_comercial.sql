-- Aprovação comercial das OS na Central de Fechamento (gestor, 01/01/2027).
--
-- Serviço aprovado: guarda a versão do orçamento que o cliente aprovou, o valor final, o desconto, a condição, o que foi
-- recebido, o que falta receber e a data combinada. Serviço não aprovado: a recusa que já existe passa a ir ao Bling.
-- As duas gravam no Bling pela MESMA fila do orçamento técnico (os_fila), que relê a OS antes e confere depois.
-- Não há baixa, reserva nem compra de peça.
--
-- Precisa antes: 20261230010000_fechamento_recusas.sql, 20270101010000_fechamento_combinados.sql e 20270111010000_orcamento_tecnico.sql.
-- Nasce DESLIGADO (parametros_loja.aprovacao_comercial): até o gestor ligar, a tela segue como hoje. Pode rodar de novo.
--
-- Desfazer (antes, desligue na tela):
--   delete from public.os_fila where tipo in ('aprovacao', 'recusa');
--   drop trigger if exists os_fila_decisao on public.os_fila;
--   drop function if exists public.fechamento_aprovar(jsonb, uuid), public.fechamento_desfazer_aprovacao(bigint, uuid, text), public.fila_decisao();
--   alter table public.os_fila drop column if exists aprovacao_id, drop column if exists recusa_id;
--   alter table public.os_fila drop constraint if exists os_fila_tipo_check;
--   alter table public.os_fila add constraint os_fila_tipo_check check (tipo in ('orcamento', 'obs'));
--   drop table if exists public.fechamento_aprovacoes;
--   delete from public.parametros_loja where chave = 'aprovacao_comercial';
--   e rode de novo 20261230010000_fechamento_recusas.sql, para as funções da recusa voltarem ao que eram.

begin;

create table if not exists public.fechamento_aprovacoes (
  id bigint generated always as identity primary key,
  bling_id bigint not null,
  numero text not null,
  -- O que o cliente aprovou, guardado inteiro. A versão do orçamento técnico entra junto quando a OS tem uma.
  versao_id bigint references public.orcamento_versoes (id),
  base jsonb not null,
  canonico jsonb not null,
  impressao text not null,
  cheio numeric(12, 2) not null check (cheio > 0),
  desconto numeric(12, 2) not null default 0 check (desconto >= 0),
  valor numeric(12, 2) not null check (valor > 0),
  brinde text check (char_length(brinde) <= 80),
  condicao text not null check (char_length(condicao) between 1 and 40),
  -- Dinheiro que já entrou é uma coisa; o que ainda vai entrar é outra.
  ja_pago numeric(12, 2) not null default 0 check (ja_pago >= 0),
  recebido numeric(12, 2) not null default 0 check (recebido >= 0),
  a_receber numeric(12, 2) not null default 0 check (a_receber >= 0),
  receber_em date,
  dia date not null,
  dia_sugerido date,
  aviso_data text check (char_length(aviso_data) <= 300),
  obs text check (char_length(obs) <= 300),
  contato_id bigint references public.painel_contatos (id),
  envio text not null default 'fila' check (envio in ('fila', 'feito', 'divergente', 'cancelado')),
  erro text,
  gravado_em timestamptz,
  feito_por uuid not null references public.usuarios (id),
  feito_em timestamptz not null default now(),
  desfeito_em timestamptz,
  desfeito_por uuid references public.usuarios (id),
  desfeito_motivo text,
  constraint aprovacao_soma check (abs(cheio - desconto - valor) < 0.02 and abs(ja_pago + recebido + a_receber - valor) < 0.02),
  constraint aprovacao_com_data check (a_receber = 0 or receber_em is not null)
);
comment on table public.fechamento_aprovacoes is 'Serviço aprovado pelo cliente, registrado na Central de Fechamento: versão, valores, condição e data. Vai ao Bling pela os_fila.';
-- Uma aprovação valendo por OS: dois cliques, ou duas pessoas ao mesmo tempo, gravam uma só.
create unique index if not exists fechamento_aprovacoes_valendo on public.fechamento_aprovacoes (bling_id) where desfeito_em is null;
create index if not exists fechamento_aprovacoes_receber on public.fechamento_aprovacoes (receber_em) where desfeito_em is null and a_receber > 0;

-- A recusa de hoje é passada ao Bling à mão ('mao'); com a função ligada, vai pela fila.
alter table public.fechamento_recusas add column if not exists envio text not null default 'mao' check (envio in ('mao', 'fila', 'feito', 'divergente', 'cancelado'));
alter table public.fechamento_recusas add column if not exists erro text;
alter table public.fechamento_recusas add column if not exists gravado_em timestamptz;

alter table public.os_fila add column if not exists aprovacao_id bigint references public.fechamento_aprovacoes (id);
alter table public.os_fila add column if not exists recusa_id bigint references public.fechamento_recusas (id);
alter table public.os_fila drop constraint if exists os_fila_tipo_check;
alter table public.os_fila add constraint os_fila_tipo_check check (tipo in ('orcamento', 'obs', 'aprovacao', 'recusa'));
alter table public.os_fila drop constraint if exists os_fila_decisao_check;
alter table public.os_fila add constraint os_fila_decisao_check check ((tipo = 'aprovacao') = (aprovacao_id is not null) and (tipo = 'recusa') = (recusa_id is not null));

-- O que acontece na fila aparece na decisão: "registrado" nunca se confunde com "gravado no Bling".
create or replace function public.fila_decisao() returns trigger language plpgsql set search_path = '' as $$
declare v text := case new.estado when 'pendente' then 'fila' when 'enviando' then 'fila' else new.estado end;
begin
  if new.tipo = 'aprovacao' then
    update public.fechamento_aprovacoes set envio = v, erro = new.erro, gravado_em = case when v = 'feito' then now() end where id = new.aprovacao_id;
  elsif new.tipo = 'recusa' then
    update public.fechamento_recusas set envio = v, erro = new.erro, gravado_em = case when v = 'feito' then now() end where id = new.recusa_id;
  end if;
  return null;
end $$;
drop trigger if exists os_fila_decisao on public.os_fila;
create trigger os_fila_decisao after insert or update of estado, erro on public.os_fila for each row when (new.tipo in ('aprovacao', 'recusa')) execute function public.fila_decisao();

-- Aprova: contato do histórico, aprovação e fila na mesma transação. Ou grava tudo, ou nada.
-- p.substitui = aprovação antiga, já gravada, de uma OS que voltou para a negociação no Bling.
create or replace function public.fechamento_aprovar(p jsonb, p_usuario uuid) returns bigint
language plpgsql set search_path = '' as $$
declare v_bling bigint := (p->>'bling_id')::bigint; v_contato bigint; v_id bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('fechamento_decisao', v_bling));
  if exists (select 1 from public.fechamento_recusas where bling_id = v_bling and desfeito_em is null) then raise exception 'DECISAO_RECUSADA'; end if;
  update public.fechamento_aprovacoes set desfeito_em = now(), desfeito_por = p_usuario, desfeito_motivo = 'A OS voltou para a negociação no Bling.'
   where id = (p->>'substitui')::bigint and bling_id = v_bling and desfeito_em is null and envio = 'feito';
  insert into public.painel_contatos (bling_id, numero, fila, resultado, dia, obs, volta_em, feito_por)
  values (v_bling, p->>'numero', 'ap', 'aceitou', (p->>'dia')::date, p->>'obs_contato', (p->>'volta')::date, p_usuario) returning id into v_contato;
  insert into public.fechamento_aprovacoes (bling_id, numero, versao_id, base, canonico, impressao, cheio, desconto, valor, brinde, condicao, ja_pago, recebido, a_receber, receber_em, dia, dia_sugerido, aviso_data, obs, contato_id, feito_por)
  values (v_bling, p->>'numero', (select id from public.orcamento_versoes where bling_id = v_bling and impressao = p->>'impressao_base' order by versao desc limit 1),
          p->'base', p->'canonico', p->>'impressao', (p->>'cheio')::numeric, (p->>'desconto')::numeric, (p->>'valor')::numeric, p->>'brinde', p->>'condicao',
          (p->>'ja_pago')::numeric, (p->>'recebido')::numeric, (p->>'a_receber')::numeric, (p->>'receber_em')::date, (p->>'dia')::date, (p->>'dia_sugerido')::date, p->>'aviso_data', p->>'obs', v_contato, p_usuario)
  returning id into v_id;
  insert into public.os_fila (bling_id, tipo, aprovacao_id) values (v_bling, 'aprovacao', v_id);
  return v_id;
end $$;

-- Desfaz a aprovação e tira da fila o que ainda não foi. Com a gravação em andamento, espera.
create or replace function public.fechamento_desfazer_aprovacao(p_id bigint, p_usuario uuid, p_motivo text) returns boolean
language plpgsql set search_path = '' as $$
declare a public.fechamento_aprovacoes;
begin
  select * into a from public.fechamento_aprovacoes where id = p_id for update;
  if not found or a.desfeito_em is not null then return false; end if;
  perform 1 from public.os_fila where aprovacao_id = p_id for update;
  if exists (select 1 from public.os_fila where aprovacao_id = p_id and estado = 'enviando') then raise exception 'DECISAO_ENVIANDO'; end if;
  update public.os_fila set estado = 'cancelado', erro = 'Aprovação desfeita', atualizado_em = now() where aprovacao_id = p_id and estado in ('pendente', 'divergente');
  update public.fechamento_aprovacoes set desfeito_em = now(), desfeito_por = p_usuario, desfeito_motivo = left(p_motivo, 300) where id = p_id;
  update public.painel_contatos set desfeito_em = now(), desfeito_por = p_usuario where id = a.contato_id and desfeito_em is null;
  return true;
end $$;

-- A recusa de sempre, agora com a fila quando a função está ligada para a OS (p.fila).
create or replace function public.fechamento_recusar(p jsonb, p_usuario uuid) returns bigint
language plpgsql set search_path = '' as $$
declare v_bling bigint := (p->>'bling_id')::bigint; v_contato bigint; v_id bigint; v_fila boolean := coalesce((p->>'fila_bling')::boolean, false);
begin
  perform pg_advisory_xact_lock(hashtextextended('fechamento_decisao', v_bling));
  update public.fechamento_aprovacoes set desfeito_em = now(), desfeito_por = p_usuario, desfeito_motivo = 'A OS voltou para a negociação no Bling.'
   where id = (p->>'substitui')::bigint and bling_id = v_bling and desfeito_em is null and envio = 'feito';
  if exists (select 1 from public.fechamento_aprovacoes where bling_id = v_bling and desfeito_em is null) then raise exception 'DECISAO_APROVADA'; end if;
  insert into public.painel_contatos (bling_id, numero, fila, resultado, motivo, obs, volta_em, feito_por)
  values (v_bling, p->>'numero', p->>'fila', p->>'resultado', p->>'motivo_contato', p->>'detalhe', (p->>'volta')::date, p_usuario)
  returning id into v_contato;
  insert into public.fechamento_recusas (bling_id, numero, motivo, detalhe, destino, dia, taxa, motoboy, isenta, porque_isentou, pagamento, contato_id, envio, feito_por)
  values (v_bling, p->>'numero', p->>'motivo', p->>'detalhe', p->>'destino', (p->>'dia')::date, (p->>'taxa')::numeric,
          (p->>'motoboy')::numeric, (p->>'isenta')::boolean, p->>'porque_isentou', p->>'pagamento', v_contato, case when v_fila then 'fila' else 'mao' end, p_usuario)
  returning id into v_id;
  if v_fila then insert into public.os_fila (bling_id, tipo, recusa_id) values (v_bling, 'recusa', v_id); end if;
  return v_id;
end $$;

create or replace function public.fechamento_desfazer_recusa(p_id bigint, p_usuario uuid) returns boolean
language plpgsql set search_path = '' as $$
declare v_contato bigint;
begin
  perform 1 from public.os_fila where recusa_id = p_id for update;
  if exists (select 1 from public.os_fila where recusa_id = p_id and estado = 'enviando') then raise exception 'DECISAO_ENVIANDO'; end if;
  update public.os_fila set estado = 'cancelado', erro = 'Recusa desfeita', atualizado_em = now() where recusa_id = p_id and estado in ('pendente', 'divergente');
  update public.fechamento_recusas set desfeito_em = now(), desfeito_por = p_usuario
   where id = p_id and desfeito_em is null returning contato_id into v_contato;
  if not found then return false; end if;
  update public.painel_contatos set desfeito_em = now(), desfeito_por = p_usuario where id = v_contato and desfeito_em is null;
  return true;
end $$;

-- Em negociação: o que o cliente achou, para a IA sugerir e para saber por que se perde.
alter table public.painel_contatos add column if not exists objecoes text[] not null default '{}';

alter table public.fechamento_aprovacoes enable row level security;
revoke all on public.fechamento_aprovacoes from anon, authenticated, public, service_role;
grant select, insert, update on public.fechamento_aprovacoes to service_role;
revoke all on function public.fechamento_aprovar(jsonb, uuid), public.fechamento_desfazer_aprovacao(bigint, uuid, text), public.fila_decisao(), public.fechamento_recusar(jsonb, uuid), public.fechamento_desfazer_recusa(bigint, uuid) from public, anon, authenticated;
grant execute on function public.fechamento_aprovar(jsonb, uuid), public.fechamento_desfazer_aprovacao(bigint, uuid, text), public.fechamento_recusar(jsonb, uuid), public.fechamento_desfazer_recusa(bigint, uuid) to service_role;

insert into public.parametros_loja (chave, valor) values ('aprovacao_comercial', '{"modo": "desligado", "so_os": []}'::jsonb) on conflict (chave) do nothing;

commit;
notify pgrst, 'reload schema';
