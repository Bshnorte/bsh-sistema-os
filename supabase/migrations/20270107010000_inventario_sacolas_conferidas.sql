-- Sacolas já conferidas (gestor, 29/12/2026: "as sacolas foram conferidas, entao estao todas ok, considero inventariadas").
-- Rodar antes do merge; depende do 20270104010000.
--
-- Compara as sacolas de agora com a lista de sacolas guardada no inventário anterior (a do dia da conferência). A que está
-- igual (mesmo número, mesma OS, mesmas peças e quantidades) entra como contada; nova ou alterada continua pendente.
-- Só acrescenta uma função. NADA vai ao Bling e NADA das tabelas atuais muda. Pode rodar de novo.
--
-- Desfazer: drop function public.inventario_sacolas_conferidas(uuid, uuid, bigint, boolean); (o que já foi contado fica)

begin;

create or replace function public.inventario_sacolas_conferidas(p_operacao uuid, p_usuario uuid, p_sessao bigint, p_gravar boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public.inventario_quem(p_usuario, true); v_ref public.inventario_sessoes; v_lista jsonb; r jsonb; x record; y record; n int := 0;
begin
  if p_operacao is null then return '{"erro":"DADOS"}'; end if;
  perform 1 from public.inventario_sessoes where id = p_sessao and status = 'aberta' for share;
  if not found then return '{"erro":"SESSAO_FECHADA"}'; end if;
  perform 1 from public.inventario_posicoes where sessao_id = p_sessao and tipo = 'sacola' order by id for update;
  if exists (select 1 from public.inventario_historico where operacao = p_operacao) then return '{"ok":true,"gravou":true,"repetida":true}'; end if;
  select s.* into v_ref from public.inventario_sessoes s where s.id < p_sessao and s.data_base is not null
    and exists (select 1 from public.inventario_posicoes o where o.sessao_id = s.id and o.tipo = 'sacola') order by s.id desc limit 1;
  if not found then return '{"erro":"SEM_CONFERENCIA"}'; end if;

  with q as (
    select o.id, o.sessao_id, o.localizacao l, o.ordem, coalesce(o.ordem_servico, '') os, o.status, coalesce(string_agg(i.chave || '=' || trim_scale(i.q), ' ' order by i.chave), '') pecas
    from public.inventario_posicoes o left join (
      select b.posicao_id, p.chave, sum(b.quantidade_esperada) q from public.inventario_sacolas_base b join public.inventario_produtos p on p.id = b.produto_id
      where b.sessao_id in (p_sessao, v_ref.id) group by 1, 2) i on i.posicao_id = o.id
    where o.sessao_id in (p_sessao, v_ref.id) and o.tipo = 'sacola' group by o.id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'l', a.l, 'os', a.os, 'sit', case
      when a.status = 'concluida' then 'feita'
      when a.status <> 'pendente' or exists (select 1 from public.inventario_contagens c where c.posicao_id = a.id) then 'contando'
      -- Peça já entregue na oficina não estava na sacola conferida.
      when a.l !~ '^S[0-9]+$' then 'oficina'
      when b.id is null or a.os <> b.os then 'nova' when a.pecas <> b.pecas then 'mudou' else 'igual' end) order by a.ordem, a.id), '[]')
    into v_lista from q a left join q b on b.sessao_id = v_ref.id and b.l = a.l where a.sessao_id = p_sessao;

  if p_gravar then
    for x in select (s ->> 'id')::bigint id from jsonb_array_elements(v_lista) s where s ->> 'sit' = 'igual' order by 1 loop
      for y in select produto_id, sum(quantidade_esperada) q from public.inventario_sacolas_base where posicao_id = x.id group by 1 order by 1 loop
        r := public.inventario_contar(gen_random_uuid(), p_usuario, x.id, y.produto_id, y.q, 0);
        if r ? 'erro' then raise exception 'INV_SACOLAS %', r; end if;
      end loop;
      r := public.inventario_concluir(gen_random_uuid(), p_usuario, x.id);
      if r ? 'erro' then raise exception 'INV_SACOLAS %', r; end if;
      n := n + 1;
    end loop;
    if n > 0 then insert into public.inventario_historico (operacao, sessao_id, tipo_evento, entidade, dados_novos, operador, operador_nome)
      values (p_operacao, p_sessao, 'sacolas_conferidas', 'sessao', jsonb_build_object('sacolas', n, 'dia', (v_ref.data_base at time zone 'America/Manaus')::date, 'lista', v_ref.nome), p_usuario, v_nome); end if;
  end if;
  return jsonb_build_object('ok', true, 'gravou', p_gravar, 'sacolas', v_lista, 'dia', v_ref.data_base);
end $$;

revoke execute on function public.inventario_sacolas_conferidas(uuid, uuid, bigint, boolean) from public, anon, authenticated, service_role;
grant execute on function public.inventario_sacolas_conferidas(uuid, uuid, bigint, boolean) to service_role;

notify pgrst, 'reload schema';
commit;
