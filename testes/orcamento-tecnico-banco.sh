#!/usr/bin/env bash
# Orçamento técnico (20270111010000) num Postgres 16 VAZIO, com dados FICTÍCIOS: rascunho, versões, edição
# simultânea, fila por OS, retomada depois de queda, localização e autorização. Apaga e recria "orcamento_teste".
# Uso: PGHOST=/tmp/pgt PGPORT=55432 PGUSER=postgres bash testes/orcamento-tecnico-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=orcamento_teste
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
P() { psql -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
V() { psql -X -A -t -q -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
E() { local s; s=$(psql -X -A -t -d "$DB" -c "$1" 2>&1 >/dev/null || true); [ -n "$s" ] && echo "$s" | sed -n 's/^ERROR: *//p' | head -1 || echo "SEM ERRO"; }
falhas=0
c() { if [ "$2" == "$3" ]; then echo "ok   $1"; else echo "FALHA $1: esperado [$2], veio [$3]"; falhas=$((falhas + 1)); fi; }
P <<'SQL' >/dev/null
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create table public.usuarios (id uuid primary key);
create table public.os_bling (bling_id bigint primary key);
create table public.revisoes_ia (id bigint primary key);
create table public.parametros_loja (chave text primary key, valor jsonb);
insert into public.os_bling values (1), (2), (3);
SQL
M=supabase/migrations/20270111010000_orcamento_tecnico.sql
P -f $M >/dev/null; P -f $M >/dev/null 2>&1; echo "ok   migração roda duas vezes"
novo() { V "insert into public.orcamentos_tecnicos (bling_id, numero, conteudo, base) values ($1, '$1', '{}', '{}')"; }
novo 1; novo 2; novo 3
c "aba A pega a edição" "A" "$(V "select editor from public.orc_editar(1, 'A', null, 'Ana')")"
c "aba B não pega enquanto A edita" "A" "$(V "select editor from public.orc_editar(1, 'B', null, 'Beto')")"
c "salva e sobe a revisão" "1" "$(V "select public.orc_salvar(1, 'A', 0, '{\"x\":1}')")"
c "o mesmo envio repetido não é conflito" "1" "$(V "select public.orc_salvar(1, 'A', 0, '{\"x\":1}')")"
c "cópia velha é recusada" "ORC_REVISAO_VELHA" "$(E "select public.orc_salvar(1, 'A', 0, '{\"x\":2}')")"
c "quem não edita não salva" "ORC_OUTRO_EDITOR" "$(E "select public.orc_salvar(1, 'B', 1, '{\"x\":2}')")"
V "update public.orcamentos_tecnicos set editor_ate = now() - interval '1 minute' where bling_id = 1"
c "edição vencida passa para B" "B" "$(V "select editor from public.orc_editar(1, 'B', null, 'Beto')")"
c "A perdeu a edição" "ORC_OUTRO_EDITOR" "$(E "select public.orc_salvar(1, 'A', 1, '{\"x\":2}')")"
c "gestor assume à força" "G" "$(V "select editor from public.orc_editar(1, 'G', null, 'Gestor', true)")"
concluir() { V "select public.orc_concluir($1, '$2', null, 'Técnico', $3, '{\"x\":$4}', '{}', 'imp$4', 100, '[{\"uid\":\"a\"}]')"; }
v1=$(concluir 1 G 1 9)
c "concluir cria versão, fila e estado" "concluido|fila|1|1" "$(V "select estado, envio, versao, pendencias from public.orcamentos_tecnicos where bling_id = 1")"
c "concluído não salva mais" "ORC_CONCLUIDO" "$(E "select public.orc_salvar(1, 'G', 2, '{}')")"
c "versão não muda" "Versão de orçamento não pode ser alterada nem apagada." "$(E "update public.orcamento_versoes set total = 1")"
c "versão não é apagada" "Versão de orçamento não pode ser alterada nem apagada." "$(E "delete from public.orcamento_versoes")"
f1=$(V "select id from public.fila_pegar('w1')")
c "segundo programa não pega a mesma OS" "" "$(V "select id from public.fila_pegar('w2')")"
c "outro recurso não pega a vez da OS" "f" "$(V "select public.os_trava_pegar(1, 'revisao')")"
c "reabrir espera o envio" "ORC_ENVIANDO" "$(E "select public.orc_reabrir(1, 'A', null, 'Ana', null, null)")"
V "update public.os_travas set ate = now() - interval '1 second'"
c "queda: o envio volta a ser entregue" "$f1|2" "$(V "select id, tentativas from public.fila_pegar('w2')")"
c "quem perdeu a vez não fecha" "f" "$(V "select public.fila_fechar($f1, 'w1', 'feito', null, 0, null)")"
c "falha agenda nova tentativa" "t" "$(V "select public.fila_fechar($f1, 'w2', 'pendente', 'Bling fora', 5, null)")"
c "antes da hora não entrega" "" "$(V "select id from public.fila_pegar('w2')")"
V "update public.os_fila set proxima_em = now()"
V "select public.fila_pegar('w3')" >/dev/null; V "select public.fila_fechar($f1, 'w3', 'feito', null, 0, null)" >/dev/null
c "feito confirma o orçamento e solta a vez" "confirmado|0" "$(V "select envio, (select count(*) from public.os_travas) from public.orcamentos_tecnicos where bling_id = 1")"
V "select public.os_autorizar(1, null, 'imp9', 100, '{}', null, 'Consultor')" >/dev/null
c "autorização liga à versão" "$v1" "$(V "select versao_id from public.os_autorizacoes where anulada_em is null")"
c "mesma impressão não cria versão comercial" "" "$(V "select public.orc_versao_comercial(1, 'Bling', '{}', '{}', 'imp9', 100)")"
V "select public.orc_versao_comercial(1, 'Bling', '{}', '{}', 'outra', 90)" >/dev/null
c "mudança no Bling cria versão e anula a autorização" "2|comercial|0" "$(V "select versao, tipo, (select count(*) from public.os_autorizacoes where anulada_em is null) from public.orcamento_versoes order by versao desc limit 1")"
c "versão técnica original continua" "tecnica|imp9" "$(V "select tipo, impressao from public.orcamento_versoes where versao = 1")"
V "select public.orc_reabrir(1, 'A', null, 'Ana', null, '{\"b\":1}')"; concluir 1 A 3 10 >/dev/null
c "reabrir e concluir de novo" "3|fila" "$(V "select versao, envio from public.orcamentos_tecnicos where bling_id = 1")"
c "posição nova entra na fila" "t" "$(V "select public.os_local_mudar(1, 'Ana', null, ' b-03 ', true)")"
c "posição igual não repete" "f" "$(V "select public.os_local_mudar(1, 'Ana', null, 'B-03', true)")"
V "select public.os_local_mudar(1, 'Ana', null, 'C-07', true)" >/dev/null
c "histórico da posição, um envio só" "B-03,C-07|1" "$(V "select string_agg(local, ',' order by id), (select count(*) from public.os_fila where tipo = 'obs') from public.os_localizacoes")"
c "na mesma OS, o orçamento vai antes da posição" "orcamento" "$(V "select tipo from public.fila_pegar('w4')")"
# dez programas ao mesmo tempo: cada OS é entregue uma vez só
V "delete from public.os_travas; update public.os_fila set estado = 'cancelado'" ; for i in 2 3; do V "select public.os_local_mudar($i, 'x', null, 'A-01', true)" >/dev/null; done
for i in $(seq 10); do V "select bling_id from public.fila_pegar('p$i')" & done > /tmp/orc-par.txt; wait
c "dez ao mesmo tempo, sem repetir OS" "2 3" "$(sort -n /tmp/orc-par.txt | grep . | xargs)"
c "usuário comum não lê" "f" "$(V "select has_table_privilege('authenticated', 'public.os_autorizacoes', 'select')")"
c "usuário comum não executa" "f" "$(V "select has_function_privilege('authenticated', 'public.fila_pegar(text,bigint)', 'execute')")"
[ $falhas = 0 ] && echo "TUDO OK" || { echo "$falhas falha(s)"; exit 1; }
