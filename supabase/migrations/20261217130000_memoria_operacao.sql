-- Fase 0 da IA gerencial: gravar a memória da operação
-- (proposta "IA gerencial: acompanhamento do ciclo da OS" v0.1; autorizada pelo gestor em 17/12/2026).
--
-- Até aqui o sistema guardava só a mudança de SITUAÇÃO das OS (os_bling_situacoes, desde 11/12).
-- Valor, desconto, peças, data combinada e observações internas eram sobrescritos a cada leitura
-- do Bling, sem histórico, e o Bling não guarda esse histórico. Esta migração passa a gravar:
--
--   A. escritas_bling       = diário de tudo que o NOSSO sistema escreve no Bling (para saber,
--                             depois, se uma mudança veio do sistema ou foi feita direto no Bling);
--   B. os_bling_mudancas    = livro de mudanças: a cada leitura, só o campo que mudou (antes/depois);
--      os_bling_situacoes   ganha escrita_id (mudança de situação feita pelo sistema);
--   C. os_fotos_hora        = foto de hora em hora por situação (quantas OS, quanto R$, a mais antiga,
--                             quantas entraram e saíram na hora);
--   D. os_fotos_dia         = foto diária (21h Manaus) de cada OS aberta.
--
-- Nada muda no Bling, nenhuma tela muda, nenhuma mensagem é enviada. Só o servidor lê.
-- Sem IA. Volume estimado: 70 a 100 MB por ano.
--
-- Limites conhecidos:
--   * a hora gravada é a hora em que o sistema VIU a mudança (situação até ~5 min depois; valores e
--     observações das OS abertas até ~45 min, conforme o rodízio da releitura);
--   * "sistema" = houve escrita do sistema nessa OS nos 60 min anteriores; uma mudança feita à mão no
--     Bling dentro dessa janela também aparece como "sistema";
--   * campos que vêm do detalhe completo (desconto, vendedor, parcelas...) só são comparados quando a
--     leitura anterior e a nova trouxeram o detalhe (coluna bruto).
--
-- Desfazer:
--   select cron.unschedule('foto-hora-os') ; select cron.unschedule('foto-dia-os');
--   drop trigger if exists os_bling_anotar_mudancas on public.os_bling;
--   drop function if exists public.anotar_mudancas_os_bling();
--   drop function if exists public.tirar_foto_hora_os(); drop function if exists public.tirar_foto_dia_os();
--   drop function if exists public.resumo_os_bling(public.os_bling);
--   drop function if exists public.marcas_obs_internas(text);
--   drop function if exists public.escrita_recente_bling(bigint, boolean);
--   alter table public.os_bling_situacoes drop column if exists escrita_id;
--   drop table if exists public.os_fotos_dia, public.os_fotos_hora, public.os_bling_mudancas, public.escritas_bling;
--   (e recriar public.anotar_situacao_os_bling() como em 20261211010000_historico_situacoes_os.sql)

-- ───────────────────────── A. Diário das escritas no Bling ─────────────────────────

create table public.escritas_bling (
  id        bigint generated always as identity primary key,
  bling_id  bigint,                 -- OS do Bling (quando a escrita é numa OS)
  metodo    text not null,
  caminho   text not null,
  status    int,
  em        timestamptz not null default now()
);
create index escritas_bling_os on public.escritas_bling (bling_id, em desc);
comment on table public.escritas_bling is 'Tudo que o sistema escreveu no Bling (método, caminho, hora). Gravada pelo servidor; serve para separar mudança do sistema de mudança feita direto no Bling.';
alter table public.escritas_bling enable row level security;
revoke all on public.escritas_bling from anon, authenticated, public;
grant select, insert on public.escritas_bling to service_role;

-- Escrita do sistema nessa OS nos últimos 60 min (só_situacao = só as que mudam situação).
create or replace function public.escrita_recente_bling(p_bling_id bigint, p_so_situacao boolean)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.escritas_bling e
   where e.bling_id = p_bling_id
     and e.em > now() - interval '60 minutes'
     and (not p_so_situacao or e.caminho like '%/situacoes/%' or e.metodo = 'POST')
   order by e.em desc
   limit 1
$$;
revoke execute on function public.escrita_recente_bling(bigint, boolean) from public, anon, authenticated;

-- ───────────────────────── B. Livro de mudanças ─────────────────────────

create table public.os_bling_mudancas (
  id          bigint generated always as identity primary key,
  bling_id    bigint not null references public.os_bling (bling_id) on delete cascade,
  campo       text not null,
  antes       text,
  depois      text,
  visto_em    timestamptz not null default now(),
  origem      text not null check (origem in ('bling', 'sistema')),
  escrita_id  bigint references public.escritas_bling (id) on delete set null
);
create index os_bling_mudancas_os on public.os_bling_mudancas (bling_id, visto_em desc);
create index os_bling_mudancas_quando on public.os_bling_mudancas (visto_em desc);
comment on table public.os_bling_mudancas is 'Livro de mudanças das OS do Bling: só o campo que mudou, antes e depois, quando o sistema viu e se veio do sistema ou direto do Bling. Gravada só pelo banco (gatilho em os_bling). Nunca alterada.';
alter table public.os_bling_mudancas enable row level security;
revoke all on public.os_bling_mudancas from anon, authenticated, public;
grant select on public.os_bling_mudancas to service_role;

alter table public.os_bling_situacoes add column escrita_id bigint references public.escritas_bling (id) on delete set null;
comment on column public.os_bling_situacoes.escrita_id is 'Preenchido quando o próprio sistema mudou a situação no Bling (até 60 min antes). Vazio = mudada direto no Bling (ou antes de 17/12/2026).';

-- Linhas-marca das observações internas: {"PAGAMENTO": "PAGAMENTO: PAGO", "REVISAO IA": "...", ...}
create or replace function public.marcas_obs_internas(p_obs text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(k, l), '{}'::jsonb)
  from (
    select distinct on (k) k, l
    from (
      select upper(translate(m[1], 'ÃãÁáÇç', 'AaAaCc')) as k, btrim(replace(linha, chr(13), '')) as l
      from regexp_split_to_table(coalesce(p_obs, ''), E'\n') as linha,
           regexp_matches(linha, '^\s*(PAGAMENTO|REVIS[ÃA]O IA|CONSERTO INVI[ÁA]VEL|GARANTIA NEGADA|GARANTIA DA LOJA|WHATSAPP|LISTA DE EXCE[ÇC][ÃA]O)', 'i') as m
    ) x
    order by k, l
  ) y
$$;

-- Os campos acompanhados de uma OS, como texto (mesmo formato antes e depois).
create or replace function public.resumo_os_bling(o public.os_bling)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with b as (select o.bruto as j)
  select jsonb_strip_nulls(
    jsonb_build_object(
      'total',          o.total::text,
      'data_prevista',  o.data_prevista::text,
      'data_conclusao', o.data_conclusao::text,
      'pecas',          (select string_agg(coalesce(nullif(i->>'codigo', ''), i->>'nome') || ' x' || coalesce(i->>'quantidade', '1') || ' R$' || coalesce(i->>'valor', '?'), '; ' order by coalesce(nullif(i->>'codigo', ''), i->>'nome'), i->>'valor')
                          from jsonb_array_elements(coalesce(o.pecas, '[]'::jsonb)) i),
      'servicos',       (select string_agg(coalesce(nullif(i->>'codigo', ''), i->>'nome') || ' x' || coalesce(i->>'quantidade', '1') || ' R$' || coalesce(i->>'valor', '?'), '; ' order by coalesce(nullif(i->>'codigo', ''), i->>'nome'), i->>'valor')
                          from jsonb_array_elements(coalesce(o.servicos, '[]'::jsonb)) i)
    )
    || case when (select j from b) is null then '{}'::jsonb else jsonb_build_object(
      'desconto',       (select (j->'desconto'->>'valor') || case when j->'desconto'->>'unidade' = 'PERCENTUAL' then '%' else '' end from b),
      'total_pecas',    (select j->>'totalPecas' from b),
      'total_servicos', (select j->>'totalServicos' from b),
      'vendedor_id',    (select nullif(nullif(j->'vendedor'->>'id', ''), '0') from b),
      'tecnico',        (select nullif(j->>'tecnico', '') from b),
      'data_saida',     (select nullif(j->>'dataSaida', '0000-00-00') from b),
      'parcelas',       (select (select sum((p->>'valor')::numeric)::text from jsonb_array_elements(coalesce(j->'parcelas', '[]'::jsonb)) p) from b)
    ) end
  )
  || (select coalesce(jsonb_object_agg('obs:' || key, value), '{}'::jsonb) from jsonb_each(public.marcas_obs_internas(o.observacoes_internas)))
$$;

create or replace function public.anotar_mudancas_os_bling()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  a jsonb := public.resumo_os_bling(old);
  n jsonb := public.resumo_os_bling(new);
  k text;
  esc bigint;
  campos_bruto constant text[] := array['desconto', 'total_pecas', 'total_servicos', 'vendedor_id', 'tecnico', 'data_saida', 'parcelas'];
begin
  if a = n then
    return null;
  end if;
  esc := public.escrita_recente_bling(new.bling_id, false);
  for k in select distinct x from (select jsonb_object_keys(a) x union select jsonb_object_keys(n)) t loop
    -- Campos do detalhe completo: só compara se as duas leituras trouxeram o detalhe.
    if k = any (campos_bruto) and (old.bruto is null or new.bruto is null) then
      continue;
    end if;
    -- Observações internas: idem (a leitura curta não traz as observações).
    if k like 'obs:%' and (old.bruto is null or new.bruto is null) then
      continue;
    end if;
    if (a -> k) is distinct from (n -> k) then
      insert into public.os_bling_mudancas (bling_id, campo, antes, depois, origem, escrita_id)
      values (new.bling_id, k, a ->> k, n ->> k, case when esc is null then 'bling' else 'sistema' end, esc);
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function public.anotar_mudancas_os_bling() from public, anon, authenticated;

create trigger os_bling_anotar_mudancas
  after update on public.os_bling
  for each row execute function public.anotar_mudancas_os_bling();

-- Situação: mesma regra de antes, agora marcando quando foi o próprio sistema que mudou.
create or replace function public.anotar_situacao_os_bling()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.situacao_id is not null then
      insert into public.os_bling_situacoes (bling_id, situacao_id, situacao_nome, origem, escrita_id)
      values (new.bling_id, new.situacao_id, new.situacao_nome, 'nova', public.escrita_recente_bling(new.bling_id, true));
    end if;
  elsif new.situacao_id is distinct from old.situacao_id then
    insert into public.os_bling_situacoes (bling_id, situacao_anterior_id, situacao_anterior_nome, situacao_id, situacao_nome, origem, escrita_id)
    values (new.bling_id, old.situacao_id, old.situacao_nome, new.situacao_id, new.situacao_nome, 'mudanca', public.escrita_recente_bling(new.bling_id, true));
  end if;
  return null;
end;
$$;
revoke execute on function public.anotar_situacao_os_bling() from public, anon, authenticated;

-- ───────────────────────── C e D. Fotos ─────────────────────────
-- Situações finais = SITUACOES_FINAIS em src/lib/bling-situacoes.ts (as mesmas da migração de 11/12).

create table public.os_fotos_hora (
  foto_em        timestamptz not null,
  situacao_id    bigint not null,
  situacao_nome  text,
  qtd            int,              -- OS nessa situação agora (vazio nas situações finais)
  valor          numeric(14, 2),   -- soma do total dessas OS
  mais_antiga    timestamptz,      -- desde quando está nela a OS mais antiga (pelo histórico de situações)
  entraram       int not null default 0,  -- mudanças PARA esta situação na última hora
  sairam         int not null default 0,  -- mudanças A PARTIR desta situação na última hora
  primary key (foto_em, situacao_id)
);
comment on table public.os_fotos_hora is 'Foto de hora em hora das filas, por situação do Bling. Gravada pelo banco (pg_cron). A estação de cada situação é calculada na leitura (mapa versionado).';
alter table public.os_fotos_hora enable row level security;
revoke all on public.os_fotos_hora from anon, authenticated, public;
grant select on public.os_fotos_hora to service_role;

create table public.os_fotos_dia (
  dia              date not null,     -- dia em Manaus
  bling_id         bigint not null,
  numero           text,
  situacao_id      bigint,
  situacao_nome    text,
  situacao_desde   timestamptz,       -- última vez que o sistema viu a OS entrar nessa situação
  data_entrada     date,
  data_prevista    date,
  data_conclusao   date,
  total            numeric(12, 2),
  desconto         text,
  vendedor_id      bigint,
  contato_bling_id bigint,
  pagamento        text,              -- linha "PAGAMENTO:" das observações internas, se houver
  primary key (dia, bling_id)
);
create index os_fotos_dia_os on public.os_fotos_dia (bling_id, dia desc);
comment on table public.os_fotos_dia is 'Foto diária (21h Manaus) de cada OS aberta: máquina do tempo e antes/depois. Gravada pelo banco (pg_cron).';
alter table public.os_fotos_dia enable row level security;
revoke all on public.os_fotos_dia from anon, authenticated, public;
grant select on public.os_fotos_dia to service_role;

create or replace function public.tirar_foto_hora_os()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  agora timestamptz := date_trunc('hour', now());
  finais constant bigint[] := array[641, 656, 44931, 48153, 56829, 45554, 800240]::bigint[];
  n int;
begin
  insert into public.os_fotos_hora (foto_em, situacao_id, situacao_nome, qtd, valor, mais_antiga, entraram, sairam)
  select agora, s.situacao_id, max(s.situacao_nome),
         sum(s.qtd)::int, sum(s.valor), min(s.mais_antiga),
         sum(s.entraram)::int, sum(s.sairam)::int
  from (
    -- OS abertas por situação
    select o.situacao_id, o.situacao_nome, count(*) as qtd, sum(coalesce(o.total, 0)) as valor,
           min((select max(h.visto_em) from public.os_bling_situacoes h where h.bling_id = o.bling_id and h.situacao_id = o.situacao_id)) as mais_antiga,
           0 as entraram, 0 as sairam
    from public.os_bling o
    where o.situacao_id is not null and not (o.situacao_id = any (finais))
    group by o.situacao_id, o.situacao_nome
    union all
    -- Entradas na última hora
    select h.situacao_id, h.situacao_nome, null, null, null, count(*), 0
    from public.os_bling_situacoes h
    where h.origem in ('mudanca', 'nova') and h.visto_em >= agora - interval '1 hour' and h.visto_em < agora and h.situacao_id is not null
    group by h.situacao_id, h.situacao_nome
    union all
    -- Saídas na última hora
    select h.situacao_anterior_id, h.situacao_anterior_nome, null, null, null, 0, count(*)
    from public.os_bling_situacoes h
    where h.origem = 'mudanca' and h.visto_em >= agora - interval '1 hour' and h.visto_em < agora and h.situacao_anterior_id is not null
    group by h.situacao_anterior_id, h.situacao_anterior_nome
  ) s
  group by s.situacao_id
  on conflict (foto_em, situacao_id) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.tirar_foto_hora_os() from public, anon, authenticated;
grant execute on function public.tirar_foto_hora_os() to service_role;

create or replace function public.tirar_foto_dia_os()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  hoje date := (now() at time zone 'America/Manaus')::date;
  finais constant bigint[] := array[641, 656, 44931, 48153, 56829, 45554, 800240]::bigint[];
  n int;
begin
  insert into public.os_fotos_dia (dia, bling_id, numero, situacao_id, situacao_nome, situacao_desde, data_entrada, data_prevista,
                                   data_conclusao, total, desconto, vendedor_id, contato_bling_id, pagamento)
  select hoje, o.bling_id, o.numero, o.situacao_id, o.situacao_nome,
         (select max(h.visto_em) from public.os_bling_situacoes h where h.bling_id = o.bling_id and h.situacao_id = o.situacao_id),
         o.data, o.data_prevista, o.data_conclusao, o.total,
         public.resumo_os_bling(o) ->> 'desconto',
         nullif(o.bruto -> 'vendedor' ->> 'id', '')::bigint,
         o.contato_bling_id,
         public.marcas_obs_internas(o.observacoes_internas) ->> 'PAGAMENTO'
  from public.os_bling o
  where o.situacao_id is not null and not (o.situacao_id = any (finais))
  on conflict (dia, bling_id) do update
    set situacao_id = excluded.situacao_id, situacao_nome = excluded.situacao_nome, situacao_desde = excluded.situacao_desde,
        data_prevista = excluded.data_prevista, data_conclusao = excluded.data_conclusao, total = excluded.total,
        desconto = excluded.desconto, vendedor_id = excluded.vendedor_id, pagamento = excluded.pagamento;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.tirar_foto_dia_os() from public, anon, authenticated;
grant execute on function public.tirar_foto_dia_os() to service_role;

-- Agenda (pg_cron, horário UTC): foto de hora em hora no minuto 0; foto do dia às 01:00 UTC = 21h Manaus.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('foto-hora-os', '0 * * * *', 'select public.tirar_foto_hora_os()');
    perform cron.schedule('foto-dia-os', '0 1 * * *', 'select public.tirar_foto_dia_os()');
  end if;
end;
$$;

-- Primeiras fotos já agora.
select public.tirar_foto_hora_os();
select public.tirar_foto_dia_os();
