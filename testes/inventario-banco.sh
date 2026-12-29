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
for i in 1 2; do P < supabase/migrations/20270106010000_inventario_folha_papel.sql 2>/dev/null; done
for i in 1 2; do P < supabase/migrations/20270107010000_inventario_sacolas_conferidas.sql 2>/dev/null; done
for m in 20270108010000_inventario_peca_inventariada 20270109010000_inventario_ajuste_bling; do for i in 1 2; do P < supabase/migrations/$m.sql 2>/dev/null; done; done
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
# Folha de papel, num segundo inventário. LOC 1: X-1 (saldo 9) e B2 (0); LOC 8: C3 (-1).
q "inventario_criar($G,'Papel',true)" >/dev/null
q "inventario_base_produtos($G,2,'[{\"id\":1,\"codigo\":\"X-1\",\"nome\":\"Sku X\",\"classificacao\":\"inventariar\"},{\"id\":2,\"codigo\":\"B2\",\"nome\":\"Escova\",\"classificacao\":\"inventariar\"},{\"id\":3,\"codigo\":\"C3\",\"nome\":\"Rotor\",\"classificacao\":\"inventariar\"},{\"id\":4,\"codigo\":\"C.3\",\"nome\":\"Rotor igual\",\"classificacao\":\"inventariar\"},{\"id\":7,\"codigo\":\"SV\",\"nome\":\"Serviço\",\"classificacao\":\"servico\"}]')" >/dev/null
q "inventario_base_saldos($G,2,'[{\"id\":1,\"saldo\":9},{\"id\":2,\"saldo\":5},{\"id\":3,\"saldo\":1},{\"id\":4,\"saldo\":0}]')" >/dev/null
q "$(sed "s/,1,/,2,/" <<<"$MONTA")" >/dev/null; q "inventario_status($G,2,'aberta')" >/dev/null
o2() { P -c "select id from inventario_posicoes where sessao_id=2 and localizacao='$1'"; }; p2() { P -c "select id from inventario_produtos where sessao_id=2 and sku='$1'"; }
M1=$(o2 "LOC 1"); M5=$(o2 "LOC 5"); M8=$(o2 "LOC 8"); MS=$(o2 SEM); Y=$(p2 X-1); Z=$(p2 B2)
li() { echo "{\"n\":$1,\"pos\":$2,\"sku\":\"$3\",\"chave\":\"$(echo "$3" | tr -cd 'A-Za-z0-9' | tr a-z A-Z)\",\"qtd\":$4}"; }
confere "folha: só o gestor lança" "ERROR:  INV_SEM_ACESSO" "$(q "inventario_papel_lancar($(u 500),$ANA,2,'2026-12-20','[]',array[]::bigint[],true)" | head -1)"
RUIM="$(li 1 $M1 X-1 9),$(li 2 $M1 NADA 1),$(li 3 $M1 SV 1),$(li 4 $M8 'C 3' 1),$(li 5 $MS B2 1),$(li 6 $M8 B2 1),$(li 7 $M8 b2 2),$(li 8 $M8 c.3 0)"
confere "folha: diz o problema de cada linha" "-,SEM_CADASTRO,SERVICO,CODIGO_REPETIDO,POSICAO,LINHA_REPETIDA,LINHA_REPETIDA,-" "$(P -c "select string_agg(coalesce(l->>'problema','-'),',' order by (l->>'n')::int) from jsonb_array_elements(inventario_papel_lancar($(u 501),$G,2,'2026-12-20','[$RUIM]',array[$M1]::bigint[],true)->'linhas') l")"
confere "folha com problema não grava nada" "0 pendente" "$(P -c "select count(*) from inventario_contagens where sessao_id=2") $(P -c "select status from inventario_posicoes where id=$M1")"
BOA="$(li 1 $M1 x1 9),$(li 2 $M8 C3 2)"
confere "folha: conferir não grava" "true false 0" "$(P -c "select (r->>'ok')||' '||(r->>'gravou')||' '||(select count(*) from inventario_contagens where sessao_id=2) from inventario_papel_lancar($(u 502),$G,2,'2026-12-20','[$BOA]',array[$M1,$M5]::bigint[],false) r")"
confere "folha: lança" "true true" "$(P -c "select (r->>'ok')||' '||(r->>'gravou') from inventario_papel_lancar($(u 502),$G,2,'2026-12-20','[$BOA]',array[$M1,$M5]::bigint[],true) r")"
confere "folha: reenvio não duplica" "true 3" "$(P -c "select inventario_papel_lancar($(u 502),$G,2,'2026-12-20','[$BOA]',array[$M1,$M5]::bigint[],true)->>'repetida'") $(P -c "select count(*) from inventario_contagens where sessao_id=2")"
confere "completa fecha e zera; parcial fica aberta" "concluida 0 concluida em_contagem" "$(P -c "select status from inventario_posicoes where id=$M1") $(c $M1 $Z) $(P -c "select status from inventario_posicoes where id=$M5") $(P -c "select status from inventario_posicoes where id=$M8")"
confere "folha não apaga o que já foi contado" JA_CONTADA "$(P -c "select inventario_papel_lancar($(u 503),$G,2,'2026-12-20','[$(li 1 $M8 C3 5)]',array[]::bigint[],true)->'linhas'->0->>'problema'")"
confere "nem posição já concluída" PAPEL_POSICAO "$(P -c "select inventario_papel_lancar($(u 504),$G,2,'2026-12-20','[]',array[$M1]::bigint[],true)->>'erro'")"
confere "dia no futuro não vale" DADOS "$(P -c "select inventario_papel_lancar($(u 505),$G,2,current_date+3,'[]',array[]::bigint[],true)->>'erro'")"
rec() { P -c "select coalesce(string_agg(x->>'sku',',' order by x->>'sku'),'nada') from jsonb_array_elements(inventario_papel_lista(2,true)) x"; }
le2() { q "inventario_leituras_gravar($G,2,(select jsonb_agg(jsonb_build_object('pos',posicao_id,'produto',produto_id,'versao',versao,'saldo',case produto_id when $Y then 13 when $Z then 5 else 1 end,'separado',case produto_id when $Y then 4 else 0 end)) from inventario_contagens where sessao_id=2))" >/dev/null; }
confere "antes de ler o Bling, nada a recontar" nada "$(rec)"; le2
# X-1 bate na prateleira (13 no Bling, 4 em sacola, 9 na folha) mas a sacola dele não foi contada; B2 deu zero e o Bling tem 5.
confere "recontar só o que não bate, com zero automático" B2 "$(rec)"
q "inventario_contar($(u 510),$ANA,$M1,$Z,0,1)" >/dev/null; le2; confere "recontou e deu o mesmo: sai da lista, a divergência fica" "nada -5" "$(rec) $(P -c "select trim_scale(divergencia) from inventario_contas(2) where produto_id=$Z")"
# Sacolas conferidas: a lista do primeiro inventário é a do dia da conferência.
sac() { P -c "select coalesce(r->>'erro',(select string_agg((s->>'l')||' '||(s->>'sit'),',') from jsonb_array_elements(r->'sacolas') s)) from inventario_sacolas_conferidas($(u "$1"),$G,2,$2) r"; }
antiga() { P -c "set session_replication_role=replica; $1" >/dev/null; }
confere "sacola igual à conferida" "S3 igual" "$(sac 600 false)"
antiga "update inventario_sacolas_base set quantidade_esperada=2 where sessao_id=1 and produto_id=$X"; confere "mudou a quantidade: vai para contar" "S3 mudou" "$(sac 601 true)"
antiga "update inventario_sacolas_base set quantidade_esperada=4 where sessao_id=1 and produto_id=$X; update inventario_posicoes set ordem_servico='1' where id=$S3"; confere "outra OS no mesmo número: vai para contar" "S3 nova" "$(sac 602 true)"
T3=$(o2 S3); confere "nada foi gravado até aqui" "pendente pendente" "$(P -c "select status from inventario_posicoes where id=$T3") $(c $T3 $Y)"
antiga "update inventario_posicoes set ordem_servico='95000' where id=$S3"
confere "sacolas: só o gestor" "ERROR:  INV_SEM_ACESSO" "$(q "inventario_sacolas_conferidas($(u 603),$ANA,2,true)" | head -1)"
sac 604 true >/dev/null; confere "igual entra contada, sem zero automático" "concluida 4 3 0" "$(P -c "select status from inventario_posicoes where id=$T3") $(c $T3 $Y) $(P -c "select count(*)||' '||count(*) filter (where automatico) from inventario_contagens where posicao_id=$T3")"
confere "sacolas: reenvio não repete" "true 1" "$(P -c "select inventario_sacolas_conferidas($(u 604),$G,2,true)->>'repetida'") $(P -c "select count(*) from inventario_historico where sessao_id=2 and tipo_evento='sacolas_conferidas'")"
# A peça já foi inventariada? Ensaio não vale; a folha guarda o dia e quem contou.
pc() { P -c "select inventario_pecas(array['$1'])->'$1'"; }
confere "ensaio aberto não conta como inventariada" "" "$(P -c "update inventario_sessoes set ensaio=true where id=1" 2>&1)$(pc X1)"
P -c "update inventario_sessoes set ensaio=false where id=2" >/dev/null
confere "X-1: posição e sacola contadas" '2026-12-20 null LOC 1=9 S3=4' "$(P -c "select least(j->>'dia','2026-12-20')||' '||coalesce(j->'falta'->>0,'null')||' '||(select string_agg((c->>'l')||'='||trim_scale((c->>'q')::numeric),' ') from jsonb_array_elements(j->'contada') c) from (select inventario_pecas(array['X1','NADA'])->'X1' j) x")"
confere "C3: começou e não terminou" '["LOC 8", "SEM"] S3' "$(P -c "select (j->>'falta')||' '||(j->'contada'->0->>'l') from (select inventario_pecas(array['C3'])->'C3' j) x")"
confere "código que não existe não vem" "{}" "$(P -c "select inventario_pecas(array['NADA',''])")"
confere "folha: as posições que ela concluiu" "2026-12-20 LOC 1,LOC 5" "$(P -c "select (f->>'dia')||' '||(select string_agg(localizacao,',' order by ordem) from inventario_posicoes where to_jsonb(id) <@ (f->'pos')) from jsonb_array_elements(inventario_folhas_ler(2)) f")"
confere "quem contou: só o gestor" "ERROR:  INV_SEM_ACESSO" "$(q "inventario_folha_contador($ANA,2,$(u 502),'Caio')" | head -1)"
confere "quem contou: folha que não existe" DADOS "$(q "inventario_folha_contador($G,2,$(u 999),'Caio')->>'erro'")"
confere "quem contou: grava e corrige" "true true Caio 2" "$(q "inventario_folha_contador($G,2,$(u 502),'Cao')->>'ok'") $(q "inventario_folha_contador($G,2,$(u 502),' Caio ')->>'ok'") $(P -c "select inventario_folhas_ler(2)->0->>'contador'") $(P -c "select count(*) from inventario_historico where tipo_evento='folha_contador'")"
# Ajuste no Bling. B2: contou 0, o Bling tinha 5.
aj() { P -c "select coalesce(string_agg((x->>'sku')||' '||trim_scale((x->>'saldo')::numeric)||' '||trim_scale((x->>'dif')::numeric),','),'nada') from jsonb_array_elements(inventario_ajuste_lista(2)->'faltam') x"; }
ab() { q "inventario_ajuste_abrir($1,2,$2,$3,$4,77,$5)"; }
confere "ajuste: só o que está completo e não bate" "B2 5 -5" "$(aj)"
confere "ajuste: só o gestor" "ERROR:  INV_SEM_ACESSO" "$(ab "$ANA" $Z -5 5 null | head -1)"
confere "ajuste: diferença velha é recusada" AJUSTE_MUDOU "$(ab "$G" $Z -4 5 null | grep -o AJUSTE_MUDOU)"
confere "ajuste: o Bling mudou depois da contagem" SALDO_MUDOU "$(ab "$G" $Z -5 4 null | grep -o SALDO_MUDOU)"
P -c "update inventario_sessoes set ensaio=true where id=2" >/dev/null; confere "ajuste: ensaio nunca vai ao Bling" AJUSTE_SO_OFICIAL "$(ab "$G" $Z -5 5 null | grep -o AJUSTE_SO_OFICIAL)"; P -c "update inventario_sessoes set ensaio=false where id=2" >/dev/null
confere "ajuste: abre uma vez só" "true AJUSTE_MUDOU" "$(ab "$G" $Z -5 5 null | grep -o true) $(ab "$G" $Z -5 5 null | grep -o AJUSTE_MUDOU)"
AJ=$(P -c "select max(id) from inventario_ajustes"); confere "ajuste: sem confirmação trava o código" nada "$(aj)"
q "inventario_ajuste_fechar($G,$AJ,'recusado',null,'teste')" >/dev/null; confere "ajuste: recusado volta para a lista" "B2 5 -5" "$(aj)"
ab "$G" $Z -5 5 null >/dev/null; AJ=$(P -c "select max(id) from inventario_ajustes"); q "inventario_ajuste_fechar($G,$AJ,'feito',1,'')" >/dev/null; confere "ajuste: feito sai da lista" nada "$(aj)"
confere "ajuste: feito não muda mais" DADOS "$(q "inventario_ajuste_fechar($G,$AJ,'recusado',null,'')->>'erro'")"
confere "desfazer: quantidade errada é recusada" DADOS "$(ab "$G" $Z 4 0 $AJ | grep -o DADOS)"
ab "$G" $Z 5 0 $AJ >/dev/null; confere "desfazer: uma vez só" AJUSTE_REPETIDO "$(ab "$G" $Z 5 0 $AJ | grep -o AJUSTE_REPETIDO)"
q "inventario_ajuste_fechar($G,(select max(id) from inventario_ajustes),'feito',2,'')" >/dev/null; confere "desfeito volta para a lista" "B2 5 -5" "$(aj)"
# Ajustou para zero e depois a peça apareceu em outro lugar: a diferença nova é só o que falta.
ab "$G" $Z -5 5 null >/dev/null; q "inventario_ajuste_fechar($G,(select max(id) from inventario_ajustes),'feito',3,'')" >/dev/null
q "inventario_contar($(u 700),$ANA,$M8,$Z,2,0)" >/dev/null; q "inventario_leituras_gravar($G,2,'[{\"pos\":$M8,\"produto\":$Z,\"versao\":1,\"saldo\":0,\"separado\":0}]')" >/dev/null
confere "achada depois do ajuste: entra só o que apareceu" "B2 0 2" "$(aj)"
confere "RLS em todas" 12 "$(P -c "select count(*) from pg_class where relname like 'inventario\_%' and relkind='r' and relrowsecurity")"
A -d postgres -c "drop database if exists $DB with (force)"
[ "$falhas" == 0 ] && echo "TUDO OK ($n)" || { echo "$falhas falha(s) de $n"; exit 1; }
