#!/usr/bin/env bash
# Teste do SQL das entradas de compra num Postgres 16 VAZIO, sem Supabase. Apaga e recria "entradas_teste".
# Uso: PGHOST=/tmp/pgt PGPORT=55432 PGUSER=postgres bash testes/entradas-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=entradas_teste
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
P() { psql -q -X -A -t -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
falhas=0
confere() { if [ "$2" == "$3" ]; then echo "ok   $1"; else echo "FALHA $1: esperado [$2], veio [$3]"; falhas=$((falhas + 1)); fi; }
tenta() { if P -c "$1" >/dev/null 2>&1; then echo aceitou; else echo recusou; fi; }
for r in anon authenticated service_role; do P -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = '$r') then create role $r nologin; end if; end \$\$"; done
P <<'S'
create table public.usuarios (id uuid primary key);
create table public.compras_itens (id bigint primary key);
create table public.chavinha_mensagens (id uuid primary key default gen_random_uuid(), fio_id uuid, autor_id uuid, texto text, recebido_em timestamptz, recebido_por uuid, resolvido_em timestamptz, resolvido_por uuid);
insert into public.usuarios values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
insert into public.compras_itens values (1), (2);
S
M=supabase/migrations/20261226050000_compras_entradas.sql
P -f $M >/dev/null 2>&1; P -f $M >/dev/null 2>&1
confere "roda duas vezes e começa vazia" 0 "$(P -c "select count(*) from compras_entradas")"
R=00000000-0000-0000-0000-000000000001; O=00000000-0000-0000-0000-000000000002
P -c "insert into chavinha_mensagens (id, autor_id, fio_id, texto) values ('10000000-0000-0000-0000-000000000001','$R',null,'sistema'), ('10000000-0000-0000-0000-000000000002','$O',null,'pessoa'), ('10000000-0000-0000-0000-000000000003','$R',null,'outra')"
IDS="array['10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002']::uuid[]"
confere "encerra só a mensagem do sistema" 1 "$(P -c "select chavinha_encerrar_sistema('$R', $IDS)")"
confere "a da pessoa e a que não foi pedida seguem abertas" "outra,pessoa" "$(P -c "select string_agg(texto, ',' order by texto) from chavinha_mensagens where resolvido_em is null")"
confere "repetir não muda nada" 0 "$(P -c "select chavinha_encerrar_sistema('$R', $IDS)")"
confere "situação que não existe" recusou "$(tenta "insert into compras_entradas (item_id, situacao) values (1, 'x')")"
confere "servidor grava" aceitou "$(tenta "set role service_role; insert into compras_entradas (item_id) values (1)")"
confere "usuário não lê" recusou "$(tenta "set role authenticated; select * from compras_entradas")"
confere "usuário não encerra aviso" recusou "$(tenta "set role authenticated; select chavinha_encerrar_sistema('$R', $IDS)")"
P -c "delete from compras_itens where id = 1"
confere "item apagado leva a entrada" 0 "$(P -c "select count(*) from compras_entradas")"
[ "$falhas" == 0 ] && echo "TUDO OK" || { echo "$falhas falha(s)"; exit 1; }
