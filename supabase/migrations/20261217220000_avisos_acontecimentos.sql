-- BSH Pulse · aviso dos acontecimentos CRÍTICOS pela Chavinha
-- (plano BSH Pulse v0.2; gestor pediu "críticos na frequência da sincronização", 17/12/2026).
--
-- A tela Mapa vivo calcula os acontecimentos a cada abertura (sem gravar nada). Esta migração
-- acrescenta só o que é preciso para AVISAR sem repetir:
--
-- * bi_avisos: um registro por acontecimento crítico já tratado (chave = regra|OS|quando foi visto).
--   enviado = false marca a "linha de base": o que já existia na 1ª rodada não é avisado, para não
--   despejar avisos antigos de uma vez.
-- * chavinha_aviso_sistema: igual a chavinha_aviso_robo, mas com a tela de origem (aqui /mapa-vivo).
-- * Rotina 'avisos-bi' nos minutos 4, 9, 14... (logo depois da atualização das OS, que roda em
--   3, 8, 13...). Usa o mesmo endereço e segredo da atualização das OS; se ela estiver desligada,
--   os avisos também ficam parados.
--
-- Só crítico vira aviso (hoje: "Valor caiu depois de aprovada"). Oportunidade nunca é aviso
-- crítico (decisão do gestor, 17/12/2026). Nada é escrito no Bling.
--
-- Desfazer:
--   select cron.unschedule('avisos-bi') where exists (select 1 from cron.job where jobname = 'avisos-bi');
--   drop function if exists public.disparar_avisos_bi();
--   drop function if exists public.chavinha_aviso_sistema(uuid, uuid, text, text, text, text);
--   drop table if exists public.bi_avisos;

create table public.bi_avisos (
  chave      text primary key check (char_length(chave) <= 300),
  regra      text not null,
  bling_ids  bigint[] not null default '{}',
  titulo     text not null,
  enviado    boolean not null,
  criado_em  timestamptz not null default now()
);
comment on table public.bi_avisos is 'Acontecimentos críticos já avisados pela Chavinha (BSH Pulse). enviado=false = linha de base, não avisado.';
alter table public.bi_avisos enable row level security;
revoke all on public.bi_avisos from anon, authenticated;
grant select, insert on public.bi_avisos to service_role;

-- Aviso da Chavinha mandado pelo sistema, com a tela de origem.
create or replace function public.chavinha_aviso_sistema(p_robo uuid, p_para uuid, p_texto text, p_nivel text, p_os text, p_tela text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_nivel not in ('normal', 'urgente', 'critico') then raise exception 'Nível inválido.'; end if;
  insert into public.chavinha_mensagens (autor_id, para_usuario_id, nivel, texto, os_numero, tela)
  values (p_robo, p_para, p_nivel, left(btrim(p_texto), 1000),
          nullif(regexp_replace(coalesce(p_os, ''), '[^0-9]', '', 'g'), ''), left(nullif(btrim(coalesce(p_tela, '')), ''), 200))
  returning id into v_id;
  insert into public.chavinha_lidas (mensagem_id, usuario_id) values (v_id, p_robo) on conflict do nothing;
  return v_id;
end;
$$;
revoke execute on function public.chavinha_aviso_sistema(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.chavinha_aviso_sistema(uuid, uuid, text, text, text, text) to service_role;

-- Chamado pela rotina: pede ao sistema para conferir os acontecimentos críticos.
create or replace function public.disparar_avisos_bi()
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
    url := replace(v.url, '/api/importacao/situacoes', '/api/bi/avisos/rotina'),
    headers := jsonb_build_object('content-type', 'application/json', 'x-atualizacao-segredo', v.segredo),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;
revoke execute on function public.disparar_avisos_bi() from public, anon, authenticated;
grant execute on function public.disparar_avisos_bi() to service_role;

select cron.schedule('avisos-bi', '4-59/5 * * * *', 'select public.disparar_avisos_bi()');
