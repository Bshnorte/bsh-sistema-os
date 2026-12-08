-- Correção: "Abrir OS" com algo faltando dava erro técnico (malformed array literal)
-- em vez de dizer o que falta. Causa: text[] || 'texto' sem tipo é lido como
-- junção de dois arrays. Agora cada item entra como texto (::text).
-- Mesma regra da 0003; só a forma de juntar a lista mudou.
create or replace function public.abrir_os(p_ordem uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
  v_faltas text[] := '{}';
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  select * into o from public.ordens_servico where id = p_ordem for update;
  if o.id is null then raise exception 'OS não encontrada'; end if;
  if o.situacao <> 'rascunho' then raise exception 'OS fora de rascunho'; end if;

  if char_length(btrim(coalesce(o.defeito_relatado, ''))) < 2 and cardinality(o.defeitos_rapidos) = 0 then
    v_faltas := v_faltas || 'defeito relatado'::text;
  end if;
  if cardinality(o.condicao) = 0 then
    v_faltas := v_faltas || 'condição física'::text;
  end if;
  if jsonb_array_length(o.acessorios) = 0 and not o.acessorios_nenhum then
    v_faltas := v_faltas || 'acessórios (ou "nenhum")'::text;
  end if;
  if o.valor_servico is null then
    v_faltas := v_faltas || 'serviço de mão de obra'::text;
  end if;
  if o.tipo_atendimento = 'retorno' and (nullif(btrim(coalesce(o.os_anterior_numero, '')), '') is null
       or o.retorno_dentro_prazo is null or o.mau_uso is null) then
    v_faltas := v_faltas || 'dados do retorno (OS anterior, prazo e mau uso)'::text;
  end if;
  if o.tipo_atendimento = 'garantia_fabricante' then
    if o.garantia_fabricante is null or o.garantia_data_compra is null
       or (o.garantia_fabricante = 'bosch' and o.garantia_linha is null) then
      v_faltas := v_faltas || 'dados da garantia (fabricante, linha Bosch e data da nota)'::text;
    end if;
    -- Decisão 1C: sem nota fiscal não é recebida como garantia.
    if not exists (select 1 from public.fotos f where f.ordem_id = o.id and f.categoria = 'nota_fiscal') then
      v_faltas := v_faltas || 'foto da nota fiscal'::text;
    end if;
  end if;
  if coalesce(o.taxa_analise, 0) > 0 and not o.taxa_dispensada
     and (o.ciencia_em is null or o.ciencia_valor is distinct from o.taxa_analise) then
    v_faltas := v_faltas || 'aviso da taxa ao cliente'::text;
  end if;

  if cardinality(v_faltas) > 0 then
    raise exception 'FALTA: %', array_to_string(v_faltas, '; ') using errcode = 'P0001';
  end if;

  perform set_config('bsh.transicao_os', 'sim', true);
  update public.ordens_servico
     set situacao = 'aguardando_bling', aberta_por = (select auth.uid()), aberta_em = now(),
         atualizado_por = (select auth.uid())
   where id = p_ordem;
  perform set_config('bsh.transicao_os', '', true);

  insert into public.eventos (tipo, cliente_id, maquina_id, ordem_id, usuario_id, dados)
  values ('os_aberta', o.cliente_id, o.maquina_id, o.id, (select auth.uid()),
          jsonb_build_object('codigo', o.codigo, 'tipo', o.tipo_atendimento,
            'taxa', case when o.taxa_dispensada then 0 else o.taxa_analise end));
end;
$$;
