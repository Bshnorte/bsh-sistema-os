#!/usr/bin/env bash
# Teste da migração dos avisos críticos do Mapa vivo num Postgres 16 VAZIO, sem Supabase:
# imita o mínimo (usuarios, chavinha_mensagens/lidas, atualizacao_os_bling, cron e net) e confere
# a tabela bi_avisos, o aviso pela Chavinha com a tela /mapa-vivo e a rotina. Dados FICTÍCIOS.
#
# Uso: PGHOST=/tmp/pgt PGPORT=55432 PGUSER=postgres bash testes/avisos-bi-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=avisos_bi_teste
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
P() { psql -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
V() { psql -X -A -t -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
falhas=0
confere() { if [ "$2" == "$3" ]; then echo "ok   $1"; else echo "FALHA $1: esperado [$2], veio [$3]"; falhas=$((falhas + 1)); fi; }

P <<'SQL' >/dev/null
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create table public.usuarios (id uuid primary key, nome text);
create table public.chavinha_mensagens (id uuid primary key default gen_random_uuid(), autor_id uuid, para_usuario_id uuid, nivel text, texto text, os_numero text, tela text);
create table public.chavinha_lidas (mensagem_id uuid references public.chavinha_mensagens (id), usuario_id uuid, primary key (mensagem_id, usuario_id));
create table public.atualizacao_os_bling (id int primary key, ligada boolean, url text, segredo text);
create schema cron; create table cron.job (jobname text, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $f$ insert into cron.job values (n, s, c); select 1::bigint $f$;
create schema net; create table net.chamadas (url text, headers jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $f$ insert into net.chamadas values (url, headers); select 1::bigint $f$;
insert into public.usuarios values ('00000000-0000-0000-0000-000000000001', 'Robô'), ('00000000-0000-0000-0000-000000000002', 'Gestor');
SQL
P -f supabase/migrations/20261217220000_avisos_acontecimentos.sql >/dev/null

confere "rotina agendada nos minutos 4, 9, 14..." "4-59/5 * * * *" "$(V "select schedule from cron.job where jobname = 'avisos-bi'")"
confere "RLS ligado em bi_avisos" "t" "$(V "select relrowsecurity from pg_class where relname = 'bi_avisos'")"
confere "anon não lê bi_avisos" "f" "$(V "select has_table_privilege('anon', 'public.bi_avisos', 'select')")"
confere "anon não chama o aviso" "f" "$(V "select has_function_privilege('anon', 'public.chavinha_aviso_sistema(uuid,uuid,text,text,text,text)', 'execute')")"

V "select public.chavinha_aviso_sistema('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'CRÍTICO · Valor caiu na OS 95001.', 'critico', '95001', '/mapa-vivo')" >/dev/null
confere "aviso gravado com nível, OS e tela" "critico|95001|/mapa-vivo" "$(V "select nivel || '|' || os_numero || '|' || tela from public.chavinha_mensagens")"
confere "robô já marcou como lido (só o gestor fica pendente)" "1" "$(V "select count(*) from public.chavinha_lidas")"
confere "nível inválido recusado" "erro" "$(V "select public.chavinha_aviso_sistema('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'x', 'alto', null, null)" 2>/dev/null || echo erro)"

V "insert into public.bi_avisos (chave, regra, titulo, enviado) values ('valor_caiu|1|t', 'valor_caiu', 'x', true)" >/dev/null
confere "mesma chave não grava duas vezes" "erro" "$(V "insert into public.bi_avisos (chave, regra, titulo, enviado) values ('valor_caiu|1|t', 'valor_caiu', 'x', true)" 2>/dev/null || echo erro)"

V "select public.disparar_avisos_bi()" >/dev/null
confere "rotina parada se a atualização das OS não está configurada" "0" "$(V "select count(*) from net.chamadas")"
V "insert into public.atualizacao_os_bling values (1, true, 'https://exemplo.invalid/api/importacao/situacoes', 'segredo-ficticio')" >/dev/null
V "select public.disparar_avisos_bi()" >/dev/null
confere "rotina chama /api/bi/avisos/rotina com o segredo" "https://exemplo.invalid/api/bi/avisos/rotina|segredo-ficticio" "$(V "select url || '|' || (headers ->> 'x-atualizacao-segredo') from net.chamadas")"
V "update public.atualizacao_os_bling set ligada = false" >/dev/null; V "select public.disparar_avisos_bi()" >/dev/null
confere "atualização desligada = avisos parados" "1" "$(V "select count(*) from net.chamadas")"

psql -q -d postgres -c "drop database $DB" >/dev/null
if [ $falhas -gt 0 ]; then echo "$falhas falha(s)"; exit 1; fi
echo "Tudo certo."
