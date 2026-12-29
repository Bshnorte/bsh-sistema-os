-- Folha de papel no inventário (gestor, 29/12/2026: "o caio ja contou toda as posicoes da loc, ele fez em folha").
-- Rodar antes do merge; depende do 20270105010000.
--
-- A folha entra de uma vez, numa transação só, como primeira contagem. Como foi feita em outro dia, o que não bater com o
-- Bling fica na lista de recontagem até alguém contar de novo na tela. NADA vai ao Bling e NADA das tabelas atuais muda.
-- Só acrescenta uma tabela inventario_ e duas funções. Pode rodar de novo.
--
-- Desfazer: drop function public.inventario_papel_lancar(uuid, uuid, bigint, date, jsonb, bigint[], boolean);
--   drop function public.inventario_papel_lista(bigint, boolean); drop table public.inventario_papel; (as contagens lançadas ficam)

begin;

create table if not exists public.inventario_papel (
  contagem_id bigint primary key references public.inventario_contagens (id) on delete cascade,
  sessao_id bigint not null references public.inventario_sessoes (id),
  -- Vale enquanto a contagem tiver esta versão: mexeu nela, deixou de ser "da folha".
  versao int not null,
  contada_em date not null,
  lote uuid not null
);
create index if not exists inventario_papel_sessao on public.inventario_papel (sessao_id);
create index if not exists inventario_papel_lote on public.inventario_papel (lote);
alter table public.inventario_papel enable row level security;
revoke all on public.inventario_papel from anon, authenticated, service_role;
grant select on public.inventario_papel to service_role;

-- p_itens: [{n: linha, pos, chave, sku, qtd}]. p_concluir: posições contadas por inteiro (o que não está na folha é zero).
-- Só confere (p_gravar falso) ou grava tudo; com qualquer problema, não grava nada.
create or replace function public.inventario_papel_lancar(p_operacao uuid, p_usuario uuid, p_sessao bigint, p_dia date, p_itens jsonb, p_concluir bigint[], p_gravar boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_linhas jsonb; v_problemas int; r jsonb; x record; v_pos bigint;
begin
  perform public.inventario_quem(p_usuario, true);
  if p_operacao is null or p_dia is null or p_dia > (now() at time zone 'America/Manaus')::date or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 3000 then return '{"erro":"DADOS"}'; end if;
  perform 1 from public.inventario_sessoes where id = p_sessao and status = 'aberta' for share;
  if not found then return '{"erro":"SESSAO_FECHADA"}'; end if;
  -- Sempre na mesma ordem, para não travar com quem está contando.
  perform 1 from public.inventario_posicoes o where o.sessao_id = p_sessao and (o.id = any (p_concluir) or o.id in (select (i ->> 'pos')::bigint from jsonb_array_elements(p_itens) i)) order by o.id for update;
  if exists (select 1 from public.inventario_historico where operacao = p_operacao) then return '{"ok":true,"repetida":true}'; end if;

  create temp table _papel on commit drop as
  select i.n, i.pos, i.qtd, a.id produto, a.sku, a.nome, a.casa,
    case when o.id is null or o.tipo = 'sem_local' then 'POSICAO'
      when i.qtd is null or i.qtd < 0 or i.qtd > 999999 then 'QUANTIDADE'
      when a.quantos is null then 'SEM_CADASTRO' when a.quantos > 1 then 'CODIGO_REPETIDO' when a.classificacao = 'servico' then 'SERVICO'
      when o.status = 'concluida' then 'POSICAO_CONCLUIDA'
      when exists (select 1 from public.inventario_contagens c where c.posicao_id = i.pos and c.produto_id = a.id) then 'JA_CONTADA'
      when count(*) over (partition by i.pos, a.id) > 1 then 'LINHA_REPETIDA' end problema
  from jsonb_to_recordset(p_itens) as i(n int, pos bigint, chave text, sku text, qtd numeric)
  left join public.inventario_posicoes o on o.id = i.pos and o.sessao_id = p_sessao
  left join lateral (
    -- O código escrito igual ao do cadastro ganha do que só é igual sem os pontos.
    select p.id, p.sku, p.descricao nome, p.classificacao, h.localizacao casa, count(*) over () quantos
    from public.inventario_produtos p left join public.inventario_posicoes h on h.id = p.posicao_id
    where p.sessao_id = p_sessao and p.chave = i.chave and i.chave <> ''
      and (upper(p.sku) = upper(i.sku) or not exists (select 1 from public.inventario_produtos q where q.sessao_id = p_sessao and q.chave = i.chave and upper(q.sku) = upper(i.sku)))
    limit 1) a on true;

  select coalesce(jsonb_agg(jsonb_build_object('n', n, 'sku', sku, 'nome', nome, 'casa', casa, 'problema', problema) order by n), '[]'), count(*) filter (where problema is not null) into v_linhas, v_problemas from _papel;
  if exists (select 1 from unnest(p_concluir) u left join public.inventario_posicoes o on o.id = u and o.sessao_id = p_sessao where o.id is null or o.tipo <> 'posicao' or o.status = 'concluida') then
    drop table _papel;
    return jsonb_build_object('erro', 'PAPEL_POSICAO', 'linhas', v_linhas);
  end if;
  if v_problemas > 0 or not p_gravar then
    drop table _papel;
    return jsonb_build_object('ok', v_problemas = 0, 'gravou', false, 'problemas', v_problemas, 'linhas', v_linhas);
  end if;

  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, dados_novos, operador, operador_nome)
    values (p_operacao, p_sessao, 'folha_lancada', 'sessao', jsonb_build_object('dia', p_dia, 'linhas', jsonb_array_length(p_itens), 'posicoes', cardinality(p_concluir)), p_usuario, public.inventario_quem(p_usuario));
  for x in select * from _papel order by pos, n loop
    r := public.inventario_contar(gen_random_uuid(), p_usuario, x.pos, x.produto, x.qtd, 0);
    if r ? 'erro' then raise exception 'INV_PAPEL %', r; end if;
  end loop;
  foreach v_pos in array p_concluir loop
    r := public.inventario_concluir(gen_random_uuid(), p_usuario, v_pos);
    if r ? 'erro' then raise exception 'INV_PAPEL %', r; end if;
  end loop;
  insert into public.inventario_papel (contagem_id, sessao_id, versao, contada_em, lote)
    select c.id, p_sessao, c.versao, p_dia, p_operacao from public.inventario_contagens c
    where c.sessao_id = p_sessao and (exists (select 1 from _papel y where y.pos = c.posicao_id and y.produto = c.produto_id) or (c.automatico and c.posicao_id = any (p_concluir)))
    on conflict (contagem_id) do nothing;
  drop table _papel;
  return jsonb_build_object('ok', true, 'gravou', true, 'problemas', 0, 'linhas', v_linhas);
end $$;

-- Contagens que ainda são as da folha. p_recontar: só as que não batem com o Bling.
create or replace function public.inventario_papel_lista(p_sessao bigint, p_recontar boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not exists (select 1 from public.inventario_papel where sessao_id = p_sessao) then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('pos', o.id, 'l', o.localizacao, 'produto', p.id, 'sku', p.sku, 'nome', p.descricao, 'local', p.localizacao_normalizada, 'versao', c.versao, 'dia', f.contada_em) order by o.ordem, p.sku)
    from public.inventario_papel f join public.inventario_contagens c on c.id = f.contagem_id and c.versao = f.versao
    join public.inventario_posicoes o on o.id = c.posicao_id join public.inventario_produtos p on p.id = c.produto_id
    left join public.inventario_contas(p_sessao) k on p_recontar and k.produto_id = c.produto_id
    where f.sessao_id = p_sessao and (not p_recontar or k.divergencia <> 0)), '[]') end;
$$;

do $$
declare f regprocedure;
begin
  foreach f in array array['public.inventario_papel_lancar(uuid,uuid,bigint,date,jsonb,bigint[],boolean)', 'public.inventario_papel_lista(bigint,boolean)']::regprocedure[] loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
