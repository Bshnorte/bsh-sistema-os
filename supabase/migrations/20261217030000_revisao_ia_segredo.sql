-- Correção (17/12/2026): a rotina da revisão da IA chamava o sistema SEM o segredo
-- (x-atualizacao-segredo), então nenhuma OS era revisada automaticamente.
-- 17/12 ~13:30 UTC: a chamada às vezes falha na conexão ("HTTP2 framing layer", ~3 de 4 vezes
-- de manhã), então a rotina passa a rodar a cada 2 minutos (a revisão é idempotente: OS já
-- revisada ou em andamento não entra de novo). Já aplicado no bsh-os-dev; este arquivo só registra.
create or replace function public.disparar_revisao_ia()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.atualizacao_os_bling;
begin
  select * into v from public.atualizacao_os_bling where id = 1;
  if not found or v.url is null or not v.ligada then
    return;
  end if;
  perform net.http_post(
    url := replace(v.url, '/api/importacao/situacoes', '/api/revisao-ia/rotina'),
    headers := jsonb_build_object('content-type', 'application/json', 'x-atualizacao-segredo', v.segredo),
    body := '{}'::jsonb,
    timeout_milliseconds := 240000
  );
end;
$$;
revoke execute on function public.disparar_revisao_ia() from public, anon, authenticated;
grant execute on function public.disparar_revisao_ia() to service_role;

select cron.alter_job((select jobid from cron.job where jobname = 'revisao-ia'), schedule := '*/2 * * * *');
