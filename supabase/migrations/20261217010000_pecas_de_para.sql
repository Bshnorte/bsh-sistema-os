-- Tabela única de/para de códigos de peça (gestor, 17/12/2026: "a planilha de/para é
-- muito importante... a IA tem que ter acesso até para recomendar para os técnicos e
-- para o consultor"). Junta, sem digitar nada, as fontes que já estão no banco:
--
--   fonte            de onde vem                                         tipo
--   telecontrol      relatório De-Para do portal Telecontrol Makita       substituido
--                    (documento 'makita-tc-depara', 7.482 linhas)        (ida e volta = equivalente)
--   planilha_makita  planilha de peças Makita ativa, coluna ALTERNATIVO  substituido (Descontinuado)
--                                                                        equivalente (Em linha)
--   vista_bosch      vista explodida Bosch (substituto do site)          substituido
--   vista_makita     vista explodida Makita (geração antiga * → nova)    substituido, vale só no modelo
--   bling_nome       nome do produto no Bling: "COD.ANTIGO X"            substituido
--                    código entre parênteses no nome                     relacionado (a confirmar)
--
-- A tabela é RECONSTRUÍDA inteira por public.recarregar_pecas_de_para() (botão do gestor
-- na Biblioteca técnica, ou rodar no SQL). Nada aqui grava no Bling.
-- O sistema segue a cadeia (A→B, depois B→C) e mostra sempre o último código; quem faz
-- isso é src/lib/de-para.ts, com prioridade telecontrol > planilha > vista Bosch >
-- Bling > vista Makita.
--
-- Quem lê: todo usuário ativo. Quem grava: só o servidor (service_role).
--
-- Desfazer:
--   drop function if exists public.recarregar_pecas_de_para();
--   drop table if exists public.pecas_de_para;

create table public.pecas_de_para (
  id                bigint generated always as identity primary key,
  fonte             text not null check (fonte in ('telecontrol', 'planilha_makita', 'vista_bosch', 'vista_makita', 'bling_nome')),
  tipo              text not null check (tipo in ('substituido', 'equivalente', 'relacionado')),
  fabricante        text,
  antigo            text not null check (antigo ~ '^[A-Z0-9]{3,40}$'),
  antigo_texto      text,
  novo              text not null check (novo ~ '^[A-Z0-9]{3,40}$'),
  novo_texto        text,
  descricao_antiga  text,
  descricao_nova    text,
  modelo            text,
  atualizado_em     timestamptz not null default now(),
  check (antigo <> novo)
);
create index pecas_de_para_antigo on public.pecas_de_para (antigo);
create index pecas_de_para_novo on public.pecas_de_para (novo);
comment on table public.pecas_de_para is 'De/para de códigos de peça (antigo → novo) de todas as fontes. Reconstruída por recarregar_pecas_de_para().';

alter table public.pecas_de_para enable row level security;
revoke all on public.pecas_de_para from anon, authenticated, public;
grant select on public.pecas_de_para to authenticated;
grant all on public.pecas_de_para to service_role;
create policy "usuario ativo le de para" on public.pecas_de_para for select to authenticated
  using ((select public.eh_usuario_ativo()));

create function public.recarregar_pecas_de_para()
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
grant execute on function public.recarregar_pecas_de_para() to service_role;

select public.recarregar_pecas_de_para();
