-- Saber se a peça já foi inventariada e quem contou a folha de papel (gestor, 29/12/2026: "como vou saber se a posicao já
-- foi inventariada?", "se eu entrar na pecas, vou saber se foi inventariada?"). Rodar antes do merge; depende do 20270106010000.
--
-- Só acrescenta uma tabela inventario_ e três funções. Não muda contagem nenhuma, NADA vai ao Bling e NADA das tabelas
-- atuais muda. Pode rodar de novo.
--
-- Desfazer: drop function public.inventario_pecas(text[]); drop function public.inventario_folhas_ler(bigint);
--   drop function public.inventario_folha_contador(uuid, bigint, uuid, text); drop table public.inventario_folhas;

begin;

-- Quem contou no papel. Quem lançou na tela continua no histórico.
create table if not exists public.inventario_folhas (
  lote uuid primary key references public.inventario_historico (operacao),
  sessao_id bigint not null references public.inventario_sessoes (id),
  contador text not null check (btrim(contador) <> '' and length(contador) <= 80),
  gravado_por uuid not null references public.usuarios (id),
  gravado_em timestamptz not null default now()
);
create index if not exists inventario_folhas_sessao on public.inventario_folhas (sessao_id);
alter table public.inventario_folhas enable row level security;
revoke all on public.inventario_folhas from public, anon, authenticated, service_role;
grant select on public.inventario_folhas to service_role;

create or replace function public.inventario_folha_contador(p_usuario uuid, p_sessao bigint, p_lote uuid, p_nome text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_quem text := public.inventario_quem(p_usuario, true); v_nome text := left(btrim(coalesce(p_nome, '')), 80); v_antes text;
begin
  if v_nome = '' then return '{"erro":"DADOS"}'; end if;
  perform 1 from public.inventario_sessoes where id = p_sessao for update;
  if not exists (select 1 from public.inventario_historico where operacao = p_lote and sessao_id = p_sessao and tipo_evento = 'folha_lancada') then return '{"erro":"DADOS"}'; end if;
  select contador into v_antes from public.inventario_folhas where lote = p_lote;
  if v_antes is not distinct from v_nome then return '{"ok":true,"repetida":true}'; end if;
  insert into public.inventario_folhas (lote, sessao_id, contador, gravado_por) values (p_lote, p_sessao, v_nome, p_usuario)
    on conflict (lote) do update set contador = excluded.contador, gravado_por = excluded.gravado_por, gravado_em = now();
  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, dados_anteriores, dados_novos, operador, operador_nome)
    values (gen_random_uuid(), p_sessao, 'folha_contador', 'sessao', jsonb_build_object('contador', v_antes), jsonb_build_object('contador', v_nome, 'lote', p_lote), p_usuario, v_quem);
  return '{"ok":true}';
end $$;

-- As folhas lançadas e as posições que cada uma concluiu. Concluir acontece na mesma transação do lançamento, então a hora
-- é a mesma; posição reaberta e concluída de novo na tela deixa de ser "da folha".
create or replace function public.inventario_folhas_ler(p_sessao bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('lote', h.operacao, 'dia', h.dados_novos ->> 'dia', 'em', h.data_hora, 'por', h.operador_nome, 'contador', f.contador,
      'pos', coalesce((select jsonb_agg(o.id order by o.ordem) from public.inventario_posicoes o where o.sessao_id = p_sessao and o.status = 'concluida' and o.concluido_em = h.data_hora), '[]')) order by h.id desc), '[]')
  from public.inventario_historico h left join public.inventario_folhas f on f.lote = h.operacao
  where h.sessao_id = p_sessao and h.tipo_evento = 'folha_lancada';
$$;

-- Situação de cada código no último inventário OFICIAL aberto ou encerrado (ensaio não vale). Só leitura e só das peças
-- pedidas: não faz a conta da divergência. Só vale contagem de posição concluída.
create or replace function public.inventario_pecas(p_chaves text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select id, status from public.inventario_sessoes where not ensaio and status in ('aberta', 'concluida') order by id desc limit 1),
  p as (select p.id, p.chave, p.posicao_id from public.inventario_produtos p join s on s.id = p.sessao_id where p.chave = any (p_chaves[1:200]) and p.chave <> '' and p.classificacao <> 'servico'),
  c as (
    select p.chave, o.id pos, o.localizacao l, o.ordem, o.status = 'concluida' pronta, sum(c.quantidade_contada) q,
      max(coalesce(f.contada_em, (c.atualizado_em at time zone 'America/Manaus')::date)) dia
    from p join public.inventario_contagens c on c.produto_id = p.id join public.inventario_posicoes o on o.id = c.posicao_id
    left join public.inventario_papel f on f.contagem_id = c.id and f.versao = c.versao
    group by 1, 2, 3, 4, 5
  ), falta as (
    -- A casa da peça, as sacolas dela, o destino de peça devolvida e a posição que começou e não terminou.
    select distinct x.chave, o.localizacao l, o.ordem from (
      select chave, posicao_id pos from p
      union select p.chave, b.posicao_id from p join public.inventario_sacolas_base b on b.produto_id = p.id
      union select p.chave, r.posicao_destino from p join public.inventario_reposicionamentos r on r.produto_id = p.id and r.status = 'pendente'
      union select chave, pos from c where not pronta) x
    join public.inventario_posicoes o on o.id = x.pos where o.status <> 'concluida'
  )
  select coalesce(jsonb_object_agg(k.chave, jsonb_build_object('aberto', s.status = 'aberta',
    'dia', (select max(dia) from c where c.chave = k.chave and pronta),
    'contada', coalesce((select jsonb_agg(jsonb_build_object('l', l, 'q', q) order by ordem) from c where c.chave = k.chave and pronta), '[]'),
    'falta', coalesce((select jsonb_agg(l order by ordem) from falta f where f.chave = k.chave), '[]'))), '{}')
  from (select distinct chave from p) k cross join s;
$$;

do $$
declare f regprocedure;
begin
  foreach f in array array['public.inventario_folha_contador(uuid,bigint,uuid,text)', 'public.inventario_folhas_ler(bigint)', 'public.inventario_pecas(text[])']::regprocedure[] loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
