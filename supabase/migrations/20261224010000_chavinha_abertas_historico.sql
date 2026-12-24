-- Chavinha, pedaço 1 (gestor, 24/12/2026: "vamos programar o chavinha"): o que não foi resolvido fica
-- na frente; o resolvido vai para o Histórico, com busca, e pode ser reaberto.
--
-- * chavinha_caixa ganha os filtros "abertas" e "historico" (só assuntos de que a pessoa participa; o
--   gestor recebe também o que passou do prazo sem resposta), a escolha de uma pessoa (p_pessoa), a
--   busca pela máquina da OS e o total em aberto. Os filtros antigos continuam iguais: a tela atual
--   funciona entre rodar este SQL e a entrada da tela nova.
-- * chavinha_reabrir: volta um assunto resolvido para Em aberto e deixa escrito quem reabriu e quem
--   tinha resolvido. Mesma permissão de "Resolvido".
--
-- Nenhuma tabela muda e nada é apagado. Pode rodar de novo sem problema.

begin;

-- Participo deste assunto? Escrevi, recebi (eu ou meu setor) ou respondi.
create or replace function public.chavinha_participo(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.chavinha_eh_destinatario(p_id)
    or exists (select 1 from public.chavinha_mensagens m
               where (m.id = p_id or m.fio_id = p_id) and m.autor_id = (select auth.uid()));
$$;

drop function if exists public.chavinha_caixa(text, text, int);
drop function if exists public.chavinha_caixa(text, text, int, uuid);
create function public.chavinha_caixa(p_filtro text default 'para_mim', p_busca text default null, p_limite int default 60, p_pessoa uuid default null)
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
  v_filtro text := coalesce(p_filtro, 'para_mim');
begin
  if v_eu is null or not public.eh_usuario_ativo() then raise exception 'Acesso negado'; end if;
  v_gestor := public.eh_gestor();

  with meus_setores as (
    select setor_id from public.setor_membros where usuario_id = v_eu
  ), raizes as (
    select r.*,
      (r.para_usuario_id = v_eu or r.para_setor_id in (select setor_id from meus_setores)) as para_mim,
      (r.autor_id = v_eu or r.para_usuario_id = v_eu or r.para_setor_id in (select setor_id from meus_setores)
        or exists (select 1 from public.chavinha_mensagens f where f.fio_id = r.id and f.autor_id = v_eu)) as participo,
      (r.recebido_em is null and r.resolvido_em is null
        and r.criado_em < now() - public.chavinha_prazo_gestor(r.nivel)) as escalado
    from public.chavinha_mensagens r
    where r.fio_id is null
      and (v_gestor or r.autor_id = v_eu or r.para_usuario_id = v_eu or r.para_setor_id in (select setor_id from meus_setores))
  ), ultimas as (
    select x.*, greatest(x.criado_em, coalesce((select max(f.criado_em) from public.chavinha_mensagens f where f.fio_id = x.id), x.criado_em)) as atividade
    from raizes x
    where case v_filtro
            -- Em aberto: só sai daqui quando alguém marca Resolvido (responder não encerra).
            when 'abertas' then x.resolvido_em is null and (x.participo or (v_gestor and x.escalado))
            when 'historico' then x.resolvido_em is not null and x.participo
            when 'enviadas' then x.autor_id = v_eu
            when 'todas' then true
            when 'pendencias' then x.recebido_em is null and x.resolvido_em is null
                 and (x.para_mim or v_gestor or x.autor_id = v_eu)
            else x.para_mim or (v_gestor and x.escalado)
                 or (x.autor_id = v_eu and exists (select 1 from public.chavinha_mensagens f
                       where f.fio_id = x.id and f.autor_id <> v_eu
                         and not exists (select 1 from public.chavinha_lidas l where l.mensagem_id = f.id and l.usuario_id = v_eu)))
          end
      and (p_pessoa is null or x.autor_id = p_pessoa or x.para_usuario_id = p_pessoa
           or exists (select 1 from public.chavinha_mensagens f where f.fio_id = x.id and f.autor_id = p_pessoa))
      and (v_busca is null or exists (
            select 1 from public.chavinha_mensagens t
            left join public.usuarios ua on ua.id = t.autor_id
            where (t.id = x.id or t.fio_id = x.id)
              and (lower(t.texto) like '%' || v_busca || '%'
                   or lower(coalesce(ua.nome, '')) like '%' || v_busca || '%'
                   or (t.os_numero is not null and t.os_numero = regexp_replace(v_busca, '[^0-9]', '', 'g'))))
          or (x.os_numero is not null and exists (select 1 from public.os_bling o
                where o.numero = x.os_numero and lower(coalesce(o.equipamento, '')) like '%' || v_busca || '%'))
          or lower(coalesce((select s.nome from public.setores s where s.id = x.para_setor_id), '')) like '%' || v_busca || '%'
          or lower(coalesce((select u.nome from public.usuarios u where u.id = x.para_usuario_id), '')) like '%' || v_busca || '%')
    -- Em aberto: crítico e depois o mais antigo, para o limite nunca esconder o que está parado.
    -- Histórico: o resolvido mais recente primeiro. Demais filtros: como antes.
    order by
      case when v_filtro = 'abertas' and x.nivel = 'critico' then 0 else 1 end,
      case when v_filtro = 'abertas' then x.criado_em end asc,
      case when v_filtro = 'historico' then x.resolvido_em end desc,
      atividade desc
    limit greatest(1, least(coalesce(p_limite, 60), 1000))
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
      'anexos', coalesce((select jsonb_agg(a.caminho order by a.criado_em) from public.chavinha_anexos a where a.mensagem_id = x.id), '[]'::jsonb),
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
          'anexos', coalesce((select jsonb_agg(a.caminho order by a.criado_em) from public.chavinha_anexos a where a.mensagem_id = f.id), '[]'::jsonb),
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
    'total_abertas', (
      select count(*) from public.chavinha_mensagens r
      where r.fio_id is null and r.resolvido_em is null
        and (public.chavinha_participo(r.id)
             or (v_gestor and r.recebido_em is null and r.criado_em < now() - public.chavinha_prazo_gestor(r.nivel)))),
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
        'anexos', coalesce((select jsonb_agg(a.caminho order by a.criado_em) from public.chavinha_anexos a where a.mensagem_id = r.id), '[]'::jsonb),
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

create or replace function public.chavinha_reabrir(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu uuid := auth.uid();
  v_m public.chavinha_mensagens;
  v_nova uuid;
begin
  if v_eu is null or not public.eh_usuario_ativo() then raise exception 'Acesso negado'; end if;
  select * into v_m from public.chavinha_mensagens where id = p_id and fio_id is null for update;
  if not found then raise exception 'Mensagem não encontrada.'; end if;
  if not (v_m.autor_id = v_eu or public.chavinha_eh_destinatario(p_id) or public.eh_gestor()) then
    raise exception 'Sem permissão para esta mensagem.';
  end if;
  if v_m.resolvido_em is null then return; end if;
  insert into public.chavinha_mensagens (fio_id, autor_id, texto)
  values (p_id, v_eu, left(format('↩ Reabriu o assunto. Tinha sido resolvido por %s em %s.',
    coalesce((select u.nome from public.usuarios u where u.id = v_m.resolvido_por), 'alguém'),
    to_char(v_m.resolvido_em at time zone 'America/Manaus', 'DD/MM "às" HH24:MI')), 1000))
  returning id into v_nova;
  insert into public.chavinha_lidas (mensagem_id, usuario_id) values (v_nova, v_eu) on conflict do nothing;
  update public.chavinha_mensagens set resolvido_em = null, resolvido_por = null where id = p_id;
end;
$$;

revoke execute on function
  public.chavinha_participo(uuid),
  public.chavinha_caixa(text, text, int, uuid),
  public.chavinha_reabrir(uuid)
from public, anon, authenticated;
grant execute on function
  public.chavinha_caixa(text, text, int, uuid),
  public.chavinha_reabrir(uuid)
to authenticated;

commit;

-- A API do Supabase relê as funções na hora.
notify pgrst, 'reload schema';
