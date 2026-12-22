// Busca de máquinas com ou sem espaço e hífen (gestor, 22/12/2026). Dados fictícios.
// Uso: node --experimental-strip-types testes/busca-maquina.mts
import { chaveBusca, combinaMaquina, filtrarMaquinas, grafiasDaBusca, modelosJuntos } from "../src/lib/busca-maquina.ts";
import { montarCatalogo, procurarNoCatalogo } from "../src/lib/catalogo-maquinas.ts";
import { chaveModelo as chaveHunter } from "../src/lib/hunter.ts";
import { chaveModelo as chaveBiblioteca } from "../src/lib/biblioteca.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "OK    " : "FALHA "}${nome}${ok ? "" : ` => ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}

const GBH = ["GBH 2-24D", "GBH 2 24D", "GBH2-24D", "GBH2 24D", "GBH224D", "gbh 2-24 d", "GBH 2 24 D", "gbh.2/24d", "GBH-2-24-D"];
const HW = ["HW101", "HW 101", "hw-101", "Hw.101"];
const maquinas = [
  "Bosch GBH 2-24 D 127 V", "Bosch GBH2-24 D 220 V", "Bosch GBH 2-24 DSE 127 V", "Bosch GBH 2-26 DRE 220 V", "Bosch GBH 240 220 V",
  "Makita HW101 127 V", "LAVADORA HW 101 MAKITA 220V", "Makita HW110 127 V", "Bosch GWS 22-180 220 V", "Makita HR2470 127 V",
  "Bosch GSR 12V-15", "SERRA MARMORE 4100 NH3 MAKITA",
];
const achar = (t: string) => filtrarMaquinas(maquinas, (m) => m, t);
const COM_GBH = maquinas.slice(0, 3), COM_HW = maquinas.slice(5, 7);
for (const t of GBH) igual(`lista: ${t}`, achar(t), COM_GBH);
for (const t of HW) igual(`lista: ${t}`, achar(t), COM_HW);
for (const t of ["GBH 2-24", "GBH 2 24", "GBH224", "gbh2 24"]) igual(`sem o D (não traz GBH 240): ${t}`, achar(t), COM_GBH);
for (const t of ["GWS 22-180", "GWS22180", "GWS 180", "GWS180"]) igual(`lista: ${t}`, achar(t), [maquinas[8]]);
for (const t of ["GSR 12V-15", "GSR12V15", "gsr 12v 15"]) igual(`lista: ${t}`, achar(t), [maquinas[10]]);
for (const t of ["4100NH3", "4100 NH3", "4100-nh3", "serra mármore 4100nh3"]) igual(`lista: ${t}`, achar(t), [maquinas[11]]);
igual("palavras em outra ordem", achar("makita hw 101 220v"), [maquinas[6]]);
for (const t of ["GBH 2-24D 220", "gbh2 24d 220v", "bosch gbh224d 220V"]) igual(`com tensão: ${t}`, achar(t), [maquinas[1]]);
igual("modelo que não existe", achar("HW 999"), []);

igual("busca vazia não filtra", combinaMaquina("  ")("QUALQUER"), true);
igual("chave única no Hunter e na Biblioteca", GBH.map((t) => [chaveBusca(t), chaveHunter(t), chaveBiblioteca(t)].join()).filter((x) => x !== "GBH224D,GBH224D,GBH224D"), []);

// Catálogo de máquinas (serviços do Bling), com os dois jeitos de escrever.
const catalogo = montarCatalogo([
  { bling_id: 1, nome: "SERVIÇO DE MANUTENÇÃO MARTELETE GBH 2-24 D BOSCH", preco: 60 },
  { bling_id: 2, nome: "SERVIÇO DE MANUTENÇÃO MARTELETE GBH2-24D BOSCH", preco: 60 },
  { bling_id: 3, nome: "SERVIÇO DE MANUTENÇÃO LAVADORA HW101 MAKITA", preco: 60 },
  { bling_id: 4, nome: "SERVIÇO DE MANUTENÇÃO LAVADORA HW 101 MAKITA", preco: 60 },
  { bling_id: 5, nome: "SERVIÇO DE MANUTENÇÃO MARTELETE GBH 2-26 DRE BOSCH", preco: 60 },
]);
const ids = (t: string) => procurarNoCatalogo(catalogo, t).map((m) => m.servicoId).sort();
for (const t of [...GBH, "martelete gbh2 24d"]) igual(`catálogo: ${t}`, ids(t), [1, 2]);
for (const t of HW) igual(`catálogo: ${t}`, ids(t), [3, 4]);

// Grafias para o Bling, que compara o nome como está escrito.
const conhecidos = ["GBH 2-24 D", "HW101"];
for (const t of GBH) igual(`grafias: ${t}`, ["GBH 2-24D", "GBH 2-24 D", "GBH224D", "GBH2-24D"].filter((g) => !grafiasDaBusca(t, conhecidos).includes(g)), []);
for (const t of HW) igual(`grafias: ${t}`, ["HW101", "HW 101"].filter((g) => !grafiasDaBusca(t, conhecidos).includes(g)), []);
igual("grafias: modelo cortado não ganha sufixo", grafiasDaBusca("GBH224", conhecidos).slice(1, 2), ["GBH 2-24"]);
igual("grafias: texto sem modelo fica como está", grafiasDaBusca("disco diamantado"), ["disco diamantado"]);
igual("grafias: número com letras", grafiasDaBusca("4100nh3"), ["4100NH3", "4100 NH3"]);
igual("grafias: hífen depois do V", grafiasDaBusca("gsr 12v-15").slice(0, 2), ["GSR 12V-15", "GSR12V15"]);
igual("planilha Makita: modelo junto", ["HW 101", "martelete hr-2470", "disco 7 1/4", "4100 nh3"].map(modelosJuntos), ["HW101", "MARTELETE HR2470", "disco 7 1/4", "4100 NH3"]);
igual("grafias: medida não vira modelo", grafiasDaBusca("disco 7 1/4"), ["disco 7 1/4"]);

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
