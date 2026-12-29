-- Marcas Skil e DeWalt na biblioteca técnica (gestor, 29/12/2026).
--
-- 1. A biblioteca passa a aceitar os fabricantes Skil e DeWalt.
-- 2. A Skil 4400 (127V e 220V), gravada como "Bosch SKIL 4400", passa para Skil 4400.
--    Peças, desenhos e preços não mudam; os nomes antigos continuam achando a máquina.
-- 3. O de/para trata a vista da Skil como a da Bosch (é o mesmo site); antes, tudo que
--    não era Bosch contava como Makita. Só a definição muda; a tabela não é refeita aqui.
--
-- Não apaga nada e pode rodar duas vezes. O sistema funciona com ou sem ele, antes ou
-- depois do merge; sem ele a Skil 4400 continua aparecendo como Bosch.
--
-- Desfazer:
--   update public.biblioteca_versoes set fabricante = 'Bosch', modelo = 'SKIL 4400', apelidos = array_remove(apelidos, '4400')
--    where codigo_produto in ('F012440001', 'F012440002');
--   (e voltar o check e a função das migrações 20261215010000 e 20261217010000)

begin;

alter table public.biblioteca_versoes drop constraint if exists biblioteca_versoes_fabricante_check;
alter table public.biblioteca_versoes add constraint biblioteca_versoes_fabricante_check
  check (fabricante in ('Bosch', 'Makita', 'Skil', 'DeWalt'));

update public.biblioteca_versoes
   set fabricante = 'Skil',
       modelo = '4400',
       apelidos = case when '4400' = any (apelidos) then apelidos else apelidos || '4400'::text end
 where codigo_produto in ('F012440001', 'F012440002') and fabricante in ('Bosch', 'Skil');

create or replace function public.recarregar_pecas_de_para()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  resultado jsonb;
begin
  delete from public.pecas_de_para where true;

  -- 1. Telecontrol Makita: "DE <código> <descrição> => PARA <código> <descrição>".
  with linhas as (
    select l
    from public.biblioteca_documento_paginas p,
         regexp_split_to_table(p.texto, E'\n') l
    where p.documento_id = 'makita-tc-depara' and l ~ '^\s*DE\s'
  ), pares as (
    select distinct on (a)
      regexp_replace(upper(substring(l from '^\s*DE\s+(\S+)')), '[^A-Z0-9]', '', 'g') a,
      substring(l from '^\s*DE\s+(\S+)') a_txt,
      btrim(substring(l from '^\s*DE\s+\S+\s+(.*?)\s*=>')) a_desc,
      regexp_replace(upper(substring(l from '=>\s*PARA\s+(\S+)')), '[^A-Z0-9]', '', 'g') n,
      substring(l from '=>\s*PARA\s+(\S+)') n_txt,
      btrim(substring(l from '=>\s*PARA\s+\S+\s*(.*)$')) n_desc
    from linhas
    order by a
  )
  insert into public.pecas_de_para (fonte, tipo, fabricante, antigo, antigo_texto, novo, novo_texto, descricao_antiga, descricao_nova)
  select 'telecontrol',
         case when exists (select 1 from pares r where r.a = p.n and r.n = p.a) then 'equivalente' else 'substituido' end,
         'Makita', p.a, p.a_txt, p.n, p.n_txt, nullif(p.a_desc, ''), nullif(p.n_desc, '')
  from pares p
  where p.a ~ '^[A-Z0-9]{3,40}$' and p.n ~ '^[A-Z0-9]{3,40}$' and p.a <> p.n;

  -- 2. Planilha de peças Makita ativa (coluna ALTERNATIVO).
  insert into public.pecas_de_para (fonte, tipo, fabricante, antigo, antigo_texto, novo, novo_texto, descricao_antiga, descricao_nova)
  select distinct on (i.chave, alt)
         'planilha_makita',
         case when i.status ilike 'descont%' then 'substituido' else 'equivalente' end,
         'Makita', i.chave, i.codigo, alt, i.alternativo, nullif(i.descricao, ''), nullif(j.descricao, '')
  from (
    select i.*, regexp_replace(upper(i.alternativo), '[^A-Z0-9]', '', 'g') alt
    from public.makita_itens i
    join public.makita_lotes l on l.id = i.lote_id
    where l.situacao = 'ativo' and l.tipo = 'pecas' and coalesce(i.alternativo, '') <> ''
  ) i
  left join lateral (
    select j.descricao from public.makita_itens j where j.lote_id = i.lote_id and j.chave = i.alt limit 1
  ) j on true
  where i.alt ~ '^[A-Z0-9]{3,40}$' and i.chave ~ '^[A-Z0-9]{3,40}$' and i.alt <> i.chave
  order by i.chave, alt;

  -- 3 e 4. Vistas explodidas (Bosch e Skil, do mesmo site, valem para todos; Makita vale no modelo da vista).
  insert into public.pecas_de_para (fonte, tipo, fabricante, antigo, antigo_texto, novo, novo_texto, descricao_antiga, descricao_nova, modelo)
  select distinct on (fonte, p.codigo, p.substituto_codigo, modelo)
         case when v.fabricante = 'Makita' then 'vista_makita' else 'vista_bosch' end fonte,
         'substituido', v.fabricante, p.codigo, p.codigo_formatado, p.substituto_codigo, p.substituto_formatado,
         nullif(p.nome, ''), nullif(p.substituto_nome, ''),
         case when v.fabricante = 'Makita' then v.modelo end modelo
  from public.biblioteca_pecas p
  join public.biblioteca_versoes v on v.id = p.versao_id
  where p.substituto_codigo is not null and p.substituto_codigo <> p.codigo
    and p.codigo ~ '^[A-Z0-9]{3,40}$' and p.substituto_codigo ~ '^[A-Z0-9]{3,40}$'
  order by fonte, p.codigo, p.substituto_codigo, modelo;

  -- 5. Nomes de produto no Bling (o que a loja já anota à mão).
  with itens as (
    select distinct regexp_replace(upper(codigo), '[^A-Z0-9]', '', 'g') cod, codigo, nome
    from public.os_bling_itens
    where tipo = 'peca' and codigo is not null and nome is not null
  ), antigos as (
    select cod, codigo, nome,
           regexp_replace(upper(substring(nome from '(?i)c[oó]d\.?\s*antigo\s*[:\-]?\s*([0-9A-Za-z][0-9A-Za-z \-]{2,20}[0-9A-Za-z])')), '[^A-Z0-9]', '', 'g') ant
    from itens
    where nome ~* 'c[oó]d\.?\s*antigo'
  ), parenteses as (
    select cod, codigo, nome,
           regexp_replace(upper(substring(nome from '\(\s*([0-9A-Za-z][0-9A-Za-z \-]{4,16})\*?\s*\)')), '[^A-Z0-9]', '', 'g') rel
    from itens
    where nome ~ '\(\s*[0-9A-Za-z][0-9A-Za-z \-]{4,16}\*?\s*\)'
  )
  insert into public.pecas_de_para (fonte, tipo, antigo, novo, novo_texto, descricao_nova)
  select distinct on (ant, cod) 'bling_nome', 'substituido', ant, cod, codigo, nome
  from antigos
  where ant ~ '^[A-Z0-9]{5,40}$' and ant ~ '[0-9]{4}' and cod ~ '^[A-Z0-9]{3,40}$' and ant <> cod
  union all
  select distinct on (cod, rel) 'bling_nome', 'relacionado', cod, rel, null, nome
  from parenteses
  where rel ~ '^[A-Z0-9]{5,40}$' and rel ~ '[0-9]{4}' and cod ~ '^[A-Z0-9]{3,40}$' and rel <> cod
    and not exists (select 1 from antigos a where a.cod = parenteses.cod and a.ant = parenteses.rel);

  select jsonb_build_object(
    'total', count(*),
    'por_fonte', (select jsonb_object_agg(fonte, n) from (select fonte, count(*) n from public.pecas_de_para group by fonte) f),
    'atualizado_em', now()
  ) into resultado
  from public.pecas_de_para;
  return resultado;
end;
$$;
revoke execute on function public.recarregar_pecas_de_para() from public, anon, authenticated;

commit;

-- Conferência: tem de mostrar 2 linhas com fabricante Skil e modelo 4400.
select fabricante, modelo, codigo_produto, tensao, apelidos from public.biblioteca_versoes where codigo_produto in ('F012440001', 'F012440002');
