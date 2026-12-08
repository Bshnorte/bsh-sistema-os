-- Carga completa das OS do Bling (OK do gestor em 08/12/2026), SOMENTE LEITURA no Bling.
-- Roda sozinha no servidor, sem depender de computador ligado:
--   * o gestor clica "Iniciar carga completa" no Diagnóstico;
--   * o banco (pg_cron) chama o sistema a cada minuto (pg_net) e cada chamada
--     faz um lote de ~4 minutos, página por página do Bling;
--   * a posição fica guardada aqui: se cair, continua de onde parou;
--   * a chave de os_bling é o ID da OS no Bling: nada se duplica.
-- O segredo que autoriza a chamada é gerado aqui e não sai do banco/servidor.
--
-- Desfazer:
--   select cron.unschedule('carga-os-bling');
--   drop function if exists public.disparar_carga_os_bling();
--   drop function if exists public.iniciar_carga_os_bling(text, uuid);
--   drop table if exists public.carga_os_bling;

create extension if not exists pg_net;
create extension if not exists pg_cron;

create table public.carga_os_bling (
  id                 uuid primary key default gen_random_uuid(),
  situacao           text not null default 'rodando' check (situacao in ('rodando', 'pausada', 'concluida', 'erro')),
  url                text not null,
  segredo            text not null,
  pagina_atual       int not null default 1,
  total_estimado     int,
  importadas         int not null default 0,
  ja_estavam         int not null default 0,
  erros              int not null default 0,
  lotes              int not null default 0,
  chamadas           int not null default 0,
  limites_429        int not null default 0,
  ultimo_erro        text,
  em_execucao_desde  timestamptz,
  iniciado_em        timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  terminado_em       timestamptz,
  criado_por         uuid references public.usuarios (id)
);
comment on table public.carga_os_bling is 'Carga completa das OS do Bling: posição e andamento. Só o servidor lê e grava.';
alter table public.carga_os_bling enable row level security;
revoke all on public.carga_os_bling from anon, authenticated, public;
grant select, insert, update on public.carga_os_bling to service_role;

-- Começa (ou recomeça do início) a carga e agenda a rotina de 1 em 1 minuto.
create or replace function public.iniciar_carga_os_bling(p_url text, p_usuario uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_url !~ '^https?://[^ ]+$' then
    raise exception 'URL inválida';
  end if;
  update public.carga_os_bling set situacao = 'pausada', atualizado_em = now() where situacao = 'rodando';
  insert into public.carga_os_bling (url, segredo, criado_por)
  values (p_url, encode(extensions.gen_random_bytes(32), 'hex'), p_usuario)
  returning id into v_id;
  perform cron.schedule('carga-os-bling', '* * * * *', 'select public.disparar_carga_os_bling()');
  return v_id;
end;
$$;
revoke execute on function public.iniciar_carga_os_bling(text, uuid) from public, anon, authenticated;
grant execute on function public.iniciar_carga_os_bling(text, uuid) to service_role;

-- Chamado pela rotina: se há carga rodando e nenhum lote em andamento, chama o sistema.
-- Terminada a carga, a rotina se desliga (pausada ou parada por erro, fica esperando o Continuar).
create or replace function public.disparar_carga_os_bling()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.carga_os_bling;
begin
  select * into v from public.carga_os_bling where situacao = 'rodando' order by iniciado_em desc limit 1;
  if not found then
    if not exists (select 1 from public.carga_os_bling where situacao in ('pausada', 'erro')) then
      perform cron.unschedule('carga-os-bling');
    end if;
    return;
  end if;
  if v.em_execucao_desde is not null and v.em_execucao_desde > now() - interval '6 minutes' then
    return;
  end if;
  perform net.http_post(
    url := v.url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-carga-segredo', v.segredo),
    body := jsonb_build_object('carga', v.id),
    timeout_milliseconds := 295000
  );
end;
$$;
revoke execute on function public.disparar_carga_os_bling() from public, anon, authenticated;
