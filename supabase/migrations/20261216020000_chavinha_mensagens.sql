-- Chavinha, pedaço 1: comunicação interna da loja (gestor, 16/12/2026).
-- O mascote da BSH Norte se chama Chavinha e fica no canto de todas as telas.
-- Sem IA, sem custo de API, nada vai para o Bling, nenhuma mensagem a cliente.
--
-- * setores: destinos por função (Gestor, Vendas, Oficina, Peças, Entrega). O gestor
--   cria, renomeia e desliga; cada pessoa pode estar em vários setores.
-- * chavinha_mensagens: aviso ou pergunta para uma PESSOA ou um SETOR, com nível
--   normal, urgente ou crítico, e ligação opcional com uma OS do Bling (número) ou
--   um atendimento do sistema. Respostas ficam no mesmo fio (fio_id).
--   Toda mensagem PRECISA de resposta do destinatário (um toque basta: "Recebi",
--   "Feito"...). A primeira resposta fica gravada na mensagem (quem e quando).
--   "Resolvido" também fica na mensagem.
-- * chavinha_lidas: o que cada pessoa já leu (contador do mascote).
-- * Sem resposta = PENDENTE. Crítico trava a tela do destinatário até responder;
--   normal e urgente ficam lembrando a cada X minutos. Crítico sem resposta em
--   X minutos e normal/urgente sem resposta em Y minutos aparecem também para os
--   gestores (parametros_loja.chavinha; o gestor muda na tela Usuários).
--
-- Quem vê o quê (RLS): cada pessoa vê o que escreveu, o que foi para ela e o que foi
-- para os setores dela (com as respostas). O gestor vê tudo. Ninguém grava direto
-- nas tabelas: só pelas funções abaixo, que conferem tudo. Ninguém apaga mensagem.
--
-- Desfazer:
--   do $$ begin
--     if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'chavinha_mensagens')
--     then alter publication supabase_realtime drop table public.chavinha_mensagens; end if;
--   end $$;
--   drop function if exists public.chavinha_enviar(jsonb), public.chavinha_caixa(text, text, int),
--     public.chavinha_marcar_lidas(uuid[]), public.chavinha_resolvido(uuid),
--     public.chavinha_contatos(), public.chavinha_pode_ver(uuid), public.chavinha_eh_destinatario(uuid),
--     public.chavinha_salvar_setor(smallint, text, boolean), public.chavinha_definir_setores(uuid, smallint[]),
--     public.chavinha_ajustar(jsonb), public.chavinha_parametros(), public.chavinha_prazo_gestor(text);
--   drop table if exists public.chavinha_lidas, public.chavinha_mensagens, public.setor_membros, public.setores;
--   delete from public.parametros_loja where chave = 'chavinha';

-- ---------------------------------------------------------------------
-- Setores
-- ---------------------------------------------------------------------
create table public.setores (
  id        smallint generated always as identity primary key,
  nome      text not null check (length(btrim(nome)) between 2 and 40),
  ordem     smallint not null default 50,
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);
create unique index setores_nome on public.setores (lower(btrim(nome)));
comment on table public.setores is 'Setores/funções da loja para a Chavinha (destino de mensagens). Só o gestor muda, pelas funções.';

create table public.setor_membros (
  setor_id   smallint not null references public.setores (id),
  usuario_id uuid not null references public.usuarios (id),
  primary key (setor_id, usuario_id)
);
create index setor_membros_usuario on public.setor_membros (usuario_id);
comment on table public.setor_membros is 'Quem está em cada setor (uma pessoa pode estar em vários).';

alter table public.setores enable row level security;
alter table public.setor_membros enable row level security;
revoke all on public.setores, public.setor_membros from anon, authenticated, public;
grant select on public.setores, public.setor_membros to authenticated;
grant select, insert, update, delete on public.setores, public.setor_membros to service_role;
create policy "usuario ativo le setores" on public.setores for select to authenticated
  using ((select public.eh_usuario_ativo()));
create policy "usuario ativo le membros dos setores" on public.setor_membros for select to authenticated
  using ((select public.eh_usuario_ativo()));

insert into public.setores (nome, ordem) values
  ('Gestor', 10), ('Vendas', 20), ('Oficina', 30), ('Peças', 40), ('Entrega', 50);

-- Começo: quem é gestor fica no setor Gestor; quem é vendedor, em Vendas.
insert into public.setor_membros (setor_id, usuario_id)
select s.id, u.id
from public.usuarios u
join public.setores s on s.nome = case when u.perfil = 'gestor' then 'Gestor' else 'Vendas' end
where u.ativo;

-- ---------------------------------------------------------------------
-- Mensagens
-- ---------------------------------------------------------------------
create table public.chavinha_mensagens (
  id              uuid primary key default gen_random_uuid(),
  fio_id          uuid references public.chavinha_mensagens (id),
  autor_id        uuid not null references public.usuarios (id),
  para_usuario_id uuid references public.usuarios (id),
  para_setor_id   smallint references public.setores (id),
  nivel           text not null default 'normal' check (nivel in ('normal', 'urgente', 'critico')),
  pergunta        boolean not null default false,
  -- Respostas de um toque sugeridas por quem perguntou (até 4).
  opcoes          jsonb check (opcoes is null or (jsonb_typeof(opcoes) = 'array' and jsonb_array_length(opcoes) <= 4)),
  texto           text not null check (length(btrim(texto)) between 1 and 1000),
  os_numero       text check (os_numero is null or os_numero ~ '^[0-9]{1,10}$'),
  atendimento_id  uuid references public.ordens_servico (id),
  tela            text check (tela is null or char_length(tela) <= 200),
  criado_em       timestamptz not null default now(),
  recebido_em     timestamptz,
  recebido_por    uuid references public.usuarios (id),
  resolvido_em    timestamptz,
  resolvido_por   uuid references public.usuarios (id),
  -- Começo de conversa: exatamente um destino. Resposta: sem destino (vale o do começo).
  constraint chavinha_destino check (
    (fio_id is null and ((para_usuario_id is null) <> (para_setor_id is null)))
    or (fio_id is not null and para_usuario_id is null and para_setor_id is null)
  )
);
create index chavinha_fio on public.chavinha_mensagens (fio_id, criado_em) where fio_id is not null;
create index chavinha_para_usuario on public.chavinha_mensagens (para_usuario_id, criado_em desc) where para_usuario_id is not null;
create index chavinha_para_setor on public.chavinha_mensagens (para_setor_id, criado_em desc) where para_setor_id is not null;
create index chavinha_autor on public.chavinha_mensagens (autor_id, criado_em desc);
create index chavinha_pendentes on public.chavinha_mensagens (criado_em) where recebido_em is null and resolvido_em is null and fio_id is null;
comment on table public.chavinha_mensagens is 'Mensagens internas da Chavinha (pessoa ou setor; normal, urgente, crítico; ligadas a OS). Só as funções chavinha_* gravam. Ninguém apaga.';

create table public.chavinha_lidas (
  mensagem_id uuid not null references public.chavinha_mensagens (id),
  usuario_id  uuid not null references public.usuarios (id),
  lido_em     timestamptz not null default now(),
  primary key (mensagem_id, usuario_id)
);
create index chavinha_lidas_usuario on public.chavinha_lidas (usuario_id);
comment on table public.chavinha_lidas is 'O que cada pessoa já leu na Chavinha (contador de não lidas).';

alter table public.chavinha_mensagens enable row level security;
alter table public.chavinha_lidas enable row level security;
revoke all on public.chavinha_mensagens, public.chavinha_lidas from anon, authenticated, public;
-- Leitura direta só para o aviso em tempo real (Supabase Realtime respeita o RLS).
grant select on public.chavinha_mensagens to authenticated;
grant select on public.chavinha_lidas to authenticated;
grant select on public.chavinha_mensagens, public.chavinha_lidas to service_role;

insert into public.parametros_loja (chave, valor, descricao) values
('chavinha', '{"critico_minutos": 5, "lembrete_minutos": 10, "pendente_gestor_minutos": 60}'::jsonb,
 'Chavinha: minutos até o crítico sem resposta aparecer ao gestor; intervalo dos lembretes de pendência; minutos até normal/urgente sem resposta aparecer ao gestor.')
on conflict (chave) do nothing;

-- ---------------------------------------------------------------------
-- Regras de acesso (funções internas)
-- ---------------------------------------------------------------------
create function public.chavinha_parametros()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'critico_minutos', greatest(1, least(240, coalesce((v ->> 'critico_minutos')::int, 5))),
    'lembrete_minutos', greatest(1, least(240, coalesce((v ->> 'lembrete_minutos')::int, 10))),
    'pendente_gestor_minutos', greatest(5, least(1440, coalesce((v ->> 'pendente_gestor_minutos')::int, 60))))
  from (select coalesce((select valor from public.parametros_loja where chave = 'chavinha'), '{}'::jsonb) as v) x;
$$;

-- Minutos até uma mensagem sem resposta aparecer também para o gestor.
create function public.chavinha_prazo_gestor(p_nivel text)
returns interval
language sql
stable
security definer
set search_path = ''
as $$
  select make_interval(mins => case when p_nivel = 'critico'
    then (public.chavinha_parametros() ->> 'critico_minutos')::int
    else (public.chavinha_parametros() ->> 'pendente_gestor_minutos')::int end);
$$;

-- A mensagem (começo do fio) é para mim? Pessoa = eu, ou setor em que estou.
create function public.chavinha_eh_destinatario(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.chavinha_mensagens m
    where m.id = p_id
      and (m.para_usuario_id = (select auth.uid())
           or m.para_setor_id in (select sm.setor_id from public.setor_membros sm where sm.usuario_id = (select auth.uid())))
  );
$$;

-- Posso ver esta mensagem? Vale o começo do fio: autor, destinatário ou gestor.
create function public.chavinha_pode_ver(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with raiz as (
    select r.* from public.chavinha_mensagens m
    join public.chavinha_mensagens r on r.id = coalesce(m.fio_id, m.id)
    where m.id = p_id
  )
  select public.eh_usuario_ativo() and exists (
    select 1 from raiz r
    where public.eh_gestor()
       or r.autor_id = (select auth.uid())
       or public.chavinha_eh_destinatario(r.id)
  );
$$;

create policy "le mensagens que sao suas, do seu setor ou gestor" on public.chavinha_mensagens for select to authenticated
  using ((select public.chavinha_pode_ver(id)));
create policy "le as proprias leituras" on public.chavinha_lidas for select to authenticated
  using (usuario_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- Enviar (começo de conversa ou resposta)
-- p: {para_usuario, para_setor, nivel, pergunta, texto, os_numero, atendimento_id, tela, fio_id}
-- ---------------------------------------------------------------------
create function public.chavinha_enviar(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu uuid := auth.uid();
  v_texto text := btrim(coalesce(p ->> 'texto', ''));
  v_nivel text := coalesce(nullif(p ->> 'nivel', ''), 'normal');
  v_fio uuid := nullif(p ->> 'fio_id', '')::uuid;
  v_para_u uuid := nullif(p ->> 'para_usuario', '')::uuid;
  v_para_s smallint := nullif(p ->> 'para_setor', '')::smallint;
  v_os text := nullif(regexp_replace(coalesce(p ->> 'os_numero', ''), '[^0-9]', '', 'g'), '');
  v_atd uuid := nullif(p ->> 'atendimento_id', '')::uuid;
  v_tela text := left(nullif(btrim(coalesce(p ->> 'tela', '')), ''), 200);
  v_raiz public.chavinha_mensagens;
  v_id uuid;
  v_opcoes jsonb;
begin
  if v_eu is null or not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if v_texto = '' then raise exception 'Escreva a mensagem.'; end if;
  if char_length(v_texto) > 1000 then raise exception 'Mensagem muito longa (até 1000 letras).'; end if;
  if v_nivel not in ('normal', 'urgente', 'critico') then raise exception 'Nível inválido.'; end if;
  if v_os is not null and char_length(v_os) > 10 then raise exception 'Número de OS inválido.'; end if;
  if v_atd is not null and not exists (select 1 from public.ordens_servico o where o.id = v_atd) then
    v_atd := null;
  end if;

  if v_fio is not null then
    -- Resposta: vai para o mesmo fio (sempre o começo dele).
    select r.* into v_raiz from public.chavinha_mensagens m
      join public.chavinha_mensagens r on r.id = coalesce(m.fio_id, m.id)
      where m.id = v_fio;
    if not found or not public.chavinha_pode_ver(v_raiz.id) then
      raise exception 'Conversa não encontrada.';
    end if;
    insert into public.chavinha_mensagens (fio_id, autor_id, nivel, texto, os_numero, atendimento_id, tela)
    values (v_raiz.id, v_eu, v_nivel, v_texto, v_os, v_atd, v_tela)
    returning id into v_id;
    -- Quem respondeu (sem ser o autor) recebeu a mensagem.
    if v_raiz.autor_id <> v_eu and v_raiz.recebido_em is null then
      update public.chavinha_mensagens set recebido_em = now(), recebido_por = v_eu where id = v_raiz.id;
    end if;
    -- Nova resposta reabre a conversa resolvida.
    if v_raiz.resolvido_em is not null then
      update public.chavinha_mensagens set resolvido_em = null, resolvido_por = null where id = v_raiz.id;
    end if;
  else
    if (v_para_u is null) = (v_para_s is null) then
      raise exception 'Escolha para quem vai: uma pessoa ou um setor.';
    end if;
    if v_para_u is not null and not exists (select 1 from public.usuarios u where u.id = v_para_u and u.ativo) then
      raise exception 'Essa pessoa não está ativa no sistema.';
    end if;
    if v_para_u = v_eu then raise exception 'Escolha outra pessoa (não dá para mandar para você mesmo).'; end if;
    if v_para_s is not null and not exists (select 1 from public.setores s where s.id = v_para_s and s.ativo) then
      raise exception 'Esse setor não existe ou está desligado.';
    end if;
    select jsonb_agg(left(btrim(o), 40)) into v_opcoes
      from (select jsonb_array_elements_text(case when jsonb_typeof(p -> 'opcoes') = 'array' then p -> 'opcoes' else '[]'::jsonb end) as o limit 4) x
      where btrim(o) <> '';
    insert into public.chavinha_mensagens (autor_id, para_usuario_id, para_setor_id, nivel, pergunta, opcoes, texto, os_numero, atendimento_id, tela)
    values (v_eu, v_para_u, v_para_s, v_nivel, coalesce((p ->> 'pergunta')::boolean, false), v_opcoes, v_texto, v_os, v_atd, v_tela)
    returning id into v_id;
  end if;

  insert into public.chavinha_lidas (mensagem_id, usuario_id) values (v_id, v_eu) on conflict do nothing;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Ler e "Resolvido" (responder = chavinha_enviar com fio_id)
-- ---------------------------------------------------------------------
create function public.chavinha_marcar_lidas(p_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  if auth.uid() is null or not public.eh_usuario_ativo() then raise exception 'Acesso negado'; end if;
  insert into public.chavinha_lidas (mensagem_id, usuario_id)
  select m.id, auth.uid() from public.chavinha_mensagens m
  where m.id = any (coalesce(p_ids, '{}')) and public.chavinha_pode_ver(m.id)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

create function public.chavinha_resolvido(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m public.chavinha_mensagens;
begin
  if auth.uid() is null or not public.eh_usuario_ativo() then raise exception 'Acesso negado'; end if;
  select * into v_m from public.chavinha_mensagens where id = p_id and fio_id is null;
  if not found then raise exception 'Mensagem não encontrada.'; end if;
  if not (v_m.autor_id = auth.uid() or public.chavinha_eh_destinatario(p_id) or public.eh_gestor()) then
    raise exception 'Sem permissão para esta mensagem.';
  end if;
  update public.chavinha_mensagens
    set resolvido_em = coalesce(resolvido_em, now()),
        resolvido_por = coalesce(resolvido_por, auth.uid()),
        recebido_em = coalesce(recebido_em, now()),
        recebido_por = coalesce(recebido_por, auth.uid())
    where id = p_id;
  insert into public.chavinha_lidas (mensagem_id, usuario_id) values (p_id, auth.uid()) on conflict do nothing;
end;
$$;

-- ---------------------------------------------------------------------
-- Caixa: conversas que posso ver, com nomes, não lidas e aviso de crítico.
-- p_filtro: 'para_mim' (padrão), 'enviadas', 'todas' (gestor: tudo; outros: tudo o que vê)
-- p_busca: texto, nome, setor ou nº da OS.
-- ---------------------------------------------------------------------
create function public.chavinha_caixa(p_filtro text default 'para_mim', p_busca text default null, p_limite int default 60)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_eu uuid := auth.uid();
  v_gestor boolean;
  v_par jsonb := public.chavinha_parametros();
  v_busca text := nullif(lower(btrim(coalesce(p_busca, ''))), '');
  v_res jsonb;
begin
  if v_eu is null or not public.eh_usuario_ativo() then raise exception 'Acesso negado'; end if;
  v_gestor := public.eh_gestor();

  with meus_setores as (
    select setor_id from public.setor_membros where usuario_id = v_eu
  ), raizes as (
    select r.*,
      (r.para_usuario_id = v_eu or r.para_setor_id in (select setor_id from meus_setores)) as para_mim,
      (r.recebido_em is null and r.resolvido_em is null
        and r.criado_em < now() - public.chavinha_prazo_gestor(r.nivel)) as escalado
    from public.chavinha_mensagens r
    where r.fio_id is null
      and (v_gestor or r.autor_id = v_eu or r.para_usuario_id = v_eu or r.para_setor_id in (select setor_id from meus_setores))
  ), ultimas as (
    select x.*, greatest(x.criado_em, coalesce((select max(f.criado_em) from public.chavinha_mensagens f where f.fio_id = x.id), x.criado_em)) as atividade
    from raizes x
    where case coalesce(p_filtro, 'para_mim')
            when 'enviadas' then x.autor_id = v_eu
            when 'todas' then true
            when 'pendencias' then x.recebido_em is null and x.resolvido_em is null
                 and (x.para_mim or v_gestor or x.autor_id = v_eu)
            else x.para_mim or (v_gestor and x.escalado)
                 or (x.autor_id = v_eu and exists (select 1 from public.chavinha_mensagens f
                       where f.fio_id = x.id and f.autor_id <> v_eu
                         and not exists (select 1 from public.chavinha_lidas l where l.mensagem_id = f.id and l.usuario_id = v_eu)))
          end
      and (v_busca is null or exists (
            select 1 from public.chavinha_mensagens t
            left join public.usuarios ua on ua.id = t.autor_id
            where (t.id = x.id or t.fio_id = x.id)
              and (lower(t.texto) like '%' || v_busca || '%'
                   or lower(coalesce(ua.nome, '')) like '%' || v_busca || '%'
                   or (t.os_numero is not null and t.os_numero = regexp_replace(v_busca, '[^0-9]', '', 'g'))))
          or lower(coalesce((select s.nome from public.setores s where s.id = x.para_setor_id), '')) like '%' || v_busca || '%'
          or lower(coalesce((select u.nome from public.usuarios u where u.id = x.para_usuario_id), '')) like '%' || v_busca || '%')
    order by atividade desc
    limit greatest(1, least(coalesce(p_limite, 60), 200))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id,
      'autor_id', x.autor_id,
      'autor', (select u.nome from public.usuarios u where u.id = x.autor_id),
      'para_usuario_id', x.para_usuario_id,
      'para_usuario', (select u.nome from public.usuarios u where u.id = x.para_usuario_id),
      'para_setor_id', x.para_setor_id,
      'para_setor', (select s.nome from public.setores s where s.id = x.para_setor_id),
      'nivel', x.nivel,
      'pergunta', x.pergunta,
      'opcoes', x.opcoes,
      'texto', x.texto,
      'os_numero', x.os_numero,
      'os_bling_id', (select max(o.bling_id) from public.os_bling o where x.os_numero is not null and o.numero = x.os_numero),
      'atendimento_id', x.atendimento_id,
      'atendimento_codigo', (select o.codigo from public.ordens_servico o where o.id = x.atendimento_id),
      'tela', x.tela,
      'criado_em', x.criado_em,
      'recebido_em', x.recebido_em,
      'recebido_por', (select u.nome from public.usuarios u where u.id = x.recebido_por),
      'resolvido_em', x.resolvido_em,
      'resolvido_por', (select u.nome from public.usuarios u where u.id = x.resolvido_por),
      'para_mim', x.para_mim,
      'escalado', x.escalado,
      'lida', (x.autor_id = v_eu or exists (select 1 from public.chavinha_lidas l where l.mensagem_id = x.id and l.usuario_id = v_eu)),
      'atividade', x.atividade,
      'respostas', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', f.id, 'autor_id', f.autor_id,
          'autor', (select u.nome from public.usuarios u where u.id = f.autor_id),
          'texto', f.texto, 'nivel', f.nivel, 'criado_em', f.criado_em,
          'lida', (f.autor_id = v_eu or exists (select 1 from public.chavinha_lidas l where l.mensagem_id = f.id and l.usuario_id = v_eu))
        ) order by f.criado_em)
        from public.chavinha_mensagens f where f.fio_id = x.id), '[]'::jsonb)
    ) order by x.atividade desc), '[]'::jsonb)
  into v_res
  from ultimas x;

  return jsonb_build_object(
    'conversas', v_res,
    'parametros', v_par,
    'gestor', v_gestor,
    -- Contador do mascote: tudo que posso ver, não escrevi e não li (começos e respostas).
    'nao_lidas', (
      select count(*) from public.chavinha_mensagens m
      join public.chavinha_mensagens r on r.id = coalesce(m.fio_id, m.id)
      where m.autor_id <> v_eu
        and (r.autor_id = v_eu or r.para_usuario_id = v_eu
             or r.para_setor_id in (select setor_id from public.setor_membros where usuario_id = v_eu)
             or (v_gestor and m.fio_id is null and m.recebido_em is null and m.resolvido_em is null
                 and m.criado_em < now() - public.chavinha_prazo_gestor(m.nivel)))
        and not exists (select 1 from public.chavinha_lidas l where l.mensagem_id = m.id and l.usuario_id = v_eu)),
    -- Pendentes: mensagens para mim (ou meu setor) ainda sem resposta; para o gestor,
    -- também as que passaram do prazo. Crítico trava a tela; os outros lembram.
    'pendentes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'nivel', r.nivel, 'texto', r.texto, 'os_numero', r.os_numero, 'pergunta', r.pergunta, 'opcoes', r.opcoes,
        'autor', (select u.nome from public.usuarios u where u.id = r.autor_id),
        'para_setor', (select s.nome from public.setores s where s.id = r.para_setor_id),
        'para_usuario', (select u.nome from public.usuarios u where u.id = r.para_usuario_id),
        'criado_em', r.criado_em,
        'para_mim', (r.para_usuario_id = v_eu or r.para_setor_id in (select setor_id from public.setor_membros where usuario_id = v_eu)),
        'escalado', (r.criado_em < now() - public.chavinha_prazo_gestor(r.nivel))
      ) order by (r.nivel = 'critico') desc, (r.nivel = 'urgente') desc, r.criado_em)
      from public.chavinha_mensagens r
      where r.fio_id is null and r.recebido_em is null and r.resolvido_em is null and r.autor_id <> v_eu
        and (r.para_usuario_id = v_eu
             or r.para_setor_id in (select setor_id from public.setor_membros where usuario_id = v_eu)
             or (v_gestor and r.criado_em < now() - public.chavinha_prazo_gestor(r.nivel)))
    ), '[]'::jsonb)
  );
end;
$$;

-- Para quem posso mandar: setores ligados (com quantas pessoas) e pessoas ativas.
create function public.chavinha_contatos()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.eh_usuario_ativo() then raise exception 'Acesso negado'; end if;
  return jsonb_build_object(
    'setores', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'nome', s.nome, 'ativo', s.ativo,
        'pessoas', (select count(*) from public.setor_membros sm join public.usuarios u on u.id = sm.usuario_id and u.ativo where sm.setor_id = s.id),
        'meu', exists (select 1 from public.setor_membros sm where sm.setor_id = s.id and sm.usuario_id = auth.uid())
      ) order by s.ordem, s.nome)
      from public.setores s where s.ativo or public.eh_gestor()), '[]'::jsonb),
    'pessoas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id, 'nome', u.nome,
        'setores', coalesce((select jsonb_agg(sm.setor_id order by sm.setor_id) from public.setor_membros sm where sm.usuario_id = u.id), '[]'::jsonb)
      ) order by u.nome)
      from public.usuarios u where u.ativo and u.id <> auth.uid()), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- Só o gestor: setores, quem está em cada um, minutos do crítico.
-- ---------------------------------------------------------------------
create function public.chavinha_salvar_setor(p_id smallint, p_nome text, p_ativo boolean default true)
returns smallint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nome text := regexp_replace(btrim(coalesce(p_nome, '')), '\s+', ' ', 'g');
  v_id smallint;
begin
  if not public.eh_gestor() then raise exception 'Só o gestor muda os setores.'; end if;
  if char_length(v_nome) < 2 or char_length(v_nome) > 40 then raise exception 'Nome do setor: de 2 a 40 letras.'; end if;
  if exists (select 1 from public.setores s where lower(btrim(s.nome)) = lower(v_nome) and s.id is distinct from p_id) then
    raise exception 'Já existe um setor com esse nome.';
  end if;
  if p_id is null then
    insert into public.setores (nome, ordem) values (v_nome, coalesce((select max(ordem) + 10 from public.setores), 10)) returning id into v_id;
  else
    update public.setores set nome = v_nome, ativo = coalesce(p_ativo, true) where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Setor não encontrado.'; end if;
  end if;
  return v_id;
end;
$$;

create function public.chavinha_definir_setores(p_usuario uuid, p_setores smallint[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_gestor() then raise exception 'Só o gestor muda os setores.'; end if;
  if not exists (select 1 from public.usuarios u where u.id = p_usuario) then raise exception 'Pessoa não encontrada.'; end if;
  delete from public.setor_membros where usuario_id = p_usuario and not (setor_id = any (coalesce(p_setores, '{}')));
  insert into public.setor_membros (setor_id, usuario_id)
  select s.id, p_usuario from public.setores s where s.id = any (coalesce(p_setores, '{}'))
  on conflict do nothing;
end;
$$;

-- p: {critico_minutos, lembrete_minutos, pendente_gestor_minutos} (só os que vierem).
create function public.chavinha_ajustar(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_novo jsonb := public.chavinha_parametros();
  v int;
begin
  if not public.eh_gestor() then raise exception 'Só o gestor muda este ajuste.'; end if;
  if p ? 'critico_minutos' then
    v := (p ->> 'critico_minutos')::int;
    if v is null or v < 1 or v > 240 then raise exception 'Crítico ao gestor: de 1 a 240 minutos.'; end if;
    v_novo := v_novo || jsonb_build_object('critico_minutos', v);
  end if;
  if p ? 'lembrete_minutos' then
    v := (p ->> 'lembrete_minutos')::int;
    if v is null or v < 1 or v > 240 then raise exception 'Lembrete: de 1 a 240 minutos.'; end if;
    v_novo := v_novo || jsonb_build_object('lembrete_minutos', v);
  end if;
  if p ? 'pendente_gestor_minutos' then
    v := (p ->> 'pendente_gestor_minutos')::int;
    if v is null or v < 5 or v > 1440 then raise exception 'Pendência ao gestor: de 5 a 1440 minutos.'; end if;
    v_novo := v_novo || jsonb_build_object('pendente_gestor_minutos', v);
  end if;
  update public.parametros_loja set valor = v_novo, atualizado_em = now(), atualizado_por = auth.uid() where chave = 'chavinha';
  return v_novo;
end;
$$;

-- Permissões das funções: só quem está logado; nunca anônimo.
revoke execute on function
  public.chavinha_parametros(), public.chavinha_prazo_gestor(text), public.chavinha_eh_destinatario(uuid), public.chavinha_pode_ver(uuid),
  public.chavinha_enviar(jsonb), public.chavinha_marcar_lidas(uuid[]),
  public.chavinha_resolvido(uuid), public.chavinha_caixa(text, text, int), public.chavinha_contatos(),
  public.chavinha_salvar_setor(smallint, text, boolean), public.chavinha_definir_setores(uuid, smallint[]),
  public.chavinha_ajustar(jsonb)
from public, anon;
grant execute on function
  public.chavinha_parametros(), public.chavinha_prazo_gestor(text), public.chavinha_eh_destinatario(uuid), public.chavinha_pode_ver(uuid),
  public.chavinha_enviar(jsonb), public.chavinha_marcar_lidas(uuid[]),
  public.chavinha_resolvido(uuid), public.chavinha_caixa(text, text, int), public.chavinha_contatos(),
  public.chavinha_salvar_setor(smallint, text, boolean), public.chavinha_definir_setores(uuid, smallint[]),
  public.chavinha_ajustar(jsonb)
to authenticated;

-- Aviso em tempo real (Supabase Realtime). Se a publicação não existir, o sistema
-- continua funcionando pela conferência a cada 20 segundos.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chavinha_mensagens') then
    alter publication supabase_realtime add table public.chavinha_mensagens;
  end if;
end $$;
