#!/usr/bin/env bash
# Teste da migração do aviso de falha (Chavinha) num Postgres 16 VAZIO, sem Supabase. Dados FICTÍCIOS.
# Repete o estado real: usuarios sem acesso para o servidor -> aviso impossível; depois da migração -> chega.
#
# Uso: PGHOST=/tmp/pgt PGPORT=55432 PGUSER=postgres bash testes/aviso-falha-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=aviso_falha_teste
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
P() { psql -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
V() { psql -X -q -A -t -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
falhas=0
confere() { if [ "$2" == "$3" ]; then echo "ok   $1"; else echo "FALHA $1: esperado [$2], veio [$3]"; falhas=$((falhas + 1)); fi; }

P <<'SQL' >/dev/null
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create table public.usuarios (id uuid primary key, nome text, perfil text, ativo boolean);
alter table public.usuarios enable row level security;
grant select on public.usuarios to authenticated;
create table public.chavinha_mensagens (id uuid primary key default gen_random_uuid(), autor_id uuid, para_usuario_id uuid, nivel text, texto text, os_numero text, tela text);
create table public.chavinha_lidas (mensagem_id uuid references public.chavinha_mensagens (id), usuario_id uuid, primary key (mensagem_id, usuario_id));
insert into public.usuarios values ('00000000-0000-0000-0000-000000000001', 'BSH Flow', 'vendedor', false), ('00000000-0000-0000-0000-000000000002', 'Gestor', 'gestor', true);
SQL
confere "antes: o servidor não lê usuarios (causa do problema)" "erro" "$(V "set role service_role; select count(*) from public.usuarios" 2>/dev/null || echo erro)"
P -f supabase/migrations/20261223010000_aviso_falha_chavinha.sql >/dev/null
P -f supabase/migrations/20261223010000_aviso_falha_chavinha.sql >/dev/null
confere "depois (rodada 2 vezes): o servidor lê usuarios" "2" "$(V "set role service_role; select count(*) from public.usuarios")"
confere "servidor não apaga usuarios" "f" "$(V "select has_table_privilege('service_role', 'public.usuarios', 'delete')")"
confere "logado continua sem alterar usuarios" "f" "$(V "select has_table_privilege('authenticated', 'public.usuarios', 'update')")"
confere "visitante continua sem ler usuarios" "f" "$(V "select has_table_privilege('anon', 'public.usuarios', 'select')")"
AVISO="select public.chavinha_aviso_sistema('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'Falha no envio ao cliente da OS 99999: teste', 'normal', '99999', '/bling-gravar')"
V "set role service_role; $AVISO" >/dev/null
confere "aviso gravado para o gestor, com OS e tela" "Gestor|normal|99999|/bling-gravar" "$(V "select u.nome || '|' || m.nivel || '|' || m.os_numero || '|' || m.tela from public.chavinha_mensagens m join public.usuarios u on u.id = m.para_usuario_id")"
confere "gestor ainda não leu (fica no contador)" "0" "$(V "select count(*) from public.chavinha_lidas where usuario_id = '00000000-0000-0000-0000-000000000002'")"
confere "logado não manda em nome do sistema" "erro" "$(V "set role authenticated; $AVISO" 2>/dev/null || echo erro)"

psql -q -d postgres -c "drop database $DB" >/dev/null
if [ $falhas -gt 0 ]; then echo "$falhas falha(s)"; exit 1; fi
echo "Tudo certo."
