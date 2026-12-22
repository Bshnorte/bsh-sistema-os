// Modelo gravado x modelo escrito na OS (Hunter, 22/12/2026).
// Uso: node --experimental-strip-types testes/modelo-da-os.mts
import { acertarModelo, CORRIGIDO_PELO_GESTOR, nomesDasFamilias } from "../src/lib/modelo-da-os.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const nomes = nomesDasFamilias(["GBH 2-24 D", "GBH 2-24 D", "GBH 2-24", "HR2630", "GDC 150", "GDC 150 TITAN", "GWS 850", "GSB 450", "127 V", "24V"]);
const a = (texto: string, modelo: string, marca: string | null, origem = "serviço do Bling lançado na OS") => acertarModelo(texto, { funcao: "Martelos 2-4 kg", modelo, marca, origem }, nomes);

ok(nomes.get("GBH224D") === "GBH 2-24 D" && nomes.size === 6, "um nome por modelo; voltagem não é modelo");
const hr = a("MARTELETE HR 2630 127V MAKITA", "GBH 2-24 D", "Bosch");
ok(hr?.certo === true && hr.modelo === "HR2630" && hr.marca === "Makita" && hr.funcao === "Martelete", "OS 93800: marca escrita é outra = certo, vira HR2630 Makita");
const v = a("LAVADOURA HW101 127V MAKITA", "127 V", "Skil");
ok(v?.certo === true && v.modelo === "HW101" && v.marca === "Makita", "OS 94408: \"127 V\" não é modelo = certo");
ok(a("FURADEIRA 24V", "24V", null)?.modelo === "", "sem código no texto: fica sem modelo, não inventa");
ok(a("ESMERILHADEIRA 127V SKIL", "GWS 850", "Bosch")?.modelo === "", "marca é outra e não há código: sem modelo");
const p = a("MARTELETE GBH 2-24D 127V BOSCH", "GSB 450", "Bosch");
ok(p?.certo === false && p.modelo === "GBH 2-24 D", "mesma marca, outro modelo = só provável, com o nome mais usado");
ok(a("MARTELETE GBH2-24D 220V", "GBH 2-24 D", "Bosch") === null && a("ESMERILHADEIRA 850 127V", "GWS 850", "Bosch") === null, "mesmo modelo em outra grafia: nada a fazer");
ok(a("SERRA MARMORE GDC150-110V", "GDC 150 TITAN", "Bosch") === null, "nome mais curto do mesmo modelo: nada a fazer");
ok(a("PARAFUSADEIRA 18V", "GSB 18V-50", "Bosch") === null && a("", "GWS 850", "Bosch") === null, "texto sem modelo: vale o gravado");
ok(a("MARTELETE HR2630 127V MAKITA", "GBH 2-24 D", "Bosch", CORRIGIDO_PELO_GESTOR) === null, "o que o gestor conferiu não muda mais");

// Grafias vistas nas máquinas reais em 22/12
ok(nomesDasFamilias(["GWS 6-115 -"]).get("GWS6115") === "GWS 6-115", "nome gravado com traço sobrando sai limpo");
const m = (t: string) => a(t, "GDC 150", "Bosch")?.modelo;
ok(m("SERRA TICO TICO 4327 127V") === "4327", "TICO não é parte do modelo: " + m("SERRA TICO TICO 4327 127V"));
ok(m("CHAVE DE IMPACTO GDS 18V-1000") === "GDS 18V-1000" && m("GWS 20-230") === "GWS 20-230" && m("GWS 20 230V") === "GWS 20", "18V-1000 e 20-230 inteiros; 230V é tensão");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
