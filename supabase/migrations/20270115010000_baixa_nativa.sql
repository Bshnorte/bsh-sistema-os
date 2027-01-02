-- Entregar à oficina com a baixa NATIVA da OS no Bling (gestor, 01/01/2027). A API do Bling não lança o
-- estoque da OS: quem clica em "Lançar estoque" e "Estornar estoque" é um robô num computador da loja.
-- Aqui fica a fila dele: um pedido por vez, cada passo anotado, e o envio sem resposta nunca é repetido sozinho.
--
-- Tabelas novas, RLS ligado e SEM política: só o servidor lê e grava. Nada das tabelas atuais muda e NADA é
-- ligado aqui: a chave "bling_baixa_nativa" (parametros_loja, oficina) continua desligada. Pode rodar de novo.
--
-- Desfazer: drop function if exists public.baixa_pedir, public.baixa_zelar, public.baixa_pegar, public.baixa_aviso;
--           drop table if exists public.oficina_baixas, public.robo_estoque;

begin;

create table if not exists public.oficina_baixas (
  id bigint generated always as identity primary key,
  bling_id bigint not null references public.os_bling (bling_id) on delete restrict,
  numero text not null,
  tipo text not null check (tipo in ('baixa', 'estorno')),
  -- No estorno, a baixa que ele desfaz. Na baixa, quando ela foi desfeita.
  estorna bigint references public.oficina_baixas (id) on delete restrict,
  estornada_em timestamptz,
  -- [{produto, codigo, nome, qtd, antes, depois}]: saldos do depósito lidos antes do clique e depois dele.
  itens jsonb not null check (jsonb_typeof(itens) = 'array' and jsonb_array_length(itens) > 0),
  deposito_id bigint not null,
  deposito text not null default '',
  -- autorizar: o estorno espera o gestor. pendente: na fila. pegou: o robô abriu o Bling, ainda sem clicar.
  -- clicando: daqui em diante o Bling pode ter gravado. conferir: o robô terminou, falta ler os saldos.
  -- ver: o robô só olha o marcador. incerta e divergente: uma pessoa decide; o sistema não repete.
  estado text not null default 'pendente' check (estado in
    ('autorizar', 'pendente', 'pegou', 'clicando', 'conferir', 'ver', 'confirmada', 'recusada', 'incerta', 'divergente', 'cancelada')),
  motivo text,
  -- Para onde a OS vai depois do estorno; vazio = não muda a situação.
  destino text,
  evidencia jsonb not null default '{}',
  pedido_por uuid references public.usuarios (id),
  autor text not null,
  autorizado_por text,
  pedido_em timestamptz not null default now(),
  fila_em timestamptz not null default now(),
  pegou_em timestamptz,
  clicou_em timestamptz,
  terminado_em timestamptz,
  -- O que vem depois da confirmação (situação no Bling, sacola, avisos) já foi feito.
  concluida_em timestamptz,
  check ((tipo = 'estorno') = (estorna is not null))
);
comment on table public.oficina_baixas is 'Baixas e estornos nativos da OS no Bling, pedidos pelo PCP e executados pelo robô. Nada é apagado.';
-- Um pedido em aberto por OS, e uma baixa valendo por OS, mesmo com dois cliques ao mesmo tempo.
create unique index if not exists oficina_baixas_uma_aberta on public.oficina_baixas (bling_id)
  where estado not in ('confirmada', 'recusada', 'cancelada');
create unique index if not exists oficina_baixas_uma_valendo on public.oficina_baixas (bling_id)
  where tipo = 'baixa' and estado = 'confirmada' and estornada_em is null;
create index if not exists oficina_baixas_fila on public.oficina_baixas (fila_em) where estado in ('pendente', 'pegou', 'clicando', 'conferir', 'ver');

-- O robô da loja: só o resumo (sha256) da chave dele, e quando deu sinal pela última vez.
create table if not exists public.robo_estoque (
  id smallint primary key default 1 check (id = 1),
  chave_hash text check (chave_hash ~ '^[0-9a-f]{64}$'),
  visto_em timestamptz,
  estado text not null default 'nunca' check (estado in ('nunca', 'pronto', 'sem_login', 'erro')),
  detalhe text,
  versao text
);
comment on table public.robo_estoque is 'Computador da loja que executa a baixa nativa. Guarda só o resumo da chave, nunca a chave.';
insert into public.robo_estoque (id) values (1) on conflict do nothing;

alter table public.oficina_baixas enable row level security;
alter table public.robo_estoque enable row level security;
revoke all on public.oficina_baixas, public.robo_estoque from anon, authenticated, public;
grant select, insert, update on public.oficina_baixas to service_role;
grant select, update on public.robo_estoque to service_role;

-- Pede a baixa ou o estorno. Com a OS travada, recusa o que duplicaria. Devolve o id ou um erro com código.
create or replace function public.baixa_pedir(p_bling bigint, p_tipo text, p_itens jsonb, p_deposito bigint, p_deposito_nome text, p_por uuid, p_autor text, p_destino text default null, p_autorizado text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_num text; v_baixa bigint; v_id bigint;
begin
  select numero into v_num from public.os_bling where bling_id = p_bling for update;
  if v_num is null then raise exception 'BAIXA_SEM_OS'; end if;
  if exists (select 1 from public.oficina_baixas where bling_id = p_bling and estado not in ('confirmada', 'recusada', 'cancelada')) then raise exception 'BAIXA_ABERTA'; end if;
  select id into v_baixa from public.oficina_baixas where bling_id = p_bling and tipo = 'baixa' and estado = 'confirmada' and estornada_em is null;
  if p_tipo = 'baixa' and v_baixa is not null then raise exception 'BAIXA_JA_FEITA'; end if;
  if p_tipo = 'estorno' and v_baixa is null then raise exception 'BAIXA_NAO_HA'; end if;
  -- As peças do estorno são sempre as da baixa: o Bling devolve o lançamento inteiro.
  if p_tipo = 'estorno' then
    select jsonb_agg(i - 'antes' - 'depois'), b.deposito_id, b.deposito into p_itens, p_deposito, p_deposito_nome
      from public.oficina_baixas b, jsonb_array_elements(b.itens) i where b.id = v_baixa group by b.deposito_id, b.deposito;
  end if;
  insert into public.oficina_baixas (bling_id, numero, tipo, estorna, itens, deposito_id, deposito, estado, destino, pedido_por, autor, autorizado_por)
  values (p_bling, v_num, p_tipo, case when p_tipo = 'estorno' then v_baixa end, p_itens, p_deposito, coalesce(p_deposito_nome, ''),
    case when p_tipo = 'estorno' and p_autorizado is null then 'autorizar' else 'pendente' end, p_destino, p_por, p_autor, p_autorizado)
  returning id into v_id;
  return v_id;
end $$;

-- Arruma o que ficou pelo caminho. Devolve só o que mudou e alguém precisa saber.
create or replace function public.baixa_zelar()
returns setof public.oficina_baixas language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('oficina_baixas'));
  -- Abriu e sumiu antes de clicar: volta para a fila.
  update public.oficina_baixas set estado = 'pendente', pegou_em = null where estado = 'pegou' and pegou_em < now() - interval '4 minutes';
  return query
    -- Sumiu depois de dizer que ia clicar, ou ninguém conseguiu ler os saldos: não se sabe, e não se repete.
    update public.oficina_baixas set estado = 'incerta', terminado_em = now(),
      motivo = case estado when 'clicando' then 'O robô parou no meio do caminho.' else 'Não consegui ler os saldos no Bling.' end
    where (estado = 'clicando' and clicou_em < now() - interval '4 minutes') or (estado = 'conferir' and clicou_em < now() - interval '15 minutes')
    returning *;
  return query
    -- Pedido velho não acontece do nada depois que a pessoa já foi embora.
    update public.oficina_baixas set estado = case when terminado_em is null then 'cancelada' else 'incerta' end, terminado_em = now(),
      motivo = case when terminado_em is null then 'O robô do estoque não pegou o pedido em 15 minutos.' else motivo end
    where estado in ('pendente', 'ver') and fila_em < now() - interval '15 minutes'
    returning *;
end $$;

-- Entrega ao robô o pedido mais antigo. Só um por vez na loja inteira: duas OS podem ter a mesma peça, e a
-- conferência dos saldos de uma não pode ver a baixa da outra.
create or replace function public.baixa_pegar()
returns setof public.oficina_baixas language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('oficina_baixas'));
  if exists (select 1 from public.oficina_baixas where estado in ('pegou', 'clicando', 'conferir')) then return; end if;
  return query
    update public.oficina_baixas b set estado = case b.estado when 'pendente' then 'pegou' else b.estado end, pegou_em = now()
    where b.id = (select id from public.oficina_baixas where estado in ('pendente', 'ver') order by fila_em, id limit 1)
    returning b.*;
end $$;

-- Aviso de estoque do Bling (webhook): guarda nas baixas recentes que têm a peça, como prova a mais.
create or replace function public.baixa_aviso(p_produto bigint, p_saldo numeric, p_em timestamptz)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.oficina_baixas set evidencia = jsonb_set(evidencia, '{avisos}', coalesce(evidencia -> 'avisos', '[]') || jsonb_build_object('produto', p_produto, 'saldo', p_saldo, 'em', p_em))
  where clicou_em is not null and clicou_em > now() - interval '30 minutes' and p_em >= clicou_em - interval '1 minute'
    and itens @> jsonb_build_array(jsonb_build_object('produto', p_produto)) and jsonb_array_length(coalesce(evidencia -> 'avisos', '[]')) < 100;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.baixa_pedir(bigint, text, jsonb, bigint, text, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.baixa_zelar() from public, anon, authenticated;
revoke all on function public.baixa_pegar() from public, anon, authenticated;
revoke all on function public.baixa_aviso(bigint, numeric, timestamptz) from public, anon, authenticated;
grant execute on function public.baixa_pedir(bigint, text, jsonb, bigint, text, uuid, text, text, text) to service_role;
grant execute on function public.baixa_zelar() to service_role;
grant execute on function public.baixa_pegar() to service_role;
grant execute on function public.baixa_aviso(bigint, numeric, timestamptz) to service_role;

commit;
