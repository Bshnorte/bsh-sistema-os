-- Rotina de atualização das OS fora dos minutos do Make (gestor, 15/12/2026).
-- O robô de orçamento do Make (a cada 15 min) costuma começar entre 0 e 2 min depois
-- de um múltiplo de 5 min, exatamente quando a nossa rotina (*/5) lia o Bling: o Make
-- tomava erro 429 (limite de 3 pedidos/s) e ficava pausado 20 min (12 de 16 rodadas
-- em 15/12). A rotina passa a rodar nos minutos 3, 8, 13, ... e a rodada termina em ~1,5 min.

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
  perform cron.schedule('atualizar-situacoes-os', '3-59/5 * * * *', 'select public.disparar_atualizacao_os_bling()');
end;
$$;
revoke execute on function public.ligar_atualizacao_os_bling(text, uuid) from public, anon, authenticated;
grant execute on function public.ligar_atualizacao_os_bling(text, uuid) to service_role;

-- Se a rotina já está ligada, muda o horário dela agora (mesmo nome = substitui).
do $$
begin
  if exists (select 1 from cron.job where jobname = 'atualizar-situacoes-os') then
    perform cron.schedule('atualizar-situacoes-os', '3-59/5 * * * *', 'select public.disparar_atualizacao_os_bling()');
  end if;
end;
$$;
