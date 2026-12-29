#!/usr/bin/env bash
# SQL do inventário no Supabase LOCAL (container supabase_db_bsh-sistema-os), numa cópia vazia do banco. Dados fictícios.
# Uso: bash testes/inventario-banco.sh
set -euo pipefail
cd "$(dirname "$0")/.."
C=${CONTAINER:-supabase_db_bsh-sistema-os}; DB=inventario_teste
A() { docker exec -i "$C" psql -U postgres -q -X -A -t -v ON_ERROR_STOP=1 "$@"; }
P() { A -d $DB "$@"; }
A -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
falhas=0; n=0
confere() { n=$((n+1)); if [ "$2" == "$3" ]; then echo "ok   $1"; else echo "FALHA $1: esperado [$2], veio [$3]"; falhas=$((falhas + 1)); fi; }
P <<'S'
create type perfil_usuario as enum ('gestor','vendedor','pcp');
create table usuarios (id uuid primary key, nome text, perfil perfil_usuario, ativo boolean default true);
insert into usuarios values ('00000000-0000-0000-0000-000000000001','Gestor','gestor'),('00000000-0000-0000-0000-000000000002','Ana','pcp'),('00000000-0000-0000-0000-000000000003','Bia','pcp'),('00000000-0000-0000-0000-000000000004','Sem acesso','vendedor');
create table estoque_pecas (produto_id bigint primary key, local text, local_lido_em timestamptz);
insert into estoque_pecas values (1,'LOC 1',now()),(2,'LOC 1 *',now()),(3,'LOC 8',now()),(4,'',now()),(5,'1',now()),(6,'GAV 2',now()-interval '3 days');
create table os_bling (bling_id bigint primary key, numero text); create table os_bling_itens (os_bling_id bigint, codigo text, nome text);
insert into os_bling values (9,'95000'); insert into os_bling_itens values (9,'ZZ-9','Peça só da OS');
S
P < supabase/migrations/20270104010000_inventario.sql 2>/dev/null; P < supabase/migrations/20270104010000_inventario.sql 2>/dev/null
for i in 1 2; do P < supabase/migrations/20270105010000_inventario_loja_aberta.sql 2>/dev/null; done
G="'00000000-0000-0000-0000-000000000001'"; ANA="'00000000-0000-0000-0000-000000000002'"; BIA="'00000000-0000-0000-0000-000000000003'"; V="'00000000-0000-0000-0000-000000000004'"
u() { echo "'10000000-0000-0000-0000-$(printf %012d "$1")'"; }
q() { P -c "select $1" 2>&1 | grep -v '^CONTEXT\|^PL/pgSQL' || true; }
confere "gestor cria" t "$(q "inventario_criar($G,'Teste',true)->>'ok' = 'true'")"
confere "um por vez" JA_EXISTE "$(q "inventario_criar($G,'Outro',false)->>'erro'")"
confere "quem não é gestor não cria" "ERROR:  INV_SEM_ACESSO" "$(q "inventario_criar($ANA,'X',false)")"
q "inventario_acesso($G,$ANA,true), inventario_acesso($G,$BIA,true)" >/dev/null
q "inventario_base_produtos($G,1,'[{\"id\":1,\"codigo\":\"X-1\",\"nome\":\"Sku X\",\"classificacao\":\"inventariar\"},{\"id\":2,\"codigo\":\"B2\",\"nome\":\"Escova cortês\",\"classificacao\":\"inventariar\"},{\"id\":3,\"codigo\":\"C3\",\"nome\":\"Rotor\",\"classificacao\":\"inventariar\"},{\"id\":4,\"codigo\":\"D4\",\"nome\":\"Sem lugar\",\"classificacao\":\"inventariar\"},{\"id\":5,\"codigo\":\"E5\",\"nome\":\"Kit\",\"classificacao\":\"duvidoso\"},{\"id\":6,\"codigo\":\"F6\",\"nome\":\"Era GAV\",\"classificacao\":\"inventariar\"},{\"id\":7,\"codigo\":\"SV\",\"nome\":\"Serviço\",\"classificacao\":\"servico\"}]')" >/dev/null
confere "GAV antigo é relido" "[6]" "$(q "inventario_base_estado(1)->'proximosLocais'")"
confere "não monta sem os saldos" BASE_INCOMPLETA "$(q "inventario_base_montar($G,1,'[]','[]','[]')->>'erro'")"
q "inventario_base_saldos($G,1,'[{\"id\":1,\"saldo\":9},{\"id\":2,\"saldo\":0},{\"id\":3,\"saldo\":-1},{\"id\":4,\"saldo\":1},{\"id\":5,\"saldo\":0},{\"id\":6,\"saldo\":2}]'), inventario_base_locais($G,1,'[{\"id\":6,\"local\":\"LOC 2\"}]')" >/dev/null
confere "não abre sem montar" BASE_INCOMPLETA "$(q "inventario_status($G,1,'aberta')->>'erro'")"
MONTA="inventario_base_montar($G,1,'[{\"grupo\":\"LOC\",\"localizacao\":\"LOC 1\",\"tipo\":\"posicao\",\"ordem\":1},{\"grupo\":\"LOC\",\"localizacao\":\"LOC 2\",\"tipo\":\"posicao\",\"ordem\":2},{\"grupo\":\"LOC\",\"localizacao\":\"LOC 5\",\"tipo\":\"posicao\",\"ordem\":3},{\"grupo\":\"LOC\",\"localizacao\":\"LOC 8\",\"tipo\":\"posicao\",\"ordem\":4},{\"grupo\":\"OUTRAS\",\"localizacao\":\"1\",\"tipo\":\"posicao\",\"ordem\":5},{\"grupo\":\"SACOLAS\",\"localizacao\":\"S3\",\"tipo\":\"sacola\",\"ordem\":6,\"os\":\"95000\"},{\"grupo\":\"SEM\",\"localizacao\":\"SEM\",\"tipo\":\"sem_local\",\"ordem\":9}]','[{\"original\":\"LOC 1\",\"normalizada\":\"LOC 1\",\"posicao\":\"LOC 1\"},{\"original\":\"LOC 1 *\",\"normalizada\":\"LOC 1\",\"posicao\":\"LOC 1\"},{\"original\":\"LOC 2\",\"normalizada\":\"LOC 2\",\"posicao\":\"LOC 2\"},{\"original\":\"LOC 8\",\"normalizada\":\"LOC 8\",\"posicao\":\"LOC 8\"},{\"original\":\"1\",\"normalizada\":\"1\",\"posicao\":\"1\"},{\"original\":\"\",\"normalizada\":\"\",\"posicao\":\"SEM\"}]','[{\"posicao\":\"S3\",\"os\":\"95000\",\"chave\":\"X1\",\"qtd\":4,\"no_saldo\":true,\"origem\":\"Estoque\"},{\"posicao\":\"S3\",\"os\":\"95000\",\"chave\":\"C3\",\"qtd\":1,\"no_saldo\":false,\"origem\":\"Hunter\"},{\"posicao\":\"S3\",\"os\":\"95000\",\"chave\":\"ZZ9\",\"qtd\":1,\"no_saldo\":true,\"origem\":\"Estoque\"}]')"
confere "monta" '{"ok": true}' "$(q "$MONTA")"; confere "monta de novo" '{"ok": true}' "$(q "$MONTA")"
confere "peça de sacola sem cadastro" "Peça só da OS sem_cadastro" "$(P -c "select descricao||' '||classificacao from inventario_produtos where produto_id_bling is null")"
o() { P -c "select id from inventario_posicoes where localizacao='$1'"; }; p() { P -c "select id from inventario_produtos where sku='$1'"; }
L1=$(o "LOC 1"); L2=$(o "LOC 2"); L5=$(o "LOC 5"); L8=$(o "LOC 8"); UM=$(o 1); S3=$(o S3); SEM=$(o SEM); X=$(p X-1); B=$(p B2); R=$(p C3); D=$(p D4); F=$(p F6)
confere "não conta antes de abrir" SESSAO_FECHADA "$(q "inventario_contar($(u 1),$ANA,$L1,$X,2,0)->>'erro'")"
confere "abre" '{"ok": true}' "$(q "inventario_status($G,1,'aberta')")"
c() { P -c "select coalesce((select trim_scale(quantidade_contada)::text from inventario_contagens where posicao_id=$1 and produto_id=$2),'pendente')"; }
confere "sem acesso não conta" "ERROR:  INV_SEM_ACESSO" "$(q "inventario_contar($(u 1),$V,$L1,$X,2,0)")"
confere "base não muda depois de aberta" 1 "$(P -c "update inventario_produtos set saldo_bling=1" 2>&1 | grep -c 'não muda')"
confere "base não se apaga" 1 "$(P -c "delete from inventario_sacolas_base" 2>&1 | grep -c 'não muda')"
q "inventario_contar($(u 2),$ANA,$L1,$X,2,0)" >/dev/null; confere "conta 2" 2 "$(c $L1 $X)"; confere "não contado é pendente" pendente "$(c $L1 $B)"
confere "clique repetido vale uma vez" "true 1" "$(q "inventario_contar($(u 2),$ANA,$L1,$X,2,0)->>'repetida'") $(P -c "select versao from inventario_contagens where produto_id=$X")"
confere "outra pessoa com a tela velha" "CONFLITO 2" "$(q "(r->>'erro')||' '||(r->'atual'->>'qtd')::numeric::int from inventario_contar($(u 3),$BIA,$L1,$X,7,0) r")"
confere "conclui e zera o que falta" "true 1" "$(q "(r->>'ok')||' '||(r->>'zeros') from inventario_concluir($(u 4),$ANA,$L1) r")"; confere "zero automático" 0 "$(c $L1 $B)"
confere "concluída não volta a pendente" POSICAO_CONCLUIDA "$(q "inventario_contar($(u 5),$ANA,$L1,$X,null,1)->>'erro'")"
confere "posição vazia" "true 0" "$(q "(r->>'ok')||' '||(r->>'zeros') from inventario_concluir($(u 6),$ANA,$L5) r")"
# Exemplo do documento: 3 do SKU X achadas na LOC 8, a casa é a LOC 1, já concluída com 2.
RP="inventario_reposicionar($(u 7),$ANA,$X,$L8,$L1,3,false,'fora do lugar')"
confere "devolve para concluída" aplicado "$(q "$RP->>'status'")"; confere "LOC 1 vai de 2 para 5" 5 "$(c $L1 $X)"; confere "LOC 1 continua concluída" concluida "$(P -c "select status from inventario_posicoes where id=$L1")"; confere "nada na LOC 8" pendente "$(c $L8 $X)"
confere "devolução repetida não soma" "true 5" "$(q "$RP->>'repetida'") $(c $L1 $X)"
confere "registro completo" "2>5 LOC 8>LOC 1 3 fora do lugar Ana" "$(P -c "select trim_scale(destino_antes)||'>'||trim_scale(destino_depois)||' '||a.localizacao||'>'||b.localizacao||' '||trim_scale(quantidade)||' '||observacao||' '||r.operador_nome from inventario_reposicionamentos r join inventario_posicoes a on a.id=posicao_origem join inventario_posicoes b on b.id=posicao_destino")"
# Já contadas na origem: desconta.
q "inventario_contar($(u 8),$BIA,$L8,$B,4,0)" >/dev/null
confere "não tira mais do que foi contado" ORIGEM_INSUFICIENTE "$(q "inventario_reposicionar($(u 9),$BIA,$B,$L8,$L1,5,true,'')->>'erro'")"
q "inventario_reposicionar($(u 10),$BIA,$B,$L8,$L1,3,true,'')" >/dev/null; confere "desconta da origem e soma no destino" "1 3" "$(c $L8 $B) $(c $L1 $B)"
# Destino ainda não contado.
confere "destino pendente" pendente "$(q "inventario_reposicionar($(u 11),$BIA,$F,$L8,$L2,2,false,'')->>'status'")"; confere "não soma antes" pendente "$(c $L2 $F)"
confere "não fecha perdendo a peça" FALTA_CONTAR_DEVOLVIDAS "$(q "inventario_concluir($(u 12),$BIA,$L2)->>'erro'")"
q "inventario_contar($(u 13),$BIA,$L2,$F,2,0)" >/dev/null; confere "contagem inclui, não soma duas vezes" "2 conferido" "$(c $L2 $F) $(P -c "select status from inventario_reposicionamentos where produto_id=$F")"
q "inventario_contar($(u 14),$BIA,$L2,$F,null,1)" >/dev/null; confere "apagou a contagem, volta a esperar" FALTA_CONTAR_DEVOLVIDAS "$(q "inventario_concluir($(u 15),$BIA,$L2)->>'erro'")"
q "inventario_contar($(u 16),$BIA,$L2,$F,2,0)" >/dev/null; q "inventario_concluir($(u 17),$BIA,$L2)" >/dev/null
confere "SKU já contado em posição aberta: soma" "aplicado 2" "$(q "inventario_contar($(u 18),$ANA,$UM,$R,1,0)->>'ok'" >/dev/null; q "inventario_contar($(u 19),$ANA,$L8,$R,1,0)" >/dev/null; q "inventario_reposicionar($(u 20),$ANA,$R,$UM,$L8,1,true,'')->>'status'") $(c $L8 $R)"
confere "correção em posição concluída" "4 correcao" "$(q "inventario_contar($(u 21),$BIA,$L1,$X,4,2)" >/dev/null; c $L1 $X) $(P -c "select tipo_evento from inventario_historico where operacao=$(u 21)")"
confere "reabrir desfaz só os zeros automáticos" "1 em_contagem" "$(q "inventario_concluir($(u 22),$ANA,$L8)" >/dev/null; q "inventario_reabrir($(u 23),$ANA,$L8)" >/dev/null; c $L8 $B) $(P -c "select status from inventario_posicoes where id=$L8")"
q "inventario_concluir($(u 24),$ANA,$L8)" >/dev/null
confere "sem localização por último" SEM_LOCAL_POR_ULTIMO "$(q "inventario_concluir($(u 25),$ANA,$SEM)->>'erro'")"
# Sacola: esperava 4 do X, achou 3; a peça do Hunter não está no saldo.
q "inventario_contar($(u 26),$ANA,$S3,$X,3,0)" >/dev/null; q "inventario_contar($(u 27),$ANA,$S3,$R,1,0)" >/dev/null; q "inventario_concluir($(u 28),$ANA,$S3)" >/dev/null
# Loja aberta: cada contagem guarda o saldo do Bling da hora. ler POS PRODUTO SALDO SEPARADO ESPERADO FORA
ver() { P -c "select versao from inventario_contagens where posicao_id=$1 and produto_id=$2"; }
ler() { q "inventario_leituras_gravar($ANA,1,jsonb_build_array(jsonb_build_object('pos',$1,'produto',$2,'versao',${7:-$(ver $1 $2)},'saldo',$3,'separado',$4,'esperado',$5,'fora',$6)))->>'lidos'"; }
div() { P -c "select coalesce(trim_scale(divergencia)::text,'falta ler') from inventario_contas(1) where produto_id=$1"; }
confere "sem o saldo da hora não há divergência" "falta ler" "$(div $X)"
confere "leitura de contagem que já mudou não vale" 0 "$(ler $L1 $X 9 4 0 0 1)"
ler $L1 $X 9 4 0 0 >/dev/null; ler $S3 $X null 4 4 0 >/dev/null;
for a in $UM $L8; do ler $a $R -1 0 0 0 >/dev/null; done; ler $S3 $R null 0 0 1 >/dev/null; q "inventario_leituras_gravar($ANA,1,(select jsonb_agg(jsonb_build_object('pos',posicao_id,'produto',produto_id,'versao',versao,'saldo',9,'separado',4)) from inventario_contagens where produto_id=$X))" >/dev/null
confere "divergência = posições + sacolas - Bling" "-2" "$(P -c "select trim_scale(divergencia) from inventario_contas(1) where produto_id=$X")"
confere "peça do Hunter não entra" "3" "$(P -c "select trim_scale(divergencia) from inventario_contas(1) where produto_id=$R")"
# LOC 1 tem 4, S3 tem 3 (esperava 4). A sacola fica igual; muda o que o Bling tinha na hora de contar a LOC 1.
P -c "update inventario_leituras set saldo=8 where posicao_id=$L1 and produto_id=$X" >/dev/null; confere "venda antes de contar: compara com o saldo já baixado" "-1" "$(div $X)"
P -c "update inventario_leituras set saldo=9, separado=5 where posicao_id=$L1 and produto_id=$X" >/dev/null; confere "peça foi para uma sacola nova antes de contar: não falta na prateleira" "-1" "$(div $X)"
P -c "update inventario_leituras set separado=4 where posicao_id=$L1 and produto_id=$X" >/dev/null
confere "contar de novo pede leitura nova" "falta ler" "$(q "inventario_contar($(u 50),$ANA,$L1,$X,4,$(ver $L1 $X))" >/dev/null; div $X)"; ler $L1 $X 9 4 0 0 >/dev/null; confere "lida de novo" "-2" "$(div $X)"
confere "sem acesso não grava leitura" "ERROR:  INV_SEM_ACESSO" "$(q "inventario_leituras_gravar($V,1,'[]')" | head -1)"
confere "não fecha com posição e classificação pendentes" "FALTA_TERMINAR 2 1" "$(q "(r->>'erro')||' '||(r->>'posicoes')||' '||(r->>'duvidosos') from inventario_status($G,1,'concluida') r")"
confere "busca com acento e por código" "B2 X-1" "$(q "inventario_buscar(1,'CORTES',array['cortes'],$L1)->0->>'sku'") $(q "inventario_buscar(1,'X1',array['x1'],$L1)->0->>'sku'")"
confere "histórico não se altera" 1 "$(P -c "update inventario_historico set operador_nome='x'" 2>&1 | grep -c 'não pode ser alterado')"
# Duas pessoas ao mesmo tempo, no mesmo produto: 20 devoluções de 1, nenhuma perdida; e devoluções cruzadas não travam.
antes=$(c $L1 $X); q "inventario_reabrir($(u 29),$ANA,$L8)" >/dev/null; q "inventario_contar($(u 30),$ANA,$L8,$X,20,0)" >/dev/null
for i in $(seq 1 10); do P -c "select inventario_reposicionar($(u $((100+i))),$ANA,$X,$L8,$L1,1,true,'')" >/dev/null & P -c "select inventario_reposicionar($(u $((200+i))),$BIA,$X,$L1,$L8,1,true,'')" >/dev/null & P -c "select inventario_reposicionar($(u $((300+i))),$BIA,$X,$L8,$L1,1,true,'')" >/dev/null & done; wait
confere "30 operações simultâneas, soma conservada" "$((antes+10)) 10" "$(c $L1 $X) $(c $L8 $X)"
for i in 1 2 3 4 5; do P -c "select inventario_reposicionar($(u 400),$ANA,$X,$L8,$L1,1,true,'')" >/dev/null & done; wait
confere "5 envios da mesma operação ao mesmo tempo" "$((antes+11)) 9" "$(c $L1 $X) $(c $L8 $X)"
q "inventario_concluir($(u 31),$ANA,$L8)" >/dev/null; q "inventario_concluir($(u 32),$ANA,$UM)" >/dev/null
confere "agora fecha o sem localização" true "$(q "inventario_concluir($(u 33),$ANA,$SEM)->>'ok'")"
q "inventario_classificar($G,$(p E5),false)" >/dev/null; confere "gestor encerra" '{"ok": true}' "$(q "inventario_status($G,1,'concluida')")"
confere "encerrado não aceita contagem" SESSAO_FECHADA "$(q "inventario_contar($(u 34),$ANA,$L1,$X,1,99)->>'erro'")"
confere "relatório" "6" "$(q "jsonb_array_length(inventario_relatorio(1)->'produtos')")"
for r in anon authenticated; do confere "$r não lê" 1 "$(P -c "set role $r; select * from inventario_contagens" 2>&1 | grep -c 'permission denied')"; confere "$r não chama" 1 "$(P -c "set role $r; select inventario_painel(1)" 2>&1 | grep -c 'permission denied')"; done
confere "servidor não grava por fora das funções" 1 "$(P -c "set role service_role; delete from inventario_contagens" 2>&1 | grep -c 'permission denied')"
confere "RLS em todas" 9 "$(P -c "select count(*) from pg_class where relname like 'inventario\_%' and relkind='r' and relrowsecurity")"
A -d postgres -c "drop database if exists $DB with (force)"
[ "$falhas" == 0 ] && echo "TUDO OK ($n)" || { echo "$falhas falha(s) de $n"; exit 1; }
