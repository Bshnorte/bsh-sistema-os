#!/usr/bin/env bash
# Teste do SQL das marcas Skil e DeWalt num Postgres 16 VAZIO, sem Supabase. Apaga e recria "marcas_teste".
# Uso: PGHOST=/tmp/pgt PGPORT=55432 PGUSER=postgres bash testes/marcas-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=marcas_teste
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
P() { psql -q -X -A -t -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
falhas=0
confere() { if [ "$2" == "$3" ]; then echo "ok   $1"; else echo "FALHA $1: esperado [$2], veio [$3]"; falhas=$((falhas + 1)); fi; }
tenta() { if P -c "$1" >/dev/null 2>&1; then echo aceitou; else echo recusou; fi; }
for r in anon authenticated service_role; do P -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = '$r') then create role $r nologin; end if; end \$\$"; done
P <<'S'
create function public.eh_usuario_ativo() returns boolean language sql as 'select true';
create table public.biblioteca_versoes (id uuid primary key default gen_random_uuid(), fabricante text not null check (fabricante in ('Bosch', 'Makita')), modelo text not null, codigo_produto text not null, tensao text not null default '', apelidos text[] not null default '{}', unique (fabricante, codigo_produto));
create table public.biblioteca_pecas (versao_id uuid references public.biblioteca_versoes (id) on delete cascade, codigo text, codigo_formatado text, nome text, substituto_codigo text, substituto_formatado text, substituto_nome text);
create table public.biblioteca_documento_paginas (documento_id text, texto text);
create table public.makita_lotes (id uuid primary key, situacao text, tipo text);
create table public.makita_itens (lote_id uuid, chave text, codigo text, alternativo text, status text, descricao text);
create table public.os_bling_itens (tipo text, codigo text, nome text);
insert into public.biblioteca_versoes (fabricante, modelo, codigo_produto, tensao, apelidos) values
 ('Bosch', 'SKIL 4400', 'F012440001', '127V', '{SKIL4400,4400SKIL}'), ('Bosch', 'SKIL 4400', 'F012440002', '220V', '{SKIL4400,4400SKIL}'),
 ('Bosch', 'GWS 850', '3601C775D0', '127V', '{GWS850}'), ('Makita', 'HR2470', 'HR2470127V', '127V', '{HR2470}');
insert into public.biblioteca_pecas select id, 'VELHA' || left(codigo_produto, 5) || right(codigo_produto, 2), '', 'PECA', 'NOVA' || left(codigo_produto, 5) || right(codigo_produto, 2), '', '' from public.biblioteca_versoes;
S
P -f supabase/migrations/20261217010000_pecas_de_para.sql >/dev/null
confere "antes: a biblioteca recusava Skil" recusou "$(tenta "insert into biblioteca_versoes (fabricante, modelo, codigo_produto) values ('Skil', 'X', 'XXXX')")"
M=supabase/migrations/20270103010000_marcas_skil_dewalt.sql
P -f $M >/dev/null 2>&1; P -f $M >/dev/null 2>&1
confere "Skil 4400 corrigida, rodando duas vezes" "Skil|4400|F012440001|{SKIL4400,4400SKIL,4400};Skil|4400|F012440002|{SKIL4400,4400SKIL,4400}" "$(P -c "select string_agg(fabricante||'|'||modelo||'|'||codigo_produto||'|'||apelidos::text, ';' order by codigo_produto) from biblioteca_versoes where codigo_produto like 'F01%'")"
confere "as outras não mudam e nenhuma peça some" "Bosch|GWS 850;Makita|HR2470;4" "$(P -c "select string_agg(fabricante||'|'||modelo, ';' order by modelo) || ';' || (select count(*) from biblioteca_pecas) from biblioteca_versoes where codigo_produto not like 'F01%'")"
confere "aceita DeWalt" aceitou "$(tenta "insert into biblioteca_versoes (fabricante, modelo, codigo_produto) values ('DeWalt', 'D25133', 'D25133')")"
confere "marca fora da lista continua recusada" recusou "$(tenta "insert into biblioteca_versoes (fabricante, modelo, codigo_produto) values ('Vonder', 'X', 'XXXX')")"
P -c "select recarregar_pecas_de_para()" >/dev/null
confere "de/para: Skil como a Bosch, Makita só no modelo" "Bosch|vista_bosch|;Makita|vista_makita|HR2470;Skil|vista_bosch|" "$(P -c "select string_agg(distinct fabricante||'|'||fonte||'|'||coalesce(modelo,''), ';') from pecas_de_para")"
confere "só o servidor roda o de/para" recusou "$(tenta "set role authenticated; select recarregar_pecas_de_para()")"
[ $falhas -eq 0 ] && echo "Tudo certo." || { echo "$falhas FALHA(S)"; exit 1; }
