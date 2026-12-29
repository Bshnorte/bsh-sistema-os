-- Levar o resultado do inventário ao saldo do Bling (gestor, 29/12/2026: "quero atualizar o bling e fechar", "somente a loc").
-- Rodar antes do merge; depende do 20270105010000.
--
-- Aqui só fica o registro: o saldo de antes, a diferença e o resultado de cada código, para conferir e desfazer. Quem escreve
-- no Bling é o servidor, código por código, só do que o gestor marcou na tela. NADA é enviado sozinho. Pode rodar de novo.
--
-- Desfazer (o que já foi ao Bling continua lá; use antes o "Desfazer" da tela): drop function public.inventario_ajuste_lista(bigint);
--   drop function public.inventario_ajuste_abrir(uuid, bigint, bigint, numeric, numeric, bigint, bigint);
--   drop function public.inventario_ajuste_fechar(uuid, bigint, text, bigint, text); drop table public.inventario_ajustes;

begin;

create table if not exists public.inventario_ajustes (
  id bigint generated always as identity primary key,
  sessao_id bigint not null references public.inventario_sessoes (id),
  produto_id bigint not null,
  deposito_id bigint not null,
  -- Saldo físico lido no Bling logo antes do envio.
  saldo_antes numeric(14, 3) not null,
  -- Positiva = entrada; negativa = saída.
  diferenca numeric(14, 3) not null check (diferenca <> 0),
  -- enviando sem fim = ninguém sabe se o Bling gravou: trava o código até alguém conferir.
  situacao text not null default 'enviando' check (situacao in ('enviando', 'feito', 'recusado', 'incerto')),
  estoque_id bigint,
  motivo text not null default '',
  desfaz bigint references public.inventario_ajustes (id),
  operador uuid not null references public.usuarios (id),
  operador_nome text not null default '',
  criado_em timestamptz not null default now(),
  terminado_em timestamptz,
  foreign key (produto_id, sessao_id) references public.inventario_produtos (id, sessao_id)
);
create index if not exists inventario_ajustes_sessao on public.inventario_ajustes (sessao_id, produto_id);
-- Um envio por vez para cada código, e cada ajuste só é desfeito uma vez.
create unique index if not exists inventario_ajustes_um_por_vez on public.inventario_ajustes (produto_id) where situacao in ('enviando', 'incerto');
create unique index if not exists inventario_ajustes_desfeito on public.inventario_ajustes (desfaz) where situacao <> 'recusado';
alter table public.inventario_ajustes enable row level security;
revoke all on public.inventario_ajustes from public, anon, authenticated, service_role;
grant select on public.inventario_ajustes to service_role;

-- O que falta levar ao Bling = divergência da contagem menos o que já foi ajustado DEPOIS da leitura do saldo. Só produto com
-- todas as posições e sacolas dele contadas e o saldo da hora lido. `saldo` é o que o Bling deve ter agora, se nada mudou.
create or replace function public.inventario_ajuste_lista(p_sessao bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with k as materialized (select * from public.inventario_contas(p_sessao)),
  a as (select a.produto_id, sum(a.diferenca) q from public.inventario_ajustes a join k on k.produto_id = a.produto_id
    where a.sessao_id = p_sessao and a.situacao = 'feito' and a.terminado_em > k.lido_em group by 1)
  select jsonb_build_object(
    'faltam', coalesce((select jsonb_agg(jsonb_build_object('produto', p.id, 'bling', p.produto_id_bling, 'sku', p.sku, 'nome', p.descricao, 'local', p.localizacao_normalizada, 'g', o.grupo, 'onde', coalesce(k.onde, ''),
        'saldo', k.saldo_na_hora + coalesce(a.q, 0), 'dif', k.divergencia - coalesce(a.q, 0), 'lido', k.lido_em) order by o.ordem, p.sku)
      from k join public.inventario_produtos p on p.id = k.produto_id join public.inventario_posicoes o on o.id = p.posicao_id left join a on a.produto_id = k.produto_id
      where p.produto_id_bling is not null and p.classificacao = 'inventariar' and k.completo and k.lido and k.saldo_na_hora is not null and k.divergencia - coalesce(a.q, 0) <> 0
        and not exists (select 1 from public.inventario_ajustes t where t.produto_id = p.id and t.situacao in ('enviando', 'incerto'))), '[]'),
    'feitos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'sku', p.sku, 'nome', p.descricao, 'bling', p.produto_id_bling, 'produto', p.id, 'deposito', a.deposito_id, 'antes', a.saldo_antes, 'dif', a.diferenca, 'sit', a.situacao, 'motivo', a.motivo,
        'por', a.operador_nome, 'em', a.criado_em, 'desfaz', a.desfaz, 'desfeito', exists (select 1 from public.inventario_ajustes d where d.desfaz = a.id and d.situacao = 'feito')) order by a.id desc)
      from public.inventario_ajustes a join public.inventario_produtos p on p.id = a.produto_id where a.sessao_id = p_sessao), '[]'));
$$;

-- Anota ANTES de escrever no Bling. p_dif = a diferença que o gestor viu na tela; se a conta mudou, recusa. p_desfaz = volta um ajuste feito.
create or replace function public.inventario_ajuste_abrir(p_usuario uuid, p_sessao bigint, p_produto bigint, p_dif numeric, p_antes numeric, p_deposito bigint, p_desfaz bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario, true); v_id bigint; x jsonb;
begin
  perform 1 from public.inventario_sessoes where id = p_sessao and not ensaio and status in ('aberta', 'concluida') for share;
  if not found then return '{"erro":"AJUSTE_SO_OFICIAL"}'; end if;
  if p_dif is null or p_dif = 0 or p_antes is null or p_deposito is null then return '{"erro":"DADOS"}'; end if;
  perform 1 from public.inventario_produtos where id = p_produto and sessao_id = p_sessao for update;
  if not found then return '{"erro":"DADOS"}'; end if;
  if p_desfaz is null then
    select i into x from jsonb_array_elements(public.inventario_ajuste_lista(p_sessao) -> 'faltam') i where (i ->> 'produto')::bigint = p_produto;
    if x is null or (x ->> 'dif')::numeric <> p_dif then return '{"erro":"AJUSTE_MUDOU"}'; end if;
    if (x ->> 'saldo')::numeric <> p_antes then return '{"erro":"SALDO_MUDOU"}'; end if;
  elsif not exists (select 1 from public.inventario_ajustes a where a.id = p_desfaz and a.sessao_id = p_sessao and a.produto_id = p_produto and a.deposito_id = p_deposito and a.situacao = 'feito' and a.desfaz is null and a.diferenca = -p_dif) then return '{"erro":"DADOS"}';
  end if;
  begin
    insert into public.inventario_ajustes (sessao_id, produto_id, deposito_id, saldo_antes, diferenca, desfaz, operador, operador_nome)
      values (p_sessao, p_produto, p_deposito, p_antes, p_dif, p_desfaz, p_usuario, v_nome) returning id into v_id;
  exception when unique_violation then return '{"erro":"AJUSTE_REPETIDO"}'; end;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.inventario_ajuste_fechar(p_usuario uuid, p_id bigint, p_situacao text, p_estoque bigint, p_motivo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario, true); a public.inventario_ajustes;
begin
  if p_situacao not in ('feito', 'recusado', 'incerto') then return '{"erro":"DADOS"}'; end if;
  -- "incerto" pode ser resolvido depois, por quem conferiu no Bling. "feito" e "recusado" não mudam mais.
  update public.inventario_ajustes set situacao = p_situacao, estoque_id = p_estoque, motivo = left(coalesce(p_motivo, ''), 300), terminado_em = now() where id = p_id and situacao in ('enviando', 'incerto') returning * into a;
  if not found then return '{"erro":"DADOS"}'; end if;
  insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, produto_id, dados_anteriores, dados_novos, operador, operador_nome)
    values (gen_random_uuid(), a.sessao_id, 'ajuste_bling', 'produto', a.produto_id, jsonb_build_object('saldo', a.saldo_antes), jsonb_build_object('saldo', a.saldo_antes + a.diferenca, 'situacao', p_situacao, 'desfaz', a.desfaz, 'motivo', left(coalesce(p_motivo, ''), 300)), p_usuario, v_nome);
  return '{"ok":true}';
end $$;

do $$
declare f regprocedure;
begin
  foreach f in array array['public.inventario_ajuste_lista(bigint)', 'public.inventario_ajuste_abrir(uuid,bigint,bigint,numeric,numeric,bigint,bigint)', 'public.inventario_ajuste_fechar(uuid,bigint,text,bigint,text)']::regprocedure[] loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
