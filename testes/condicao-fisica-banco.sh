#!/usr/bin/env bash
# Condição física com notas (27/12/2026) num Postgres 16 VAZIO, sem Supabase: aplica as migrações da
# entrada e abre uma OS com a escala nova e outra com a antiga. Nenhuma migração nova é necessária.
# Dados FICTÍCIOS. Apaga e recria o banco "condicao_teste".
# Uso: PGHOST=/tmp/pgt PGPORT=55432 PGUSER=postgres bash testes/condicao-fisica-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=condicao_teste
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
P() { psql -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
V() { psql -X -A -t -q -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
falhas=0
confere() { if [ "$2" == "$3" ]; then echo "OK    $1"; else echo "FALHA $1: esperado [$2], veio [$3]"; falhas=$((falhas + 1)); fi; }
P >/dev/null <<'SQL'
do $$ declare r text; begin
  foreach r in array array['anon','authenticated','service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if;
  end loop; end $$;
create schema auth; create schema extensions; create schema storage;
grant usage on schema auth, extensions, storage to public;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
SQL
for m in 20261206210000 20261206230000 20261207000000 20261207010000 20261207020000 20261207030000 20261207040000; do P -f supabase/migrations/${m}_*.sql >/dev/null 2>&1 || { echo "FALHA na migração $m"; P -f supabase/migrations/${m}_*.sql 2>&1 | grep -m2 ERROR; exit 1; }; done
P >/dev/null <<'SQL'
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000001', 'teste@exemplo.com');
insert into public.clientes (id, nome, celular) values ('00000000-0000-0000-0000-0000000000c1', 'Cliente Teste', '92999990001');
insert into public.maquinas (id, cliente_id, tipo, marca, modelo, tensao, numero_serie) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', 'Martelete', 'Makita', 'HR2470', '220V', 'TESTE-1');
SQL
U="set teste.uid = '00000000-0000-0000-0000-000000000001';"
abrir() { # valores da condição em SQL
  V "$U insert into public.ordens_servico (cliente_id, maquina_id, tipo_atendimento, defeito_relatado, condicao, acessorios_nenhum, valor_servico, servico_descricao)
     values ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000a1','normal','não liga',$1,true,95,'Manutenção') returning id;" | tail -1
}
novo="array['Carcaça: 0','Cabo e plugue: N/A','Componentes metálicos externos: Não avaliado','Parafusos e fixações: 10','Limpeza e contaminação: 7','Conservação estética geral: 5','Defeito: Oxidação']"
n=$(abrir "$novo"); a=$(abrir "array['Carcaça: Riscada','Cabo: Bom']"); z=$(abrir "'{}'")
for o in "$n" "$a"; do V "$U select public.registrar_ciencia('$o')" >/dev/null 2>&1 || true; V "$U select public.abrir_os('$o')" >/dev/null 2>&1 || true; done
confere "OS com notas abre no banco" "aguardando_bling" "$(V "select situacao from public.ordens_servico where id='$n'")"
confere "notas, N/A e Não avaliado gravados como marcados" "t" "$(V "select condicao = $novo from public.ordens_servico where id='$n'")"
confere "média pela consulta ao banco (0, 10, 7 e 5), só números" "5.5" "$(V "select round(avg(split_part(c, ': ', 2)::numeric), 1) from public.ordens_servico, unnest(condicao) c where id='$n' and c ~ ': [0-9]+\$'")"
confere "OS com a avaliação antiga continua igual" "Carcaça: Riscada|Cabo: Bom" "$(V "select array_to_string(condicao, '|') from public.ordens_servico where id='$a'")"
confere "avaliação antiga não tem número" "0" "$(V "select count(*) from public.ordens_servico, unnest(condicao) c where id='$a' and c ~ ': [0-9]+\$'")"
erro=$(V "$U select public.abrir_os('$z')" 2>&1 || true)
confere "sem condição nenhuma o banco não abre a OS" "1" "$(grep -c 'condição física' <<<"$erro")"
[ $falhas == 0 ] && echo "Tudo certo." || { echo "$falhas falha(s)."; exit 1; }
