-- Aba "Makita / Bling" (protótipo aprovado por Marcus em 14/12/2026).
-- Consulta de preço e estoque Makita: três planilhas enviadas pelo gestor
-- (saldo de estoque, máquinas e acessórios, peças). Cada envio TROCA a
-- tabela inteira daquele tipo. O saldo do Bling NÃO fica aqui: é lido ao
-- vivo na API do Bling (somente leitura) na hora da consulta.
--
-- Como o envio funciona (tudo pelo navegador do gestor, com o login dele):
--   1. makita_novo_lote(tipo, arquivo, vigência, linhas) cria um lote "carregando";
--   2. o navegador grava as linhas em partes (insert em makita_itens/makita_estoque);
--   3. makita_ativar_lote(lote) confere a contagem e troca: o novo vira "ativo"
--      e o anterior vira "substituido" (a consulta já usa o novo);
--   4. makita_limpar_antigos() apaga, em partes, as linhas dos lotes velhos.
-- Se o envio cair no meio, o lote fica "carregando" e a consulta continua
-- com a tabela anterior.
--
-- Quem vê: todo usuário ativo (Marcus e vendedores). Quem envia: só gestor.
--
-- Desfazer:
--   drop function if exists public.makita_conferir(text[]);
--   drop function if exists public.makita_buscar(text, text, boolean, integer);
--   drop function if exists public.makita_limpar_antigos();
--   drop function if exists public.makita_ativar_lote(uuid);
--   drop function if exists public.makita_novo_lote(text, text, text, integer);
--   drop table if exists public.makita_estoque;
--   drop table if exists public.makita_itens;
--   drop table if exists public.makita_lotes;

create table public.makita_lotes (
  id           uuid primary key default gen_random_uuid(),
  tipo         text not null check (tipo in ('estoque', 'maquinas', 'pecas')),
  arquivo      text not null check (char_length(arquivo) between 1 and 200),
  vigencia     text not null default '' check (char_length(vigencia) <= 60),
  linhas       integer not null check (linhas between 1 and 200000),
  situacao     text not null default 'carregando' check (situacao in ('carregando', 'ativo', 'substituido')),
  enviado_por  uuid not null references public.usuarios (id),
  criado_em    timestamptz not null default now(),
  ativado_em   timestamptz
);
comment on table public.makita_lotes is 'Envios das planilhas Makita. Um lote ativo por tipo; o envio novo substitui o anterior inteiro.';
create unique index makita_lotes_um_ativo on public.makita_lotes (tipo) where situacao = 'ativo';

-- Máquinas, acessórios e peças (das planilhas de máquinas/acessórios e de peças).
create table public.makita_itens (
  lote_id          uuid not null references public.makita_lotes (id) on delete cascade,
  codigo           text not null check (char_length(codigo) between 1 and 60),
  chave            text not null check (char_length(chave) <= 60),
  fam              text not null default '' check (char_length(fam) <= 10),
  descricao        text not null default '' check (char_length(descricao) <= 300),
  modelo           text not null default '' check (char_length(modelo) <= 80),
  grupo            text not null default '' check (char_length(grupo) <= 150),
  aplicacao        text[] not null default '{}',
  status           text not null default '' check (char_length(status) <= 60),
  ncm              text not null default '' check (char_length(ncm) <= 20),
  ipi              numeric(7, 2) not null default 0,
  st               numeric(7, 2) not null default 0,
  preco            numeric(12, 2) not null default 0,
  desconto_avista  numeric(5, 2) not null default 0,
  desc_promo       numeric(7, 2) not null default 0,
  preco_promo      numeric(12, 2),
  alternativo      text not null default '' check (char_length(alternativo) <= 60),
  busca            text not null default '' check (char_length(busca) <= 2000),
  primary key (lote_id, codigo)
);
comment on table public.makita_itens is 'Tabela de preços Makita. preco = à vista antecipado com impostos (4% máquinas/acessórios; 2,5% peças, que não têm coluna de 4%).';
create index makita_itens_chave on public.makita_itens (chave);

-- Saldo de estoque da Makita (planilha semanal).
create table public.makita_estoque (
  lote_id      uuid not null references public.makita_lotes (id) on delete cascade,
  codigo       text not null check (char_length(codigo) between 1 and 60),
  chave        text not null check (char_length(chave) <= 60),
  descricao    text not null default '' check (char_length(descricao) <= 300),
  localizacao  text not null default '' check (char_length(localizacao) <= 40),
  armazem      text not null default '' check (char_length(armazem) <= 20),
  saldo        numeric(12, 2) not null default 0,
  busca        text not null default '' check (char_length(busca) <= 600),
  primary key (lote_id, codigo)
);
comment on table public.makita_estoque is 'Saldo de estoque da Makita por código, com localização e armazém.';
create index makita_estoque_chave on public.makita_estoque (chave);

-- ---------- segurança ----------
alter table public.makita_lotes enable row level security;
alter table public.makita_itens enable row level security;
alter table public.makita_estoque enable row level security;
revoke all on public.makita_lotes, public.makita_itens, public.makita_estoque from anon, authenticated, public;
grant select on public.makita_lotes, public.makita_itens, public.makita_estoque to authenticated;
grant insert on public.makita_itens, public.makita_estoque to authenticated;
grant all on public.makita_lotes, public.makita_itens, public.makita_estoque to service_role;

create policy "usuario ativo le lotes makita" on public.makita_lotes for select to authenticated
  using ((select public.eh_usuario_ativo()));
create policy "usuario ativo le itens makita" on public.makita_itens for select to authenticated
  using ((select public.eh_usuario_ativo()));
create policy "usuario ativo le estoque makita" on public.makita_estoque for select to authenticated
  using ((select public.eh_usuario_ativo()));
-- Gravar linhas: só gestor, só no lote que ele mesmo abriu e que ainda está carregando.
create policy "gestor grava itens no lote carregando" on public.makita_itens for insert to authenticated
  with check (
    (select public.eh_gestor())
    and exists (select 1 from public.makita_lotes l
                where l.id = lote_id and l.situacao = 'carregando' and l.tipo in ('maquinas', 'pecas')
                  and l.enviado_por = (select auth.uid()))
  );
create policy "gestor grava estoque no lote carregando" on public.makita_estoque for insert to authenticated
  with check (
    (select public.eh_gestor())
    and exists (select 1 from public.makita_lotes l
                where l.id = lote_id and l.situacao = 'carregando' and l.tipo = 'estoque'
                  and l.enviado_por = (select auth.uid()))
  );

-- ---------- envio ----------
create or replace function public.makita_novo_lote(p_tipo text, p_arquivo text, p_vigencia text, p_linhas integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.eh_gestor() then
    raise exception 'Só o gestor envia as planilhas da Makita';
  end if;
  -- Envio anterior que caiu no meio: descarta.
  update public.makita_lotes set situacao = 'substituido'
   where tipo = p_tipo and situacao = 'carregando';
  insert into public.makita_lotes (tipo, arquivo, vigencia, linhas, enviado_por)
  values (p_tipo, left(btrim(coalesce(p_arquivo, '')), 200), left(btrim(coalesce(p_vigencia, '')), 60), p_linhas, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.makita_ativar_lote(p_lote uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lote public.makita_lotes;
  v_qtd integer;
begin
  if not public.eh_gestor() then
    raise exception 'Só o gestor envia as planilhas da Makita';
  end if;
  select * into v_lote from public.makita_lotes where id = p_lote for update;
  if v_lote.id is null or v_lote.situacao <> 'carregando' then
    raise exception 'Envio não encontrado ou já concluído';
  end if;
  if v_lote.tipo = 'estoque' then
    select count(*) into v_qtd from public.makita_estoque where lote_id = p_lote;
  else
    select count(*) into v_qtd from public.makita_itens where lote_id = p_lote;
  end if;
  if v_qtd <> v_lote.linhas then
    raise exception 'Chegaram % de % linhas. Envie a planilha de novo.', v_qtd, v_lote.linhas;
  end if;
  update public.makita_lotes set situacao = 'substituido' where tipo = v_lote.tipo and situacao = 'ativo';
  update public.makita_lotes set situacao = 'ativo', ativado_em = now() where id = p_lote;
  return v_qtd;
end;
$$;

-- Apaga até 20 mil linhas de lotes substituídos por chamada; devolve quantas apagou.
create or replace function public.makita_limpar_antigos()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer := 0;
  v_m integer;
begin
  if not public.eh_gestor() then
    raise exception 'Só o gestor envia as planilhas da Makita';
  end if;
  delete from public.makita_itens
   where ctid in (select i.ctid from public.makita_itens i
                  join public.makita_lotes l on l.id = i.lote_id
                  where l.situacao = 'substituido' limit 20000);
  get diagnostics v_n = row_count;
  if v_n < 20000 then
    delete from public.makita_estoque
     where ctid in (select e.ctid from public.makita_estoque e
                    join public.makita_lotes l on l.id = e.lote_id
                    where l.situacao = 'substituido' limit 20000 - v_n);
    get diagnostics v_m = row_count;
    v_n := v_n + v_m;
  end if;
  if v_n = 0 then
    -- Nada mais pendurado: some com os registros dos lotes velhos (fica o histórico dos 10 últimos por tipo).
    delete from public.makita_lotes l
     where l.situacao = 'substituido'
       and l.id not in (select x.id from public.makita_lotes x where x.tipo = l.tipo order by x.criado_em desc limit 10);
  end if;
  return v_n;
end;
$$;

-- ---------- consulta ----------
-- Busca única por código, modelo, descrição ou part number. Junta, por
-- código: preço (máquinas/acessórios têm preferência sobre a tabela de
-- peças), "serve em" (aplicação, da tabela de peças) e saldo Makita.
-- p_fam: '' (tudo), 'MAQ', 'ACE' ou 'PEC'. Devolve no máximo p_limite
-- linhas, mais o total encontrado em cada uma.
create or replace function public.makita_buscar(p_q text, p_fam text default '', p_so_estoque boolean default false, p_limite integer default 80)
returns table (
  codigo text, fam text, descricao text, modelo text, grupo text, aplicacao text[], status text,
  ncm text, ipi numeric, st numeric, preco numeric, desconto_avista numeric, desc_promo numeric, preco_promo numeric,
  tabela text, mk_saldo numeric, mk_local text, mk_armazem text, total bigint, pontos integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_norm text := btrim(regexp_replace(lower(extensions.unaccent(coalesce(p_q, ''))), '\s+', ' ', 'g'));
  v_toks text[];
  v_chave text := regexp_replace(upper(coalesce(p_q, '')), '[^A-Z0-9]', '', 'g');
  v_tchaves text[];
  v_lm uuid := (select id from public.makita_lotes where tipo = 'maquinas' and situacao = 'ativo');
  v_lp uuid := (select id from public.makita_lotes where tipo = 'pecas' and situacao = 'ativo');
  v_le uuid := (select id from public.makita_lotes where tipo = 'estoque' and situacao = 'ativo');
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Sem acesso';
  end if;
  if char_length(v_norm) < 2 then
    return;
  end if;
  v_toks := array(select t from unnest(string_to_array(v_norm, ' ')) t where t <> '');
  v_tchaves := array(select regexp_replace(upper(t), '[^A-Z0-9]', '', 'g') from unnest(v_toks) t);
  return query
  with achados as (
    select i.chave, i.lote_id = v_lm as de_maquinas
      from public.makita_itens i
     where i.lote_id in (v_lm, v_lp)
       and not exists (select 1 from unnest(v_toks) t
                       where strpos(i.busca, t) = 0
                         and strpos(i.busca, regexp_replace(t, '[^a-z0-9]', '', 'g')) = 0)
    union all
    select e.chave, false
      from public.makita_estoque e
     where e.lote_id = v_le
       and not exists (select 1 from unnest(v_toks) t
                       where strpos(e.busca, t) = 0
                         and strpos(e.busca, regexp_replace(t, '[^a-z0-9]', '', 'g')) = 0)
  ),
  chaves as (select a.chave from achados a group by a.chave),
  linhas as (
    select c.chave,
           m.codigo as m_codigo, p.codigo as p_codigo, e.codigo as e_codigo,
           coalesce(m.fam, p.fam, '') as fam,
           coalesce(nullif(m.descricao, ''), nullif(p.descricao, ''), e.descricao, '') as descricao,
           coalesce(m.modelo, '') as modelo,
           coalesce(nullif(m.grupo, ''), p.grupo, '') as grupo,
           coalesce(p.aplicacao, '{}') as aplicacao,
           coalesce(nullif(p.status, ''), m.status, '') as status,
           coalesce(m.ncm, p.ncm, '') as ncm,
           coalesce(m.ipi, p.ipi) as ipi, coalesce(m.st, p.st) as st,
           coalesce(m.preco, p.preco) as preco,
           coalesce(m.desconto_avista, p.desconto_avista) as desconto_avista,
           coalesce(m.desc_promo, p.desc_promo) as desc_promo,
           case when m.chave is not null then m.preco_promo else p.preco_promo end as preco_promo,
           case when m.chave is not null then 'maquinas' when p.chave is not null then 'pecas' else 'estoque' end as tabela,
           coalesce(e.saldo, 0) as mk_saldo, coalesce(e.localizacao, '') as mk_local, coalesce(e.armazem, '') as mk_armazem
      from chaves c
      left join public.makita_itens m on m.lote_id = v_lm and m.chave = c.chave
      left join public.makita_itens p on p.lote_id = v_lp and p.chave = c.chave
      left join public.makita_estoque e on e.lote_id = v_le and e.chave = c.chave
  ),
  filtradas as (
    select l.*,
           (case when l.chave = v_chave then 100 when v_chave <> '' and l.chave like v_chave || '%' then 50 else 0 end
            + case when l.aplicacao && v_tchaves then 40 else 0 end
            + case when regexp_replace(upper(l.modelo), '[^A-Z0-9]', '', 'g') = any (v_tchaves) then 40 else 0 end
            + case when l.fam = 'MAQ' then 5 else 0 end)::integer as pontos
      from linhas l
     where (coalesce(p_fam, '') = '' or l.fam = p_fam)
       and (not p_so_estoque or l.mk_saldo > 0)
  )
  select coalesce(f.m_codigo, f.p_codigo, f.e_codigo), f.fam, f.descricao, f.modelo, f.grupo, f.aplicacao, f.status,
         f.ncm, f.ipi, f.st, f.preco, f.desconto_avista, f.desc_promo, f.preco_promo,
         f.tabela, f.mk_saldo, f.mk_local, f.mk_armazem, count(*) over (), f.pontos
    from filtradas f
   order by f.pontos desc, f.mk_saldo desc, 1
   limit greatest(1, least(coalesce(p_limite, 80), 500));
end;
$$;

-- Conferência de uma lista de códigos ("Várias peças de uma vez"): uma
-- linha por código encontrado (pela chave, sem traços nem espaços).
create or replace function public.makita_conferir(p_codigos text[])
returns table (
  chave text, codigo text, fam text, descricao text, aplicacao text[], status text, preco numeric,
  desconto_avista numeric, preco_promo numeric, desc_promo numeric, tabela text, mk_saldo numeric, mk_local text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lm uuid := (select id from public.makita_lotes where tipo = 'maquinas' and situacao = 'ativo');
  v_lp uuid := (select id from public.makita_lotes where tipo = 'pecas' and situacao = 'ativo');
  v_le uuid := (select id from public.makita_lotes where tipo = 'estoque' and situacao = 'ativo');
begin
  if not public.eh_usuario_ativo() then
    raise exception 'Sem acesso';
  end if;
  return query
  with c as (
    select distinct regexp_replace(upper(x), '[^A-Z0-9]', '', 'g') as chave
      from unnest(coalesce(p_codigos, '{}')) x
     limit 1000
  )
  select c.chave, coalesce(m.codigo, p.codigo, e.codigo), coalesce(m.fam, p.fam, ''),
         coalesce(nullif(m.descricao, ''), nullif(p.descricao, ''), e.descricao, ''),
         coalesce(p.aplicacao, '{}'), coalesce(nullif(p.status, ''), m.status, ''),
         coalesce(m.preco, p.preco), coalesce(m.desconto_avista, p.desconto_avista),
         case when m.chave is not null then m.preco_promo else p.preco_promo end,
         coalesce(m.desc_promo, p.desc_promo),
         case when m.chave is not null then 'maquinas' when p.chave is not null then 'pecas' else 'estoque' end,
         coalesce(e.saldo, 0), coalesce(e.localizacao, '')
    from c
    left join public.makita_itens m on m.lote_id = v_lm and m.chave = c.chave
    left join public.makita_itens p on p.lote_id = v_lp and p.chave = c.chave
    left join public.makita_estoque e on e.lote_id = v_le and e.chave = c.chave
   where c.chave <> '' and coalesce(m.codigo, p.codigo, e.codigo) is not null;
end;
$$;

revoke execute on function public.makita_novo_lote(text, text, text, integer) from public, anon;
revoke execute on function public.makita_ativar_lote(uuid) from public, anon;
revoke execute on function public.makita_limpar_antigos() from public, anon;
revoke execute on function public.makita_buscar(text, text, boolean, integer) from public, anon;
revoke execute on function public.makita_conferir(text[]) from public, anon;
grant execute on function public.makita_novo_lote(text, text, text, integer) to authenticated;
grant execute on function public.makita_ativar_lote(uuid) to authenticated;
grant execute on function public.makita_limpar_antigos() to authenticated;
grant execute on function public.makita_buscar(text, text, boolean, integer) to authenticated;
grant execute on function public.makita_conferir(text[]) to authenticated;
