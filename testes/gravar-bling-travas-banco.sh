#!/usr/bin/env bash
# Travas da gravação de OS no Bling (20/12/2026) num Postgres 16 VAZIO, sem Supabase:
# imitação mínima de ordens_servico/usuarios/eventos, aplica a migração do pedaço 5 e a das travas,
# e confere: tentativa sem resposta NUNCA é liberada pelo relógio; só liberar_gravacao_bling (depois de
# conferir no Bling) solta; número de OS não se repete entre gravações vivas; uma OS do sistema não liga
# a duas OS do Bling. Dados FICTÍCIOS. Apaga e recria o banco "travas_teste".
#
# Uso: PGHOST=/tmp/pgt PGPORT=55432 PGUSER=postgres bash testes/gravar-bling-travas-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=travas_teste
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
P() { psql -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
V() { psql -X -A -t -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
# Erro esperado: devolve a mensagem (sem o prefixo do psql), ou "SEM ERRO".
E() { local s; s=$(psql -X -A -t -d "$DB" -c "$1" 2>&1 >/dev/null || true); [ -n "$s" ] && echo "$s" | sed -n 's/^ERROR: *//p' | head -1 || echo "SEM ERRO"; }
falhas=0
confere() { if [ "$2" == "$3" ]; then echo "ok   $1"; else echo "FALHA $1: esperado [$2], veio [$3]"; falhas=$((falhas + 1)); fi; }
contem() { if [[ "$3" == *"$2"* ]]; then echo "ok   $1"; else echo "FALHA $1: esperado conter [$2], veio [$3]"; falhas=$((falhas + 1)); fi; }

P <<'SQL' >/dev/null
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create table public.usuarios (id uuid primary key);
create table public.clientes (id uuid primary key default gen_random_uuid());
create table public.maquinas (id uuid primary key default gen_random_uuid());
create table public.ordens_servico (
  id uuid primary key default gen_random_uuid(), codigo text not null, situacao text not null default 'aguardando_bling',
  cliente_id uuid references public.clientes (id), maquina_id uuid references public.maquinas (id),
  bling_os_id bigint, bling_numero text);
create table public.eventos (id bigint generated always as identity primary key, tipo text not null, cliente_id uuid, maquina_id uuid,
  ordem_id uuid, usuario_id uuid, dados jsonb not null default '{}', criado_em timestamptz not null default now());
insert into public.usuarios values ('00000000-0000-0000-0000-000000000001');
insert into public.ordens_servico (id, codigo) values
  ('10000000-0000-0000-0000-000000000001', 'ATD-000901'),
  ('10000000-0000-0000-0000-000000000002', 'ATD-000902');
SQL
P -f supabase/migrations/20261216030000_gravar_os_bling.sql >/dev/null
P -f supabase/migrations/20261220020000_gravar_bling_travas.sql >/dev/null

U="'00000000-0000-0000-0000-000000000001'"
O1="'10000000-0000-0000-0000-000000000001'"
O2="'10000000-0000-0000-0000-000000000002'"

g1=$(V "select public.reservar_gravacao_bling($O1, $U, false, '{\"numero\":\"95100\"}')")
confere "1ª reserva devolve a tentativa" "1" "$g1"
contem "clique duplo recusado" "em andamento ou sem resposta" "$(E "select public.reservar_gravacao_bling($O1, $U, false, '{\"numero\":\"95101\"}')")"

# Função morreu no meio: 'enviando' de 1 hora atrás. Antes (3 min) liberava; agora NÃO.
V "update public.gravacoes_bling set criado_em = now() - interval '1 hour' where id = $g1; update public.ordens_servico set bling_gravando_em = now() - interval '1 hour' where id = $O1" >/dev/null
contem "tentativa pendurada há 1 h continua travando (sem relógio)" "sem resposta" "$(E "select public.reservar_gravacao_bling($O1, $U, false, '{\"numero\":\"95101\"}')")"

# Incerta também trava.
V "select public.soltar_gravacao_bling($O1, $g1, true, 504, 'Bling 504')" >/dev/null
confere "504 vira incerta" "incerta" "$(V "select situacao from public.gravacoes_bling where id = $g1")"
contem "incerta trava nova tentativa" "ficou incerta" "$(E "select public.reservar_gravacao_bling($O1, $U, false, '{\"numero\":\"95101\"}')")"

# Outra OS não pode usar o número tentado enquanto ele está vivo (incerta).
contem "número vivo de outra gravação recusado" "acabou de ser usado" "$(E "select public.reservar_gravacao_bling($O2, $U, false, '{\"numero\":\"95100\"}')")"

# Conferido no Bling: não foi criada -> libera.
V "select public.liberar_gravacao_bling($O1, $g1, 'Conferência automática: não existe OS nº 95100 no Bling', null)" >/dev/null
confere "liberada vira nao_criada" "nao_criada" "$(V "select situacao from public.gravacoes_bling where id = $g1")"
confere "trava de andamento limpa" "t" "$(V "select bling_gravando_em is null from public.ordens_servico where id = $O1")"
confere "evento de não criada registrado" "1" "$(V "select count(*) from public.eventos where tipo = 'gravacao_bling_nao_criada'")"
contem "liberar duas vezes recusado" "já foi resolvida" "$(E "select public.liberar_gravacao_bling($O1, $g1, 'de novo', null)")"

# Agora o número 95100 está livre (nao_criada não conta) e a OS pode tentar de novo.
g2=$(V "select public.reservar_gravacao_bling($O1, $U, false, '{\"numero\":\"95100\"}')")
confere "depois de conferida, nova tentativa liberada (mesmo número livre)" "2" "$g2"
V "select public.registrar_os_bling($O1, 777, '95100', 'Em aberto', $U, false, $g2)" >/dev/null
confere "gravada: tentativa ok" "ok" "$(V "select situacao from public.gravacoes_bling where id = $g2")"
confere "gravada: OS ligada" "777|95100" "$(V "select bling_os_id || '|' || bling_numero from public.ordens_servico where id = $O1")"
contem "OS já no Bling não reserva de novo" "já está no Bling" "$(E "select public.reservar_gravacao_bling($O1, $U, false, '{\"numero\":\"95102\"}')")"
contem "não liga a uma segunda OS do Bling" "já está ligada a outra OS do Bling" "$(E "select public.registrar_os_bling($O1, 888, '95101', 'Em aberto', $U, false, $g2)")"
V "select public.registrar_os_bling($O1, 777, '95100', 'Em aberto', $U, false, $g2)" >/dev/null
confere "religar à MESMA OS não duplica evento" "1" "$(V "select count(*) from public.eventos where tipo = 'os_gravada_bling'")"

# Número já gravado (ok) também não pode ser reusado por outra OS; índice segura mesmo sem a função.
contem "número já gravado recusado para outra OS" "acabou de ser usado" "$(E "select public.reservar_gravacao_bling($O2, $U, false, '{\"numero\":\"95100\"}')")"
contem "índice único segura inserção direta" "gravacoes_bling_numero_vivo" "$(E "insert into public.gravacoes_bling (ordem_id, acao, situacao, corpo) values ($O2, 'criar', 'enviando', '{\"numero\":\"95100\"}')")"

# Conferência guardada.
V "update public.gravacoes_bling set conferencia = 'divergente', conferencia_detalhe = '[{\"campo\":\"Total da OS\"}]' where id = $g2" >/dev/null
contem "conferência só aceita valores conhecidos" "violates check constraint" "$(E "update public.gravacoes_bling set conferencia = 'talvez' where id = $g2")"

# Só o servidor executa as funções.
confere "authenticated não executa liberar" "f" "$(V "select has_function_privilege('authenticated', 'public.liberar_gravacao_bling(uuid, bigint, text, uuid)', 'execute')")"
confere "service_role executa liberar" "t" "$(V "select has_function_privilege('service_role', 'public.liberar_gravacao_bling(uuid, bigint, text, uuid)', 'execute')")"

echo
if [ "$falhas" -eq 0 ]; then echo "Tudo certo."; else echo "$falhas falha(s)."; exit 1; fi
