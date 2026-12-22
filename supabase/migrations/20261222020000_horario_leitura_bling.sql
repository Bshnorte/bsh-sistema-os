-- Horário da leitura automática das OS do Bling (gestor, 22/12/2026), hora de Manaus:
--   7:43 às 17:28   a cada 5 min  (minutos 3, 8, 13...; pedido: 7:45 às 17:30)
--   17:33 às 20:53  a cada 20 min (minutos 13, 33, 53; pedido: 17:30 às 21:00)
--   depois          nada até a manhã seguinte
-- Vale todos os dias. A rotina do banco continua acordando nos minutos 3, 8, 13... e só
-- chama o sistema quando está na hora. Os minutos 13, 33 e 53 ficam 3 min depois dos horários
-- em que o robô de orçamento do Make roda à noite (18:30, 19:00...), por causa do limite de
-- 3 pedidos/s do Bling. O botão "Atualizar agora" e a releitura ao abrir a OS não têm horário.
-- Pode rodar de novo sem problema.

create or replace function public.na_hora_da_leitura_bling(p_em timestamptz default now())
returns boolean
language sql
stable
set search_path = ''
as $$
  select case
    when h >= time '07:43' and h < time '17:30' then true
    when h >= time '17:30' and h < time '21:00' then
      -- folga de 4 min: se o banco atrasar um pouco, a rodada ainda vale
      mod(extract(minute from h)::int + 7, 20) < 5
    else false
  end
  from (select (p_em at time zone 'America/Manaus')::time as h) t;
$$;
revoke execute on function public.na_hora_da_leitura_bling(timestamptz) from public, anon, authenticated;

-- Igual à anterior (20261209010000), só com a conferência do horário.
create or replace function public.disparar_atualizacao_os_bling()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.atualizacao_os_bling;
begin
  if not public.na_hora_da_leitura_bling() then
    return;
  end if;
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
