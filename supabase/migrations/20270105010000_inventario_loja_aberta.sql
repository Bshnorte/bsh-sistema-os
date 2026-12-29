-- Inventário com a loja aberta (gestor, 29/12/2026: "nao posso parar a loja"). Rodar antes do merge; depende do 20270104010000.
--
-- Cada contagem guarda o saldo do Bling e as sacolas DA HORA em que foi feita, e a divergência compara com eles, não com
-- a base lida antes de começar. Venda, entrada e peça que vai para sacola depois da contagem não viram divergência.
-- Só acrescenta uma tabela inventario_ e troca duas funções do inventário (contas e relatorio). NADA vai ao Bling e
-- NADA das tabelas atuais muda. Pode rodar de novo.
--
-- Desfazer: drop trigger inventario_leituras_vencem on public.inventario_historico; drop function public.inventario_contas(bigint);
--   drop table public.inventario_leituras; e rodar de novo o 20270104010000 (recria contas e relatorio; não perde contagem).

begin;

create table if not exists public.inventario_leituras (
  posicao_id bigint not null,
  produto_id bigint not null,
  sessao_id bigint not null references public.inventario_sessoes (id),
  -- Saldo FÍSICO do Bling na hora. Nulo = sacola (não precisa) ou o Bling não informou.
  saldo numeric(14, 3),
  -- Peças separadas em sacola ou na oficina que ainda estão no saldo, no total do produto.
  separado numeric(14, 3) not null default 0,
  -- Só quando a posição é sacola: o que devia estar nela, e o que está nela sem estar no saldo (Hunter, sem entrada).
  esperado_aqui numeric(14, 3) not null default 0,
  fora_aqui numeric(14, 3) not null default 0,
  lido_em timestamptz not null default now(),
  primary key (posicao_id, produto_id),
  foreign key (posicao_id, sessao_id) references public.inventario_posicoes (id, sessao_id),
  foreign key (produto_id, sessao_id) references public.inventario_produtos (id, sessao_id)
);
create index if not exists inventario_leituras_produto on public.inventario_leituras (produto_id);
create index if not exists inventario_leituras_sessao on public.inventario_leituras (sessao_id);
alter table public.inventario_leituras enable row level security;
revoke all on public.inventario_leituras from anon, authenticated, service_role;
grant select on public.inventario_leituras to service_role;

-- Contou de novo = lê de novo. Devolver peça ao lugar certo não é contar de novo: vale a leitura da contagem.
create or replace function public.inventario_leitura_vence() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.tipo_evento in ('contagem', 'correcao') then
    delete from public.inventario_leituras where posicao_id = new.posicao_id and produto_id = new.produto_id;
  elsif new.tipo_evento = 'posicao_reaberta' then
    delete from public.inventario_leituras l where l.posicao_id = new.posicao_id
      and not exists (select 1 from public.inventario_contagens c where c.posicao_id = l.posicao_id and c.produto_id = l.produto_id);
  end if;
  return new;
end $$;
drop trigger if exists inventario_leituras_vencem on public.inventario_historico;
create trigger inventario_leituras_vencem after insert on public.inventario_historico for each row execute function public.inventario_leitura_vence();

-- Contagens que ainda não têm o saldo da hora, as mais recentes primeiro (é nelas que a pressa importa).
create or replace function public.inventario_leituras_faltam(p_sessao bigint, p_limite int) returns jsonb
language sql stable security definer set search_path = '' as $$
  with f as (
    select c.* from public.inventario_contagens c join public.inventario_sessoes s on s.id = c.sessao_id and s.status = 'aberta'
    where c.sessao_id = p_sessao and not exists (select 1 from public.inventario_leituras l where l.posicao_id = c.posicao_id and l.produto_id = c.produto_id)
  )
  select jsonb_build_object('faltam', (select count(*) from f), 'itens', coalesce((
    select jsonb_agg(jsonb_build_object('pos', x.posicao_id, 'produto', x.produto_id, 'versao', x.versao, 'id', p.produto_id_bling, 'chave', p.chave, 'lugar', o.localizacao, 'tipo', o.tipo))
    from (select * from f order by atualizado_em desc, id limit p_limite) x
    join public.inventario_produtos p on p.id = x.produto_id join public.inventario_posicoes o on o.id = x.posicao_id), '[]'));
$$;

create or replace function public.inventario_leituras_gravar(p_usuario uuid, p_sessao bigint, p_itens jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform public.inventario_quem(p_usuario);
  -- Se a contagem mudou enquanto o Bling respondia, esta leitura não vale: fica faltando e é lida de novo.
  insert into public.inventario_leituras (posicao_id, produto_id, sessao_id, saldo, separado, esperado_aqui, fora_aqui)
    select c.posicao_id, c.produto_id, c.sessao_id, x.saldo, coalesce(x.separado, 0), coalesce(x.esperado, 0), coalesce(x.fora, 0)
    from jsonb_to_recordset(p_itens) as x(pos bigint, produto bigint, versao int, saldo numeric, separado numeric, esperado numeric, fora numeric)
    join public.inventario_contagens c on c.posicao_id = x.pos and c.produto_id = x.produto and c.versao = x.versao and c.sessao_id = p_sessao
    join public.inventario_sessoes s on s.id = c.sessao_id and s.status = 'aberta'
    on conflict (posicao_id, produto_id) do nothing;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'lidos', n);
end $$;

-- Conta por produto, cada parte na sua hora:
--   prateleiras: contado - (saldo do Bling na hora - separado em sacola na hora)
--   cada sacola: contado (sem o que não está no saldo) - esperado nela na hora
-- Com a loja parada dá o mesmo que posições + sacolas - saldo do Bling (a sacola é extensão do estoque).
drop function if exists public.inventario_contas(bigint);
create function public.inventario_contas(p_sessao bigint)
returns table (produto_id bigint, posicoes numeric, sacolas numeric, esperado numeric, fora_do_saldo numeric, onde text, completo boolean, divergencia numeric,
  lido boolean, saldo_na_hora numeric, separado numeric, lido_em timestamptz, atraso int)
language sql stable security definer set search_path = '' as $$
  with k as materialized (
    select c.produto_id, c.posicao_id, c.quantidade_contada q, c.automatico, c.atualizado_em, o.tipo, o.ordem, o.localizacao, l.posicao_id is not null lido, l.saldo, l.separado, l.esperado_aqui, l.fora_aqui, l.lido_em
    from public.inventario_contagens c join public.inventario_posicoes o on o.id = c.posicao_id left join public.inventario_leituras l on l.posicao_id = c.posicao_id and l.produto_id = c.produto_id
    where c.sessao_id = p_sessao
  ), c as (
    select k.produto_id, sum(q) filter (where tipo <> 'sacola') posicoes, sum(q) filter (where tipo = 'sacola') sacolas, bool_and(lido) lido,
      coalesce(sum(greatest(q - fora_aqui, 0) - esperado_aqui) filter (where tipo = 'sacola'), 0) dif_sacolas,
      string_agg(localizacao || ' (' || trim_scale(q) || ')', ', ' order by tipo, ordem) filter (where q > 0) onde
    from k group by 1
  ), h as (
    -- A hora que vale para as prateleiras: contagem de gente antes do zero automático, a da casa do produto antes das outras.
    select distinct on (k.produto_id) k.produto_id, k.saldo, k.separado, k.lido_em, greatest(0, extract(epoch from k.lido_em - k.atualizado_em) / 60)::int atraso
    from k join public.inventario_produtos p on p.id = k.produto_id where k.tipo <> 'sacola'
    order by k.produto_id, k.automatico, (k.posicao_id = p.posicao_id) desc nulls last, k.atualizado_em desc
  ), b as (
    select x.produto_id, sum(x.quantidade_esperada) esperado, coalesce(sum(x.quantidade_esperada) filter (where not x.no_saldo), 0) fora, bool_and(o.status = 'concluida') pronto
    from public.inventario_sacolas_base x join public.inventario_posicoes o on o.id = x.posicao_id where x.sessao_id = p_sessao group by 1
  )
  select p.id, c.posicoes, c.sacolas, coalesce(b.esperado, 0), coalesce(b.fora, 0), coalesce(c.onde, ''), t.completo,
    case when t.completo and c.lido then
      case when h.produto_id is null then c.dif_sacolas else c.posicoes - (h.saldo - h.separado) + c.dif_sacolas end end,
    coalesce(c.lido, false), h.saldo, h.separado, h.lido_em, h.atraso
  from public.inventario_produtos p left join public.inventario_posicoes a on a.id = p.posicao_id left join c on c.produto_id = p.id left join h on h.produto_id = p.id left join b on b.produto_id = p.id
  cross join lateral (select (a.id is null or a.status = 'concluida') and coalesce(b.pronto, true)
    and not exists (select 1 from public.inventario_reposicionamentos r where r.produto_id = p.id and r.status = 'pendente') as completo) t
  where p.sessao_id = p_sessao and p.classificacao <> 'servico';
$$;

create or replace function public.inventario_relatorio(p_sessao bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'produtos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'id', p.produto_id_bling, 'nome', p.descricao, 'original', p.localizacao_original, 'local', o.localizacao, 'normalizada', p.localizacao_normalizada, 'onde', c.onde,
        'bling', p.saldo_bling, 'esperado', c.esperado, 'fora', c.fora_do_saldo, 'sacolas', c.sacolas, 'posicoes', c.posicoes, 'completo', c.completo, 'dif', c.divergencia, 'lido', c.lido, 'naHora', c.saldo_na_hora, 'separado', c.separado, 'lidoEm', c.lido_em, 'atraso', c.atraso, 'cls', p.classificacao, 'statusPos', o.status, 'rep', r.t, 'pend', r.pend) order by o.ordem, p.sku)
      from public.inventario_contas(p_sessao) c join public.inventario_produtos p on p.id = c.produto_id left join public.inventario_posicoes o on o.id = p.posicao_id
      left join (select x.produto_id, string_agg(trim_scale(x.quantidade) || ' de ' || a.localizacao || ' para ' || b.localizacao, '; ' order by x.data_hora) t, sum(x.quantidade) filter (where x.status = 'pendente') pend
        from public.inventario_reposicionamentos x join public.inventario_posicoes a on a.id = x.posicao_origem join public.inventario_posicoes b on b.id = x.posicao_destino where x.sessao_id = p_sessao group by 1) r on r.produto_id = p.id), '[]'),
    'reposicionamentos', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'sku', p.sku, 'produto', p.produto_id_bling, 'nome', p.descricao, 'de', a.localizacao, 'para', b.localizacao, 'qtd', x.quantidade, 'status', x.status, 'contada', x.contada_na_origem,
        'oa', x.origem_antes, 'od', x.origem_depois, 'da', x.destino_antes, 'dd', x.destino_depois, 'por', x.operador_nome, 'em', x.data_hora, 'motivo', x.observacao) order by x.data_hora)
      from public.inventario_reposicionamentos x join public.inventario_produtos p on p.id = x.produto_id join public.inventario_posicoes a on a.id = x.posicao_origem join public.inventario_posicoes b on b.id = x.posicao_destino where x.sessao_id = p_sessao), '[]'),
    'contagens', coalesce((select jsonb_agg(jsonb_build_object('pos', o.localizacao, 'os', o.ordem_servico, 'sku', p.sku, 'nome', p.descricao, 'qtd', c.quantidade_contada, 'auto', c.automatico, 'por', c.operador_nome, 'em', c.atualizado_em) order by o.ordem, p.sku)
      from public.inventario_contagens c join public.inventario_posicoes o on o.id = c.posicao_id join public.inventario_produtos p on p.id = c.produto_id where c.sessao_id = p_sessao), '[]')
  );
$$;

do $$
declare f regprocedure;
begin
  foreach f in array array['public.inventario_contas(bigint)', 'public.inventario_leitura_vence()', 'public.inventario_leituras_faltam(bigint,int)', 'public.inventario_leituras_gravar(uuid,bigint,jsonb)', 'public.inventario_relatorio(bigint)']::regprocedure[] loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f);
    if f::text !~ '(_contas|_vence)' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

commit;
