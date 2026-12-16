-- Chavinha: prints e setor automático (gestor, 16/12/2026).
--
-- * Prints/imagens nas mensagens: cola com Ctrl+V ou anexa (até 4 por mensagem, 5 MB
--   cada, png/jpeg/webp/gif). Ficam no armazenamento PRIVADO "chavinha-anexos", na
--   pasta de quem enviou. Só vê a imagem quem pode ver a mensagem (mesma regra da
--   conversa). Ninguém troca nem apaga imagem.
-- * chavinha_enviar e chavinha_caixa passam a aceitar/devolver "anexos".
-- * Pessoa nova (ou ativa sem setor) entra sozinha no setor do perfil: Gestor ou Vendas.
--   O gestor muda depois na tela Usuários.
--
-- Desfazer:
--   drop trigger if exists usuario_entra_no_setor on public.usuarios;
--   drop function if exists public.chavinha_setor_do_perfil();
--   drop policy if exists "chavinha envia imagem na propria pasta" on storage.objects;
--   drop policy if exists "chavinha ve imagem da conversa" on storage.objects;
--   (as funções chavinha_enviar/chavinha_caixa voltam com a migração 20261216020000)
--   drop table if exists public.chavinha_anexos;
--   delete from storage.objects where bucket_id = 'chavinha-anexos';
--   delete from storage.buckets where id = 'chavinha-anexos';

-- ---------------------------------------------------------------------
-- Setor automático
-- ---------------------------------------------------------------------
create function public.chavinha_setor_do_perfil()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.ativo and not exists (select 1 from public.setor_membros m where m.usuario_id = new.id) then
    insert into public.setor_membros (setor_id, usuario_id)
    select s.id, new.id from public.setores s
    where s.ativo and s.nome = case when new.perfil = 'gestor' then 'Gestor' else 'Vendas' end
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function public.chavinha_setor_do_perfil() from public, anon, authenticated;
create trigger usuario_entra_no_setor
  after insert on public.usuarios
  for each row execute function public.chavinha_setor_do_perfil();

-- Quem já está ativo e sem setor nenhum (ex.: criado depois da Chavinha).
insert into public.setor_membros (setor_id, usuario_id)
select s.id, u.id
from public.usuarios u
join public.setores s on s.ativo and s.nome = case when u.perfil = 'gestor' then 'Gestor' else 'Vendas' end
where u.ativo and not exists (select 1 from public.setor_membros m where m.usuario_id = u.id)
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Imagens
-- ---------------------------------------------------------------------
create table public.chavinha_anexos (
  id          uuid primary key default gen_random_uuid(),
  mensagem_id uuid not null references public.chavinha_mensagens (id),
  caminho     text not null unique check (char_length(caminho) <= 200),
  criado_em   timestamptz not null default now()
);
create index chavinha_anexos_mensagem on public.chavinha_anexos (mensagem_id);
comment on table public.chavinha_anexos is 'Imagens (prints) das mensagens da Chavinha; arquivo no armazenamento chavinha-anexos. Só chavinha_enviar grava.';
alter table public.chavinha_anexos enable row level security;
revoke all on public.chavinha_anexos from anon, authenticated, public;
grant select on public.chavinha_anexos to authenticated;
grant select on public.chavinha_anexos to service_role;
create policy "le imagens das conversas que pode ver" on public.chavinha_anexos for select to authenticated
  using ((select public.chavinha_pode_ver(mensagem_id)));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chavinha-anexos', 'chavinha-anexos', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

-- Envia só na própria pasta (<id da pessoa>/<arquivo>). Sem UPDATE/DELETE: ninguém troca nem apaga.
create policy "chavinha envia imagem na propria pasta" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'chavinha-anexos'
    and (select public.eh_usuario_ativo())
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
-- Vê a própria imagem (antes de enviar) e as das conversas que pode ver.
create policy "chavinha ve imagem da conversa" on storage.objects for select to authenticated
  using (
    bucket_id = 'chavinha-anexos'
    and (select public.eh_usuario_ativo())
    and ((storage.foldername(name))[1] = (select auth.uid())::text
         or exists (select 1 from public.chavinha_anexos a where a.caminho = name and public.chavinha_pode_ver(a.mensagem_id)))
  );

-- ---------------------------------------------------------------------
-- Funções com imagens
-- ---------------------------------------------------------------------
create or replace function public.chavinha_enviar(p jsonb)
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
  v_anexos text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(
    case when jsonb_typeof(p -> 'anexos') = 'array' then p -> 'anexos' else '[]'::jsonb end) x), '{}');
  v_caminho text;
begin
  if v_eu is null or not public.eh_usuario_ativo() then
    raise exception 'Acesso negado';
  end if;
  if cardinality(v_anexos) > 4 then raise exception 'No máximo 4 imagens por mensagem.'; end if;
  -- Cada imagem precisa ter sido enviada agora por esta pessoa (pasta dela) e ainda não usada.
  foreach v_caminho in array v_anexos loop
    if split_part(v_caminho, '/', 1) <> v_eu::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'chavinha-anexos' and o.name = v_caminho)
       or exists (select 1 from public.chavinha_anexos a where a.caminho = v_caminho) then
      raise exception 'Imagem inválida. Cole o print de novo.';
    end if;
  end loop;
  if v_texto = '' and cardinality(v_anexos) > 0 then v_texto := '📷 Imagem'; end if;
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

  insert into public.chavinha_anexos (mensagem_id, caminho)
  select v_id, c from unnest(v_anexos) c;
  insert into public.chavinha_lidas (mensagem_id, usuario_id) values (v_id, v_eu) on conflict do nothing;
  return v_id;
end;
$$;

create or replace function public.chavinha_caixa(p_filtro text default 'para_mim', p_busca text default null, p_limite int default 60)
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

