// Leitura dos nomes de serviço do Bling (nomes no formato real da loja, sem dados de cliente).
// Uso: node --experimental-strip-types testes/catalogo-maquinas.mts
import { lerServico, montarCatalogo, procurarNoCatalogo } from "../src/lib/catalogo-maquinas.ts";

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
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
