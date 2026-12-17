-- Correção (17/12/2026): a rotina da revisão da IA chamava o sistema SEM o segredo
-- (x-atualizacao-segredo), então nenhuma OS era revisada automaticamente.
-- Já aplicado no bsh-os-dev em 17/12 ~04:10 UTC; este arquivo só registra.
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
    timeout_milliseconds := 290000
  );
end;
$$;
revoke execute on function public.disparar_revisao_ia() from public, anon, authenticated;
grant execute on function public.disparar_revisao_ia() to service_role;
