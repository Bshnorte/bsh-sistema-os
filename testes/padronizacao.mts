// Sugestão do nome padrão (Hunter pedaço 2). Textos no formato real da loja, sem dados de cliente.
// Uso: node --experimental-strip-types testes/padronizacao.mts
import { montarCatalogo } from "../src/lib/catalogo-maquinas.ts";
import { lerTensao, nomePadrao, prioridadeNaLoja, sugerirPadrao } from "../src/lib/padronizacao.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const cat = montarCatalogo([
  { bling_id: 11, nome: "SERVICO DE MANUTENCAO MARTELETE 2-4 KG GBH 2-24 D", preco: 80 },
  { bling_id: 12, nome: "SERVIÇO DE MANUTENÇÃO PARAFUSADEIRA DHP482 MAKITA", preco: 70 },
  { bling_id: 13, nome: "SERVIÇO DE MANUTENÇÃO SERRA MARMORE GDC 150 TITAN BOSCH", preco: 75 },
  { bling_id: 14, nome: "DIAGNOSTICO", preco: 0 },
]);
const catTipos = montarCatalogo([{ bling_id: 21, nome: "SERVICO DE MANUTENCAO LAVA-JATO", preco: 90 }], { genericos: true });

let s = sugerirPadrao({ equipamento: "MARTELETE BOSCH 220V\n1 PUNHO", servicos: [{ id: 11, nome: null }] }, cat);
ok(s.confianca === "alta" && s.modelo === "GBH 2-24 D" && s.tensao === "220V" && s.marca === "Bosch" && s.servicoId === 11, "serviço do Bling lançado na OS dá o modelo (alta)");
ok(nomePadrao(s) === "Martelete 2-4 kg GBH 2-24 D 220V Bosch", "nome padrão = Função + Modelo + Tensão + Marca: " + nomePadrao(s));

s = sugerirPadrao({ equipamento: "parafusadeira azul dhp-482 c/ 2 baterias", servicos: [] }, cat);
ok(s.confianca === "media" && s.modelo === "DHP482" && s.marca === "Makita" && s.tensao === "bateria", "código no texto (dhp-482) acha o modelo do catálogo (média)");

s = sugerirPadrao({ equipamento: "SERRA MARMORE GDC150 110V", servicos: [{ id: 14, nome: "DIAGNOSTICO" }] }, cat);
ok(s.confianca === "media" && s.modelo === "GDC 150 TITAN" && s.tensao === "127V", "serviço que não é máquina não conta; 110 V vira 127V");

s = sugerirPadrao({ equipamento: "ESMERILHADEIRA GWS 7-115 BOSCH 220V", servicos: [] }, cat);
ok(s.confianca === "baixa" && s.modelo === "GWS 7-115" && s.marca === "Bosch" && s.funcao === "Esmerilhadeira", "fora do catálogo: lido do texto (baixa) " + JSON.stringify(s));

s = sugerirPadrao({ equipamento: "FURADEIRA 220V", servicos: [] }, cat);
ok(s.confianca === "nenhuma" && s.tensao === "220V", "só tensão no texto não vira modelo");
s = sugerirPadrao({ equipamento: "parafusadeira azul", servicos: [] }, cat);
ok(s.confianca === "nenhuma" && s.modelo === "" && s.funcao === "Parafusadeira", "sem código: só a função, sem modelo");

s = sugerirPadrao({ equipamento: "GSB 13 RE BOSCH 220V", servicos: [] }, cat);
ok(s.modelo === "GSB 13 RE" && s.funcao === "Furadeira", "texto começa pelo código: função vem do grupo (furadeira) " + JSON.stringify(s));
s = sugerirPadrao({ equipamento: "BOSCH GWS 7-115 220V", servicos: [] }, cat);
ok(s.funcao === "Esmerilhadeira", "marca antes do código não vira função: " + s.funcao);
ok(lerTensao("GSR 18V-50") === "bateria" && lerTensao("furadeira 127v") === "127V" && lerTensao("bivolt") === "bivolt" && lerTensao("GSB 13 RE") === "", "tensão escrita no texto");
ok(prioridadeNaLoja("Montar equipamento") === 1 && prioridadeNaLoja("Orçada") === 2 && prioridadeNaLoja("Remontado sem conserto") === 3
  && prioridadeNaLoja("Não aprovada") === 4 && prioridadeNaLoja("Aguardando aprovação") === 5 && prioridadeNaLoja("Sucata") === 6 && prioridadeNaLoja("teste") === 6,
  "situações na loja na ordem do gestor");
ok(prioridadeNaLoja("Finalizada sem conserto") === null && prioridadeNaLoja("Aprovada") === null && prioridadeNaLoja("Finalizada") === null && prioridadeNaLoja("Em aberto") === null,
  "Finalizada sem conserto, Aprovada, Finalizada e Em aberto ficam fora");
s = sugerirPadrao({ equipamento: "LAVA-JATO HW101 127V MAKITA", servicos: [{ id: 21, nome: null }] }, catTipos);
ok(s.modelo === "HW101" && s.tensao === "127V" && s.marca === "Makita", "serviço só pelo tipo não esconde o modelo escrito na OS: " + nomePadrao(s));
s = sugerirPadrao({ equipamento: "LAVA-JATO MAKITA", servicos: [{ id: 21, nome: null }] }, catTipos);
ok(s.modelo === "" && s.confianca === "nenhuma" && Boolean(s.funcao), "sem modelo escrito: fica só o tipo, a conferir");
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
