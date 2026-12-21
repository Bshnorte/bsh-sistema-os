-- Garantia sempre em análise (gestor, 21/12/2026).
-- "Quando é retorno da loja, a questão do mau uso deve ser avaliada pelo técnico; mesmo que
-- eu não constate na entrega, não significa que não tenha sido mau uso." e "toda máquina que
-- entra em garantia deve estar sujeita a análise".
--
-- Muda só o cálculo da taxa em public.preparar_os(): a entrada de retorno no prazo sem mau
-- uso visível NÃO zera mais a taxa de análise. O resto da função é igual a
-- 20261207020000_bling_leitura.sql. Nenhuma OS já aberta muda (a função só roda em
-- rascunhos, ao salvar).
--
-- Desfazer: rodar de novo o create or replace function public.preparar_os() de
-- 20261207020000_bling_leitura.sql.

create or replace function public.preparar_os()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_mudou_valor boolean;
  v_servico public.servicos_bling;
  v_os public.os_bling;
begin
  if tg_op = 'UPDATE' then
    if old.situacao <> 'rascunho' and coalesce(current_setting('bsh.transicao_os', true), '') <> 'sim' then
      raise exception 'OS fora de rascunho não pode ser alterada por aqui';
    end if;
    if new.cliente_id is distinct from old.cliente_id or new.maquina_id is distinct from old.maquina_id then
      raise exception 'Cliente e máquina da OS não mudam';
    end if;
  end if;

  -- Serviço da tabela do Bling: descrição e valor vêm do Bling.
  if new.servico_bling_id is not null then
    select * into v_servico from public.servicos_bling where bling_id = new.servico_bling_id;
    if not found then
      raise exception 'SERVICO_DESCONHECIDO' using errcode = 'P0001';
    end if;
    new.servico_descricao := left(v_servico.nome, 200);
    new.valor_servico := v_servico.preco;
  end if;

  -- Retorno ligado a OS do Bling: número e conclusão vêm do Bling.
  if new.tipo_atendimento <> 'retorno' then
    new.os_anterior_bling_id := null;
  end if;
  if new.os_anterior_bling_id is not null then
    select * into v_os from public.os_bling where bling_id = new.os_anterior_bling_id;
    new.os_anterior_numero := left(v_os.numero, 30);
    new.os_anterior_conclusao := v_os.data_conclusao;
  else
    new.os_anterior_conclusao := null;
  end if;

  -- CA-12: 90 dias contados da CONCLUSÃO (fonte: data de conclusão no Bling).
  if new.tipo_atendimento = 'retorno' and new.os_anterior_conclusao is not null then
    new.retorno_dentro_prazo := ((now() at time zone 'America/Manaus')::date - new.os_anterior_conclusao) <= 90;
    new.retorno_prazo_fonte := 'bling_conclusao';
  elsif new.tipo_atendimento = 'retorno' and new.retorno_dentro_prazo is not null then
    new.retorno_prazo_fonte := 'atendente';
  else
    new.retorno_prazo_fonte := null;
  end if;

  -- Gestor, 21/12/2026: toda garantia (retorno da loja ou fabricante) entra EM ANÁLISE.
  -- O mau uso é avaliado pelo técnico, não pelo atendente; por isso a taxa é sempre
  -- calculada e informada ao cliente na entrada, e só é cobrada se a garantia for negada.
  -- (Antes, REC-05: retorno no prazo e mau_uso = false zerava a taxa na entrada.)
  -- mau_uso agora quer dizer "mau uso visível na entrada" (false = técnico vai avaliar).
  new.taxa_analise := public.calcular_taxa(new.valor_servico);
  new.taxa_isenta_motivo := null;

  -- A ciência vale para o valor mostrado ao cliente; se mudou, cai.
  if tg_op = 'UPDATE' then
    v_mudou_valor := new.taxa_analise is distinct from old.taxa_analise;
    if v_mudou_valor and new.ciencia_em is not null
       and coalesce(current_setting('bsh.transicao_os', true), '') <> 'sim' then
      new.ciencia_em := null;
      new.ciencia_por := null;
      new.ciencia_valor := null;
    end if;
  end if;
  return new;
end;
$$;

