-- Leitura rápida das OS da programação e "O que mudou" (gestor, 26/12/2026: "pode programar fazendo tudo").
-- SOMENTE LEITURA no Bling. Segunda a sexta das 7:15 às 17:30 e sábado das 7:15 às 12:00, a cada 1 minuto, o
-- banco chama o sistema, que pede ao Bling a lista das OS da programação e lê só o que mudou. A rotina de 5 em
-- 5 minutos continua igual. Liga e desliga junto com ela, no Diagnóstico.
-- Nenhum dado atual muda. Pode rodar de novo sem problema.
--
-- Desfazer:
--   select cron.unschedule('leitura-rapida-programacao');
--   drop function if exists public.disparar_leitura_rapida(); drop function if exists public.na_hora_da_leitura_rapida(timestamptz);
--   drop table if exists public.leitura_rapida; drop table if exists public.programacao_visto;

begin;

create table if not exists public.leitura_rapida (
  id                 int primary key default 1 check (id = 1),
  em_execucao_desde  timestamptz,
  ultima_em          timestamptz,
  ultima_ok_em       timestamptz,
  ultimo_resultado   jsonb,
  ultimo_erro        text,
  rodadas            int not null default 0,
  chamadas           bigint not null default 0
);
comment on table public.leitura_rapida is 'Leitura de 1 em 1 minuto das OS da programação (uma linha só). Só o servidor lê e grava.';
insert into public.leitura_rapida (id) values (1) on conflict (id) do nothing;

-- Até quando cada pessoa já viu as novidades da programação (botão "Entendi").
create table if not exists public.programacao_visto (
  usuario_id  uuid primary key references public.usuarios (id) on delete cascade,
  visto_em    timestamptz not null default now()
);

alter table public.leitura_rapida enable row level security;
alter table public.programacao_visto enable row level security;
revoke all on public.leitura_rapida, public.programacao_visto from anon, authenticated, public;
grant select, insert, update on public.leitura_rapida, public.programacao_visto to service_role;

create or replace function public.na_hora_da_leitura_rapida(p_em timestamptz default now())
returns boolean
language sql
stable
set search_path = ''
as $$
  select case extract(isodow from t)::int
    when 7 then false
    when 6 then t::time >= time '07:15' and t::time < time '12:00'
    else t::time >= time '07:15' and t::time < time '17:30'
  end
  from (select p_em at time zone 'America/Manaus' as t) x;
$$;
revoke execute on function public.na_hora_da_leitura_rapida(timestamptz) from public, anon, authenticated;

create or replace function public.disparar_leitura_rapida()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.atualizacao_os_bling;
begin
  if not public.na_hora_da_leitura_rapida() then
    return;
  end if;
  select * into v from public.atualizacao_os_bling where id = 1;
  if not found or not v.ligada or v.url is null then
    return;
  end if;
  perform net.http_post(
    url := replace(v.url, '/api/importacao/situacoes', '/api/importacao/programacao'),
    headers := jsonb_build_object('content-type', 'application/json', 'x-atualizacao-segredo', v.segredo),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
end;
$$;
revoke execute on function public.disparar_leitura_rapida() from public, anon, authenticated;

-- Horas em UTC: 11 a 21 = 7h às 17h59 de Manaus. A função acima confere o horário exato.
select cron.schedule('leitura-rapida-programacao', '* 11-21 * * 1-6', 'select public.disparar_leitura_rapida()');

commit;
notify pgrst, 'reload schema';
