-- Otimização de estoque no PCP (gestor, 26/12/2026: "pode programar criar uma aba, otimização de estoque
-- no pcp, ali você vai atualizando com mapa de calor para criarmos um histórico").
-- O sistema lê o saldo dos produtos do Bling uma vez por dia; o que o saldo baixou é a saída do dia.
-- As localizações são lidas aos poucos. Os meses anteriores entram pelo relatório do Bling. NADA é gravado
-- no Bling: trocas de lugar são só sugestão na tela.
--
-- Tabelas novas, RLS ligado e SEM política: só o servidor lê e grava. Nada das tabelas atuais muda.
-- Pode rodar de novo.
--
-- Desfazer: drop function if exists public.giro_estoque(), public.gravar_foto_estoque(date, jsonb),
--   public.gravar_saidas_mes(date, jsonb), public.gravar_locais_estoque(jsonb);
--   drop table if exists public.estoque_arrumacao, public.estoque_mudancas, public.estoque_saidas,
--   public.estoque_fotos, public.estoque_pecas;

begin;

create table if not exists public.estoque_pecas (
  produto_id bigint primary key,
  codigo text not null default '',
  nome text not null default '',
  saldo numeric(14, 3) not null default 0,
  -- Localização como está escrita no Bling. Nula = ainda não lida; vazia = sem localização.
  local text,
  local_lido_em timestamptz,
  atualizada_em timestamptz not null default now()
);
create index if not exists estoque_pecas_codigo on public.estoque_pecas (codigo);
create index if not exists estoque_pecas_leitura on public.estoque_pecas (local_lido_em nulls first);
comment on table public.estoque_pecas is 'Cópia do saldo e da localização dos produtos do Bling, para o mapa de calor do estoque.';

create table if not exists public.estoque_saidas (
  -- Da foto diária: o dia. Do relatório do Bling: o primeiro dia do mês.
  dia date not null,
  codigo text not null check (codigo <> ''),
  quantidade numeric(14, 3) not null check (quantidade > 0),
  origem text not null check (origem in ('foto', 'relatorio')),
  primary key (dia, codigo, origem)
);
comment on table public.estoque_saidas is 'Unidades que saíram do estoque, por código. Foto = quanto o saldo do Bling baixou de uma leitura para a outra.';

create table if not exists public.estoque_fotos (
  dia date primary key,
  produtos int not null,
  saidas numeric(14, 3) not null,
  em timestamptz not null default now()
);
comment on table public.estoque_fotos is 'Uma linha por leitura diária do saldo do Bling. A primeira é só o ponto de partida.';

create table if not exists public.estoque_mudancas (
  id bigint generated always as identity primary key,
  produto_id bigint not null references public.estoque_pecas (produto_id) on delete cascade,
  codigo text not null,
  de text not null,
  para text not null,
  em timestamptz not null default now()
);
comment on table public.estoque_mudancas is 'Mudança de localização vista no Bling, para o mapa de um mês antigo mostrar o lugar da época.';

create table if not exists public.estoque_arrumacao (
  prateleira text primary key check (prateleira ~ '^([GH][1-7]|P[1-5]|L)$'),
  primeiro int not null check (primeiro between 1 and 999),
  ultimo int not null check (ultimo >= primeiro and ultimo - primeiro < 150),
  por_fileira int not null check (por_fileira between 1 and 30),
  por text not null default '',
  em timestamptz not null default now()
);
comment on table public.estoque_arrumacao is 'Como os potes ficam em cada prateleira, corrigido por quem confere. Sem linha = o desenho padrão.';

do $$
declare t text;
begin
  foreach t in array array['estoque_pecas', 'estoque_saidas', 'estoque_fotos', 'estoque_mudancas', 'estoque_arrumacao'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- Foto do dia: compara com o saldo anterior e troca tudo numa vez só. Uma por dia.
create or replace function public.gravar_foto_estoque(p_dia date, p_itens jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare v_saidas numeric := 0;
begin
  perform pg_advisory_xact_lock(hashtext('foto_estoque'));
  if exists (select 1 from public.estoque_fotos where dia >= p_dia) then return 'ja'; end if;
  if coalesce(jsonb_array_length(p_itens), 0) = 0 then raise exception 'foto vazia'; end if;
  create temp table if not exists foto_tmp (produto_id bigint primary key, codigo text, nome text, saldo numeric) on commit drop;
  delete from pg_temp.foto_tmp where true;
  insert into pg_temp.foto_tmp
    select distinct on (x.id) x.id, btrim(coalesce(x.codigo, '')), btrim(coalesce(x.nome, '')), coalesce(x.saldo, 0)
    from jsonb_to_recordset(p_itens) as x(id bigint, codigo text, nome text, saldo numeric) where x.id is not null order by x.id;
  insert into public.estoque_saidas (dia, codigo, quantidade, origem)
    select p_dia, f.codigo, sum(p.saldo - f.saldo), 'foto'
    from pg_temp.foto_tmp f join public.estoque_pecas p using (produto_id)
    where p.saldo > f.saldo and f.codigo <> '' group by f.codigo;
  select coalesce(sum(quantidade), 0) into v_saidas from public.estoque_saidas where dia = p_dia and origem = 'foto';
  insert into public.estoque_pecas as e (produto_id, codigo, nome, saldo, atualizada_em)
    select produto_id, codigo, nome, saldo, now() from pg_temp.foto_tmp
    on conflict (produto_id) do update set codigo = excluded.codigo, nome = excluded.nome, saldo = excluded.saldo, atualizada_em = now();
  insert into public.estoque_fotos (dia, produtos, saidas) select p_dia, count(*), v_saidas from pg_temp.foto_tmp;
  return 'ok';
end;
$$;

-- Mês vindo do relatório do Bling. Mandar de novo troca o mês; mês já coberto pela leitura diária é recusado.
create or replace function public.gravar_saidas_mes(p_mes date, p_itens jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare v_mes date := date_trunc('month', p_mes)::date; v_primeira date; n int;
begin
  perform pg_advisory_xact_lock(hashtext('foto_estoque'));
  select min(dia) into v_primeira from public.estoque_fotos;
  if v_primeira is not null and v_mes > date_trunc('month', v_primeira)::date then
    raise exception using errcode = 'P0001', message = 'MES_DA_FOTO';
  end if;
  if coalesce(jsonb_array_length(p_itens), 0) = 0 then raise exception 'mes vazio'; end if;
  delete from public.estoque_saidas where dia = v_mes and origem = 'relatorio';
  insert into public.estoque_saidas (dia, codigo, quantidade, origem)
    select v_mes, btrim(x.codigo), sum(x.quantidade), 'relatorio'
    from jsonb_to_recordset(p_itens) as x(codigo text, quantidade numeric)
    where btrim(coalesce(x.codigo, '')) <> '' and x.quantidade > 0 group by btrim(x.codigo);
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Localizações lidas: pelo produto (leitura do sistema) ou pelo código (relatório do Bling).
create or replace function public.gravar_locais_estoque(p_itens jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  create temp table if not exists local_tmp (produto_id bigint primary key, local text) on commit drop;
  delete from pg_temp.local_tmp where true;
  insert into pg_temp.local_tmp
    select distinct on (p.produto_id) p.produto_id, btrim(coalesce(x.local, ''))
    from jsonb_to_recordset(p_itens) as x(id bigint, codigo text, local text)
    join public.estoque_pecas p on p.produto_id = x.id or (x.id is null and p.codigo <> '' and p.codigo = btrim(x.codigo))
    order by p.produto_id;
  insert into public.estoque_mudancas (produto_id, codigo, de, para)
    select p.produto_id, p.codigo, p.local, t.local from pg_temp.local_tmp t join public.estoque_pecas p using (produto_id)
    where p.local is not null and p.local <> '' and p.local is distinct from t.local;
  update public.estoque_pecas p set local = t.local, local_lido_em = now() from pg_temp.local_tmp t where t.produto_id = p.produto_id;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Tudo o que a tela precisa, numa leitura só: peças com localização e as saídas delas por mês.
create or replace function public.giro_estoque()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with pecas as (
    select codigo, max(nome) nome, sum(saldo) saldo, (array_agg(local order by (saldo > 0) desc, produto_id))[1] as local
    from public.estoque_pecas where local <> '' and codigo <> '' group by codigo
  ), saidas as (
    select s.codigo, to_char(s.dia, 'YYYY-MM') mes, sum(s.quantidade) q
    from public.estoque_saidas s join pecas p using (codigo)
    where s.dia >= (date_trunc('month', now() at time zone 'America/Manaus') - interval '24 months')::date group by 1, 2
  )
  select jsonb_build_object(
    'pecas', coalesce((select jsonb_agg(jsonb_build_array(codigo, nome, local, saldo) order by codigo) from pecas), '[]'),
    'saidas', coalesce((select jsonb_agg(jsonb_build_array(codigo, mes, q)) from saidas), '[]'),
    'mudancas', coalesce((select jsonb_agg(jsonb_build_array(codigo, de, to_char(em at time zone 'America/Manaus', 'YYYY-MM')) order by em) from public.estoque_mudancas), '[]'),
    'arrumacao', coalesce((select jsonb_object_agg(prateleira, jsonb_build_array(primeiro, ultimo, por_fileira)) from public.estoque_arrumacao), '{}'),
    'primeiraFoto', (select min(dia) from public.estoque_fotos),
    'ultimaFoto', (select max(dia) from public.estoque_fotos),
    'produtos', (select count(*) from public.estoque_pecas),
    'semLer', (select count(*) from public.estoque_pecas where local is null)
  );
$$;

revoke execute on function public.gravar_foto_estoque(date, jsonb), public.gravar_saidas_mes(date, jsonb), public.gravar_locais_estoque(jsonb), public.giro_estoque() from public, anon, authenticated;
grant execute on function public.gravar_foto_estoque(date, jsonb), public.gravar_saidas_mes(date, jsonb), public.gravar_locais_estoque(jsonb), public.giro_estoque() to service_role;

commit;
