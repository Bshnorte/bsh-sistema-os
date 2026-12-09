-- Atualização automática da situação das OS do Bling (OK do gestor em 09/12/2026).
-- SOMENTE LEITURA no Bling. A cada 5 minutos o banco (pg_cron + pg_net) chama o
-- sistema, que:
--   * traz as OS novas do Bling;
--   * relê, pela lista do Bling filtrada por situação, as OS que ainda não estão
--     finalizadas (finalizada, sem conserto, sucata, vendida etc. não mudam mais);
--   * lê o detalhe só das que mudaram de situação.
-- O gestor liga/desliga e pode pedir "Atualizar agora" no Diagnóstico.
--
-- Desfazer:
--   select cron.unschedule('atualizar-situacoes-os');
--   drop function if exists public.disparar_atualizacao_os_bling();
--   drop function if exists public.ligar_atualizacao_os_bling(text, uuid);
--   drop function if exists public.desligar_atualizacao_os_bling();
--   drop function if exists public.os_bling_abertas(bigint[]);
--   drop table if exists public.atualizacao_os_bling;

create extension if not exists pg_net;
create extension if not exists pg_cron;

create table public.atualizacao_os_bling (
  id                 int primary key default 1 check (id = 1),
  ligada             boolean not null default false,
  url                text,
  segredo            text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  em_execucao_desde  timestamptz,
  ultima_em          timestamptz,
  ultima_ok_em       timestamptz,
  ultimo_resultado   jsonb,
  ultimo_erro        text,
  rodadas            int not null default 0,
  chamadas           bigint not null default 0,
  atualizado_em      timestamptz not null default now(),
  ligada_por         uuid references public.usuarios (id)
);
comment on table public.atualizacao_os_bling is 'Atualização automática da situação das OS do Bling (uma linha só). Só o servidor lê e grava.';
insert into public.atualizacao_os_bling (id) values (1);
alter table public.atualizacao_os_bling enable row level security;
revoke all on public.atualizacao_os_bling from anon, authenticated, public;
grant select, insert, update on public.atualizacao_os_bling to service_role;

-- OS da cópia que ainda não estão numa situação final (as que podem mudar).
create or replace function public.os_bling_abertas(p_finais bigint[])
returns table (bling_id bigint, situacao_id bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bling_id, o.situacao_id
  from public.os_bling o
  where o.situacao_id is not null and not (o.situacao_id = any (p_finais));
$$;
revoke execute on function public.os_bling_abertas(bigint[]) from public, anon, authenticated;
grant execute on function public.os_bling_abertas(bigint[]) to service_role;

-- Liga a rotina de 5 em 5 minutos.
create or replace function public.ligar_atualizacao_os_bling(p_url text, p_usuario uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_url !~ '^https?://[^ ]+$' then
    raise exception 'URL inválida';
  end if;
  update public.atualizacao_os_bling
     set ligada = true, url = p_url, ligada_por = p_usuario, ultimo_erro = null, atualizado_em = now()
   where id = 1;
  perform cron.schedule('atualizar-situacoes-os', '*/5 * * * *', 'select public.disparar_atualizacao_os_bling()');
end;
$$;
revoke execute on function public.ligar_atualizacao_os_bling(text, uuid) from public, anon, authenticated;
grant execute on function public.ligar_atualizacao_os_bling(text, uuid) to service_role;

create or replace function public.desligar_atualizacao_os_bling()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.atualizacao_os_bling set ligada = false, atualizado_em = now() where id = 1;
  if exists (select 1 from cron.job where jobname = 'atualizar-situacoes-os') then
    perform cron.unschedule('atualizar-situacoes-os');
  end if;
end;
$$;
revoke execute on function public.desligar_atualizacao_os_bling() from public, anon, authenticated;
grant execute on function public.desligar_atualizacao_os_bling() to service_role;

-- Chamado pela rotina: se está ligada e nenhuma rodada em andamento, chama o sistema.
create or replace function public.disparar_atualizacao_os_bling()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.atualizacao_os_bling;
begin
  select * into v from public.atualizacao_os_bling where id = 1;
  if not found or not v.ligada or v.url is null then
    return;
  end if;
  if v.em_execucao_desde is not null and v.em_execucao_desde > now() - interval '4 minutes' then
    return;
  end if;
  perform net.http_post(
    url := v.url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-atualizacao-segredo', v.segredo),
    body := '{}'::jsonb,
    timeout_milliseconds := 240000
  );
end;
$$;
revoke execute on function public.disparar_atualizacao_os_bling() from public, anon, authenticated;
