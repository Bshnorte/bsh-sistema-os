-- De/para também com os nomes de TODOS os produtos cadastrados no Bling
-- (gestor, 17/12/2026: "temos que buscar na planilha de-para também... se entrar no
-- Bling vc consegue ver na descrição do item"). Antes a fonte bling_nome só lia os
-- nomes das peças que já apareceram em alguma OS.
--
-- bling_produtos_nomes guarda só código e nome dos produtos do Bling cujo nome traz
-- "COD.ANTIGO" ou um código entre parênteses. Quem enche é o botão "Ler produtos do
-- Bling" do quadro De/para (gestor), que só LÊ o Bling. Depois a tabela de/para é
-- recarregada com a função abaixo (igual à de 20261217010000, só o passo 5 mudou).
--
-- Desfazer:
--   drop table if exists public.bling_produtos_nomes;  -- e reaplicar a função de 20261217010000

create table public.bling_produtos_nomes (
  bling_id   bigint primary key,
  codigo     text not null,
  nome       text not null,
  lido_em    timestamptz not null default now()
);
comment on table public.bling_produtos_nomes is 'Código e nome dos produtos do Bling com código antigo/entre parênteses no nome (fonte do de/para). Só leitura do Bling.';
alter table public.bling_produtos_nomes enable row level security;
revoke all on public.bling_produtos_nomes from anon, authenticated, public;
grant all on public.bling_produtos_nomes to service_role;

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

  -- 3 e 4. Vistas explodidas (Bosch vale para todos; Makita vale no modelo da vista).
  insert into public.pecas_de_para (fonte, tipo, fabricante, antigo, antigo_texto, novo, novo_texto, descricao_antiga, descricao_nova, modelo)
  select distinct on (fonte, p.codigo, p.substituto_codigo, modelo)
         case when v.fabricante = 'Bosch' then 'vista_bosch' else 'vista_makita' end fonte,
         'substituido', v.fabricante, p.codigo, p.codigo_formatado, p.substituto_codigo, p.substituto_formatado,
         nullif(p.nome, ''), nullif(p.substituto_nome, ''),
         case when v.fabricante = 'Bosch' then null else v.modelo end modelo
  from public.biblioteca_pecas p
  join public.biblioteca_versoes v on v.id = p.versao_id
  where p.substituto_codigo is not null and p.substituto_codigo <> p.codigo
    and p.codigo ~ '^[A-Z0-9]{3,40}$' and p.substituto_codigo ~ '^[A-Z0-9]{3,40}$'
  order by fonte, p.codigo, p.substituto_codigo, modelo;

  -- 5. Nomes de produto no Bling (o que a loja já anota à mão): peças das OS e,
  --    desde 17/12, TODOS os produtos cadastrados (tabela bling_produtos_nomes).
  with itens as (
    select distinct regexp_replace(upper(codigo), '[^A-Z0-9]', '', 'g') cod, codigo, nome
    from (
      select codigo, nome from public.os_bling_itens
      where tipo = 'peca' and codigo is not null and nome is not null
      union
      select codigo, nome from public.bling_produtos_nomes
      where codigo is not null and nome is not null
    ) t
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
grant execute on function public.recarregar_pecas_de_para() to service_role;
