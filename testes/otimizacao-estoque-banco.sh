#!/usr/bin/env bash
# Teste do SQL da otimização de estoque num Postgres 16 VAZIO, sem Supabase. Apaga e recria "otimizacao_teste".
# Uso: PGHOST=/tmp/pgt PGPORT=55432 PGUSER=postgres bash testes/otimizacao-estoque-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=otimizacao_teste
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
P() { psql -q -X -A -t -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
falhas=0
confere() { if [ "$2" == "$3" ]; then echo "ok   $1"; else echo "FALHA $1: esperado [$2], veio [$3]"; falhas=$((falhas + 1)); fi; }
for r in anon authenticated service_role; do P -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = '$r') then create role $r nologin; end if; end \$\$"; done
M=supabase/migrations/20261226030000_otimizacao_estoque.sql
P -f $M >/dev/null 2>&1; P -f $M >/dev/null 2>&1
foto() { P -c "select public.gravar_foto_estoque('$1', '$2')"; }
confere "primeira foto" ok "$(foto 2026-12-26 '[{"id":1,"codigo":"A","nome":"a","saldo":10},{"id":2,"codigo":"B","nome":"b","saldo":0},{"id":3,"codigo":"A","nome":"a2","saldo":4}]')"
confere "a primeira é só o ponto de partida" 0 "$(P -c "select count(*) from estoque_saidas")"
confere "uma por dia" ja "$(foto 2026-12-26 '[{"id":1,"codigo":"A","nome":"a","saldo":1}]')"
confere "segunda foto" ok "$(foto 2026-12-28 '[{"id":1,"codigo":"A","nome":"a","saldo":7},{"id":2,"codigo":"B","nome":"b","saldo":-1},{"id":3,"codigo":"A","nome":"a2","saldo":9},{"id":4,"codigo":"C","nome":"c","saldo":5}]')"
confere "saída = o que baixou; entrada e peça nova não contam" "A 3.000,B 1.000" "$(P -c "select string_agg(codigo||' '||quantidade, ',' order by codigo) from estoque_saidas where dia='2026-12-28'")"
if P -c "select public.gravar_foto_estoque('2026-12-29', '[]')" >/dev/null 2>&1; then r=aceitou; else r=recusou; fi; confere "foto vazia" recusou "$r"
confere "locais por produto e por código" 3 "$(P -c "select public.gravar_locais_estoque('[{\"id\":2,\"local\":\"H388\"},{\"codigo\":\"A\",\"local\":\"G1 PT4 *\"}]')")"
confere "primeira leitura não é mudança" 0 "$(P -c "select count(*) from estoque_mudancas")"
P -c "select public.gravar_locais_estoque('[{\"id\":2,\"local\":\"G3 PT98\"}]')" >/dev/null
confere "mudança de lugar fica guardada" "H388>G3 PT98" "$(P -c "select de||'>'||para from estoque_mudancas")"
confere "mês do relatório" 1 "$(P -c "select public.gravar_saidas_mes('2026-11-15', '[{\"codigo\":\"A\",\"quantidade\":5},{\"codigo\":\"A\",\"quantidade\":2},{\"codigo\":\"\",\"quantidade\":9}]')")"
P -c "select public.gravar_saidas_mes('2026-11-01', '[{\"codigo\":\"A\",\"quantidade\":6}]')" >/dev/null
confere "mandar de novo troca, não soma" 6.000 "$(P -c "select sum(quantidade) from estoque_saidas where dia='2026-11-01'")"
if P -c "select public.gravar_saidas_mes('2027-01-01', '[{\"codigo\":\"A\",\"quantidade\":6}]')" >/dev/null 2>&1; then r=aceitou; else r=recusou; fi; confere "mês da leitura diária não aceita relatório" recusou "$r"
confere "tela: peças com local, saldo somado" "A 16.000 G1 PT4 *|B -1.000 G3 PT98" "$(P -c "select string_agg((x->>0)||' '||(x->>3)||' '||(x->>2), '|' order by x->>0) from jsonb_array_elements(public.giro_estoque()->'pecas') x")"
confere "tela: falta ler" 1 "$(P -c "select public.giro_estoque()->>'semLer'")"
P -c "set role anon; select 1" >/dev/null; if P -c "set role anon; select public.giro_estoque()" >/dev/null 2>&1; then r=abriu; else r=fechado; fi; confere "sem acesso fora do servidor" fechado "$r"
if P -c "insert into estoque_arrumacao values ('G9',1,2,3)" >/dev/null 2>&1; then r=aceitou; else r=recusou; fi; confere "prateleira que não existe" recusou "$r"
[ "$falhas" == 0 ] && echo "TUDO OK" || { echo "$falhas falha(s)"; exit 1; }
