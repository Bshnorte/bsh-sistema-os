// Leitura dos nomes de serviço do Bling (nomes no formato real da loja, sem dados de cliente).
// Uso: node --experimental-strip-types testes/catalogo-maquinas.mts
import { lerServico, lerServicoGenerico, montarCatalogo, procurarNoCatalogo, servicosParaOutraMarca } from "../src/lib/catalogo-maquinas.ts";

let falhas = 0;
const casos: [string, { marca: string | null; tipo: string; modelo: string } | null][] = [
  ["SERVIÇO DE MANUTENÇÃO PARAFUSADEIRA GSR 6-25 TE BOSCH / 50.00", { marca: "Bosch", tipo: "Parafusadeira", modelo: "GSR 6-25 TE" }],
  ["SERVIÇO DE MANUTENÇÃO MARTELETE 4 KG GBH 12-52 D BOSCH", { marca: "Bosch", tipo: "Martelete 4 kg", modelo: "GBH 12-52 D" }],
  ["SERVICO DE MANUTENCAO MARTELETE 2-4 KG GBH 2-24 D", { marca: "Bosch", tipo: "Martelete 2-4 kg", modelo: "GBH 2-24 D" }],
  ["SERVIÇO DE MANUTENÇÃO CARREGADOR 40V DC40RC MAKITA", { marca: "Makita", tipo: "Carregador 40V", modelo: "DC40RC" }],
  ["SERVIÇO DE MANUTENÇÃO APIRADOR DE PÓ GAS 12-25 PL BOSCH", { marca: "Bosch", tipo: "Apirador de pó", modelo: "GAS 12-25 PL" }],
  ["Serviço de assistência técnica – Lanterna Makita ML105 12 V", { marca: "Makita", tipo: "Lanterna", modelo: "ML105 12 V" }],
  ["MAKITA - SERVIÇO SOPRADOR TÉRMICO HG6031V", { marca: "Makita", tipo: "Soprador térmico", modelo: "HG6031V" }],
  ["Serviço de assistência técnica – Dremel 3000", { marca: "Dremel", tipo: "", modelo: "3000" }],
  ["SERVICO DE MANUTENCAO SERRA TICO TICO 4380", { marca: null, tipo: "Serra tico tico", modelo: "4380" }],
  ["DIAGNOSTICO", null],
  ["GARANTIA BOSCH", null],
  ["SERVICO DE MANUTENCAO LIXADEIRA ORBITAL", null],
];
for (const [nome, esperado] of casos) {
  const lido = lerServico(nome);
  const certo = JSON.stringify(lido) === JSON.stringify(esperado);
  if (!certo) falhas++;
  console.log(`${certo ? "OK    " : "FALHA "}${nome} => ${JSON.stringify(lido)}`);
}
const cat = montarCatalogo([
  { bling_id: 1, nome: "SERVIÇO DE MANUTENÇÃO MARTELETE HR2470 MAKITA", preco: "60.00" },
  { bling_id: 2, nome: "SERVIÇO DE MANUTENÇÃO FURADEIRA DE IMPACTO GSB 13 RE BOSCH", preco: 40 },
  { bling_id: 3, nome: "DIAGNOSTICO", preco: 0.01 },
]);
const t = (c: boolean, m: string) => { console.log((c ? "OK    " : "FALHA ") + m); if (!c) falhas++; };
t(cat.length === 2, "catálogo deixa de fora serviço que não é máquina");
t(procurarNoCatalogo(cat, "hr 2470")[0]?.servicoId === 1, "procura modelo com espaço");
t(procurarNoCatalogo(cat, "furadeira gsb13")[0]?.preco === 40, "procura tipo + modelo sem espaço, com preço");
t(procurarNoCatalogo(cat, "makita gsb").length === 0, "todas as palavras precisam bater");

// Outra marca (gestor, 21/12): serviços só por tipo entram como base de preço.
t(JSON.stringify(lerServicoGenerico("SERVICO DE MANUTENCAO LIXADEIRA ORBITAL")) === JSON.stringify({ marca: null, tipo: "Lixadeira orbital", modelo: "" }), "lê serviço só por tipo");
t(lerServicoGenerico("SERVICO DE MANUTENCAO SOPRADOR TERMICO SKIL")?.marca === "Skil", "serviço por tipo com marca no nome");
t(lerServicoGenerico("DIAGNOSTICO") === null && lerServicoGenerico("GARANTIA BOSCH") === null && lerServicoGenerico("SERVICO DE MANUTENCAO") === null, "não lê o que não é máquina");
const servicos = [
  { bling_id: 1, nome: "SERVIÇO DE MANUTENÇÃO MARTELETE HR2470 MAKITA", preco: "60.00" },
  { bling_id: 2, nome: "SERVIÇO DE MANUTENÇÃO FURADEIRA DE IMPACTO GSB 13 RE BOSCH", preco: 40 },
  { bling_id: 3, nome: "DIAGNOSTICO", preco: 0.01 },
  { bling_id: 4, nome: "SERVICO DE MANUTENCAO LIXADEIRA ORBITAL", preco: 40 },
  { bling_id: 5, nome: "SERVICO DE MANUTENCAO OUTRAS MAQUINAS", preco: 50 },
  { bling_id: 6, nome: "SERVICO DE MANUTENCAO MARTELOS 2-4 KG 1859", preco: 50 },
  { bling_id: 7, nome: "SERVICO DE MANUTENCAO FURADEIRA DE IMPACTO/PARAFUS", preco: 45 },
  { bling_id: 8, nome: "SERVICO DE MANUTENCAO FURADEIRA DE IMPACTO/PARAFUS", preco: 45 },
];
t(montarCatalogo(servicos).length === 3, "sem a opção, catálogo igual ao de antes (estimativa/padronização)");
const comBase = montarCatalogo(servicos, { genericos: true });
t(comBase.length === 7 && comBase.filter((m) => m.generico).length === 4, "com a opção, entram os serviços por tipo");
t(procurarNoCatalogo(comBase, "lixadeira")[0]?.servicoId === 4, "acha base pelo tipo");
t(procurarNoCatalogo(comBase, "lixadeira vonder")[0]?.servicoId === 4, "tipo + marca desconhecida acha a base do tipo");
t(procurarNoCatalogo(comBase, "martelete vonder").some((m) => m.servicoId === 6) === false, "não inventa: martelete não bate com 'martelos'");
t(procurarNoCatalogo(comBase, "martelo vonder")[0]?.servicoId === 6, "martelo + marca desconhecida acha MARTELOS 2-4 KG 1859");
const bases = servicosParaOutraMarca(comBase);
t(bases.length === 4 && !bases.some((m) => m.marca), "lista de bases: só sem marca e sem repetidos");
t(servicosParaOutraMarca(comBase, "furadeira xyz").length === 1, "lista de bases filtra pelo tipo digitado");
t(servicosParaOutraMarca(comBase, "zzz").length === 4, "nada bate: mostra todas as bases");
const repetidos = montarCatalogo([
  { bling_id: 11, nome: "SERVICO DE MANUTENCAO FURADEIRA DE IMPACTO 6000", preco: 40 },
  { bling_id: 12, nome: "SERVICO DE MANUTENCAO FURADEIRA DE IMPACTO 6060", preco: 40 },
  { bling_id: 13, nome: "SERVICO DE MANUTENCAO FURADEIRA DE IMPACTO 19-2", preco: 45 },
], { genericos: true });
t(servicosParaOutraMarca(repetidos).length === 2, "lista de bases: mesmo tipo e valor aparece uma vez");
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
