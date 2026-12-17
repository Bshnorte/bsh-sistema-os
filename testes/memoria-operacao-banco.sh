#!/usr/bin/env bash
# Teste da fase 0 (memória da operação) num Postgres 16 VAZIO, sem Supabase:
# cria uma imitação mínima de os_bling, aplica a migração do histórico de situações e a da
# memória da operação, e confere o livro de mudanças, a origem (sistema x Bling) e as fotos.
# Dados FICTÍCIOS. Apaga e recria o banco "memoria_teste".
#
# Uso: PGHOST=/tmp/pgt PGPORT=55432 PGUSER=postgres bash testes/memoria-operacao-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=memoria_teste
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
P() { psql -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
V() { psql -X -A -t -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
falhas=0
confere() { # nome esperado obtido
  if [ "$2" == "$3" ]; then echo "ok   $1"; else echo "FALHA $1: esperado [$2], veio [$3]"; falhas=$((falhas + 1)); fi
}

P <<'SQL' >/dev/null
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create function public.eh_usuario_ativo() returns boolean language sql stable as $$ select true $$;
create table public.os_bling (
  bling_id bigint primary key, numero text not null, contato_bling_id bigint, data date, data_conclusao date,
  situacao_id bigint, situacao_nome text, equipamento text, numero_serie text, problema text, observacoes_servico text,
  servicos jsonb not null default '[]', pecas jsonb not null default '[]', total numeric(12,2), lido_em timestamptz not null default now(),
  origem text not null default 'leitura', importado_em timestamptz, cliente_id uuid, observacoes text, observacoes_internas text,
  data_prevista date, bruto jsonb);
SQL
P -f supabase/migrations/20261211010000_historico_situacoes_os.sql >/dev/null
P -f supabase/migrations/20261217130000_memoria_operacao.sql >/dev/null

# OS fictícia, leitura completa (com bruto)
P <<'SQL' >/dev/null
insert into public.os_bling (bling_id, numero, data, situacao_id, situacao_nome, total, pecas, servicos, observacoes_internas, bruto)
values (1, '90001', '2026-12-15', 635, 'Orçada', 700,
  '[{"codigo":"A1","nome":"Induzido","quantidade":1,"valor":500}]', '[{"codigo":"S1","nome":"Mão de obra","quantidade":1,"valor":200}]',
  E'cliente pediu urgência\r\nPAGAMENTO: NA RETIRADA',
  '{"desconto":{"valor":0,"unidade":"REAL"},"vendedor":{"id":11},"totalPecas":500,"totalServicos":200,"parcelas":[],"dataSaida":"0000-00-00","tecnico":""}');
insert into public.os_bling (bling_id, numero, data, situacao_id, situacao_nome, total) values (2, '90002', '2026-12-16', 42609, 'Aguardando aprovação', 300);
insert into public.os_bling (bling_id, numero, data, situacao_id, situacao_nome, total) values (3, '80003', '2026-10-01', 641, 'Finalizada', 150);
SQL
confere "OS nova não gera mudança" "0" "$(V "select count(*) from os_bling_mudancas")"
confere "marcas das obs" '{"PAGAMENTO": "PAGAMENTO: NA RETIRADA"}' "$(V "select marcas_obs_internas(observacoes_internas) from os_bling where bling_id=1")"

# Releitura sem mudança: nada
P -c "update os_bling set lido_em = now() + interval '1 min', total = 700.00 where bling_id = 1" >/dev/null
confere "releitura igual não grava" "0" "$(V "select count(*) from os_bling_mudancas")"

# Mudança feita direto no Bling: valor, desconto e linha PAGAMENTO
P <<'SQL' >/dev/null
update os_bling set total = 600, bruto = jsonb_set(bruto, '{desconto}', '{"valor":100,"unidade":"REAL"}'),
  observacoes_internas = E'cliente pediu urgência\nPAGAMENTO: PAGO' where bling_id = 1;
SQL
confere "3 campos mudaram" "desconto,obs:PAGAMENTO,total" "$(V "select string_agg(campo, ',' order by campo) from os_bling_mudancas")"
confere "valor antes/depois" "700.00>600.00" "$(V "select antes||'>'||depois from os_bling_mudancas where campo='total'")"
confere "origem Bling" "bling" "$(V "select string_agg(distinct origem, ',') from os_bling_mudancas")"
confere "texto do pagamento" "PAGAMENTO: PAGO" "$(V "select depois from os_bling_mudancas where campo='obs:PAGAMENTO'")"

# Leitura curta (sem bruto, sem obs): não compara desconto nem obs, mas compara a data combinada
P -c "update os_bling set bruto = null, observacoes_internas = null, data_prevista = '2026-12-20' where bling_id = 1" >/dev/null
confere "leitura curta só data combinada" "data_prevista" "$(V "select string_agg(campo, ',') from os_bling_mudancas where id > 3")"

# Troca de peça com o mesmo total (caso do rotor)
P -c "update os_bling set pecas = '[{\"codigo\":\"B2\",\"nome\":\"Induzido 220V\",\"quantidade\":1,\"valor\":500}]' where bling_id = 1" >/dev/null
confere "troca de peça vista" "A1 x1 R\$500>B2 x1 R\$500" "$(V "select antes||'>'||depois from os_bling_mudancas where campo='pecas'")"

# Escrita do sistema: situação e mudança marcadas como "sistema"
P <<'SQL' >/dev/null
insert into escritas_bling (bling_id, metodo, caminho, status) values (2, 'PATCH', '/ordens/servico/2/situacoes/968721', 200);
update os_bling set situacao_id = 968721, situacao_nome = 'Aguardando consultor', total = 320 where bling_id = 2;
SQL
confere "situação pelo sistema" "1" "$(V "select count(*) from os_bling_situacoes where bling_id=2 and origem='mudanca' and escrita_id is not null")"
confere "valor pelo sistema" "sistema" "$(V "select origem from os_bling_mudancas where bling_id=2 and campo='total'")"

# Escrita antiga (mais de 60 min) não conta
P <<'SQL' >/dev/null
update escritas_bling set em = now() - interval '2 hours';
update os_bling set situacao_id = 449531, situacao_nome = 'Liberado Para Negociação' where bling_id = 2;
SQL
confere "situação direto no Bling" "1" "$(V "select count(*) from os_bling_situacoes where bling_id=2 and situacao_id=449531 and escrita_id is null")"

# Fotos
P -c "update os_bling_situacoes set visto_em = date_trunc('hour', now()) - interval '30 minutes' where origem='mudanca'" >/dev/null
P -c "delete from os_fotos_hora; delete from os_fotos_dia" >/dev/null
confere "foto hora: linhas" "4" "$(V "select tirar_foto_hora_os()")"
confere "foto hora: Orçada 1 OS R\$600" "1|600.00" "$(V "select qtd||'|'||valor from os_fotos_hora where situacao_id=635")"
confere "foto hora: entradas/saídas" "1|1" "$(V "select entraram||'|'||sairam from os_fotos_hora where situacao_id=968721")"
confere "foto hora repetida não duplica" "0" "$(V "select tirar_foto_hora_os()")"
confere "foto dia: só abertas" "2" "$(V "select tirar_foto_dia_os()")"
confere "foto dia: leitura curta fica sem pagamento" "|1|" "$(V "select coalesce(pagamento,'')||'|'||count(*) over ()||'|'||coalesce(desconto,'') from os_fotos_dia where bling_id=1")"
confere "foto dia repetida atualiza" "2" "$(V "select tirar_foto_dia_os()")"
confere "foto dia sem duplicar" "2" "$(V "select count(*) from os_fotos_dia")"

# Ninguém de fora lê
confere "authenticated não lê o livro" "f" "$(V "select has_table_privilege('authenticated', 'os_bling_mudancas', 'select')")"

echo
if [ "$falhas" -gt 0 ]; then echo "$falhas falha(s)"; exit 1; fi
echo "Todos os testes da memória da operação passaram."
