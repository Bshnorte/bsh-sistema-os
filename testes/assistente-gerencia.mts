// Assistente da Gerência, pedaço 2: escolha das consultas, trava de números, limite do mês.
// Uso: node --experimental-strip-types testes/assistente-gerencia.mts
import {
  INSTRUCOES_ESCOLHA, lerEscolha, modeloDoMes, normalizarNumero, respostaFixa, textoDosResultados, textoParaEscolha, travarNumeros,
} from "../src/lib/assistente-gerencia.ts";
import { CONSULTAS, type Resultado } from "../src/lib/consultas-gerencia.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

// Instruções citam todas as consultas
ok(CONSULTAS.every((c) => INSTRUCOES_ESCOLHA.includes(`- ${c.chave}:`)), "instruções listam as 10 consultas");

// Leitura da escolha
const e1 = lerEscolha('Claro! {"consultas":[{"chave":"paradas","dias":"7"},{"chave":"dinheiro"}],"esclarecer":null,"sem_consulta":false}');
ok(e1.consultas.length === 2 && e1.consultas[0].dias === 7 && !e1.semConsulta, "JSON com texto em volta + dias em texto");
const e2 = lerEscolha('{"consultas":[{"chave":"apagar_os"},{"chave":"os","os":"OS 95.018"},{"chave":"pessoa","texto":"<script>Neto"}]}');
ok(e2.consultas.length === 2 && e2.consultas[0].os === "95018" && e2.consultas[1].texto === "scriptNeto", "ignora consulta desconhecida, limpa parâmetros");
ok(lerEscolha('{"consultas":[{"chave":"os"}],"esclarecer":"Qual o número da OS?"}').esclarecer === "Qual o número da OS?", "OS sem número = pergunta de volta");
ok(lerEscolha('{"consultas":[],"sem_consulta":true}').semConsulta, "sem consulta");
ok(lerEscolha("não sei").semConsulta, "lixo vira sem consulta");
ok(lerEscolha('{"consultas":[{"chave":"meta"},{"chave":"meta"},{"chave":"dinheiro"},{"chave":"prontas"},{"chave":"atrasadas"}]}').consultas.length === 3, "no máximo 3, sem repetir");
ok(lerEscolha('{"consultas":[{"chave":"paradas","dias":9999}]}').consultas[0].dias === 5, "dias absurdo vira 5");
ok(textoParaEscolha("e a do Neto?", [{ quem: "gestor", texto: "o que está com a Patricia?" }]).includes("Patricia"), "conversa anterior vai junto");

// Números
ok(normalizarNumero("1.180,00") === "1180" && normalizarNumero("67") === "67" && normalizarNumero("300,50") === "300.5" && normalizarNumero("4.870") === "4870", "normaliza números");

const r: Resultado = {
  titulo: "OS paradas há mais de 5 dias", resumo: "5 OS paradas há mais de 5 dias, R$ 3.370,00 presos. 2 delas com o PCP.",
  colunas: [{ chave: "os", rotulo: "OS", tipo: "os" }, { chave: "valor", rotulo: "R$", tipo: "reais" }, { chave: "dias", rotulo: "Dias" }],
  linhas: [{ os: "95012", valor: 690, dias: "9" }, { os: "95018", valor: 1180, dias: "8" }],
  fonte: "Só OS entradas desde 14/12. Lido às 15:20.",
};
const dados = textoDosResultados([r]);
ok(dados.includes("1.180,00") && dados.includes("95012"), "resultados em texto para a IA");

const t1 = travarNumeros("São 5 OS paradas, R$ 3.370,00 presos. A pior é a OS 95012, parada há 9 dias.", dados);
ok(t1.removidas.length === 0, "resposta com números certos passa inteira");
const t2 = travarNumeros("São 5 OS paradas. A OS 95999 está pior, com R$ 2.500,00.\n- OS 95018: R$ 1.180,00", dados);
ok(t2.removidas.length === 1 && !t2.texto.includes("95999") && t2.texto.includes("95018"), "frase com OS e valor inventados é apagada");
ok(travarNumeros("Duas delas, ou 3, estão com o PCP.", dados).removidas.length === 0, "contagens de 0 a 10 passam");
ok(travarNumeros("Isso dá 42% do total.", dados).removidas.length === 1, "porcentagem inventada é apagada");
ok(travarNumeros("Desde 14/12, lido às 15:20.", dados).removidas.length === 0, "datas e horas da fonte passam");
ok(travarNumeros("Acima de 7 dias.", dados + "\nPergunta: mais de 7 dias").removidas.length === 0, "número da pergunta passa");

// Fallback e limite
ok(respostaFixa([r]) === r.resumo, "resposta fixa = resumo do sistema");
ok(modeloDoMes(0) === "claude-opus-5-5" && modeloDoMes(14.99) === "claude-opus-5-5" && modeloDoMes(15) === "claude-sonnet-5-5", "US$ 15 no mês: passa ao Sonnet");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
