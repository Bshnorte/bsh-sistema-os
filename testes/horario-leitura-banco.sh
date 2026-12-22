#!/usr/bin/env bash
# Teste do horário da leitura do Bling num Postgres 16 VAZIO, sem Supabase.
# Simula um dia inteiro da rotina (minutos 3, 8, 13...) e confere as rodadas em hora de Manaus.
# Apaga e recria o banco "horario_teste".
# Uso: PGHOST=/tmp/pgt PGPORT=55432 PGUSER=postgres bash testes/horario-leitura-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=horario_teste
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
P() { psql -q -X -A -t -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
falhas=0
confere() { if [ "$2" == "$3" ]; then echo "ok   $1"; else echo "FALHA $1: esperado [$2], veio [$3]"; falhas=$((falhas + 1)); fi; }
P <<'SQL' >/dev/null
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create table public.atualizacao_os_bling (id int primary key, ligada boolean, url text, segredo text, em_execucao_desde timestamptz);
insert into public.atualizacao_os_bling values (1, true, 'https://exemplo.test', 'x', null);
create schema net;
create table net.chamadas (em timestamptz default now());
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint
  language sql as $$ insert into net.chamadas default values; select 1::bigint $$;
SQL
P -f supabase/migrations/20261222020000_horario_leitura_bling.sql >/dev/null
P -f supabase/migrations/20261222020000_horario_leitura_bling.sql >/dev/null
P <<'SQL' >/dev/null
create view rodadas as
  select to_char(t at time zone 'America/Manaus', 'HH24:MI') h
  from generate_series(timestamptz '2026-12-23 00:03-04', '2026-12-23 23:58-04', interval '5 min') t
  where public.na_hora_da_leitura_bling(t + interval '2 seconds');
SQL
confere "dia: primeira e última" "07:43 17:28 118" "$(P -c "select min(h)||' '||max(h)||' '||count(*) from rodadas where h < '17:30'")"
confere "noite: de 20 em 20 min" "17:33 17:53 18:13 18:33 18:53 19:13 19:33 19:53 20:13 20:33 20:53" "$(P -c "select string_agg(h, ' ' order by h) from rodadas where h >= '17:30'")"
P -c "select public.disparar_atualizacao_os_bling()" >/dev/null
confere "a rotina só chama o sistema na hora certa" "$(P -c "select public.na_hora_da_leitura_bling()::int")" "$(P -c "select count(*) from net.chamadas")"
[ "$falhas" == 0 ] && echo "TUDO OK" || { echo "$falhas falha(s)"; exit 1; }
