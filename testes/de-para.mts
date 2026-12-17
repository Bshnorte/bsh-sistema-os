// De/para de códigos de peça: regras puras (gestor, 17/12/2026). Dados de exemplo.
// Uso: node --experimental-strip-types testes/de-para.mts
import { codigosNaPergunta, pecaParecidaNaVista, resolverDePara, textoDePara, type ParDePara } from "../src/lib/de-para.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

const P = (fonte: ParDePara["fonte"], antigo: string, novo: string, extra: Partial<ParDePara> = {}): ParDePara =>
  ({ fonte, tipo: "substituido", antigo, novo, novo_texto: novo, ...extra });

const pares: ParDePara[] = [
  // cadeia CB-204: 191957-7 → 197165-8 (vista) e Telecontrol 191957-7 → 194992-4; 197165-8 → 194992-4
  P("vista_makita", "1919577", "1971658", { modelo: "GA7020" }),
  P("telecontrol", "1919577", "1949924", { novo_texto: "194992-4", descricao_nova: "ESCOVA CB-204" }),
  P("telecontrol", "1971658", "1949924", { novo_texto: "194992-4" }),
  // cadeia de 3: A → B → C
  P("telecontrol", "AAA111", "BBB222"),
  P("planilha_makita", "BBB222", "CCC333"),
  // laço
  P("telecontrol", "LLL001", "LLL002", { tipo: "equivalente" }),
  P("telecontrol", "LLL002", "LLL001", { tipo: "equivalente" }),
  // divergência entre fontes
  P("telecontrol", "1254193", "1228871"),
  P("vista_makita", "1254193", "1230999", { modelo: "GA5010" }),
  // vista Makita de outro modelo, sem outra fonte
  P("vista_makita", "6963042", "6939502", { modelo: "HR2470" }),
  P("vista_makita", "6963042", "6973223", { modelo: "HP1630" }),
  // Bling: relacionado (parênteses)
  P("bling_nome", "1615819028", "1600A01U33", { tipo: "relacionado", novo_texto: "1600A01U33" }),
];

const cb = resolverDePara("191957-7", pares, "GA7020");
ok(cb.atual === "1949924", "CB-204: Telecontrol ganha e a cadeia termina em 194992-4");
ok(cb.divergentes.length === 0, "CB-204: a vista leva ao mesmo código final (não é divergência)");
ok(textoDePara(cb).includes("194992-4") && textoDePara(cb).includes("Telecontrol"), "texto cita código atual e fonte");

const c3 = resolverDePara("AAA111", pares);
ok(c3.atual === "CCC333" && c3.caminho.length === 2, "segue A → B → C");
ok(textoDePara(c3).includes("passou por BBB222"), "texto mostra o caminho");

const laco = resolverDePara("LLL001", pares);
ok(laco.atual === "LLL001" && laco.equivalentes.some((e) => e.codigo === "LLL002"), "ida e volta = equivalente, não troca o código");

const div = resolverDePara("125419-3", pares, "GA5010");
ok(div.atual === "1228871", "divergência: vale o Telecontrol");
ok(div.divergentes.some((d) => d.atual === "1230999"), "divergência: mostra o que a vista indica");
ok(textoDePara(div).includes("conferir"), "divergência: texto pede para conferir");

const cabo = resolverDePara("696304-2", pares, "HR2470");
ok(cabo.atual === "6939502", "vista Makita: usa a do modelo da máquina");
const caboSem = resolverDePara("696304-2", pares, null);
ok(caboSem.caminho.length === 1, "vista Makita sem modelo: usa uma delas");
ok(resolverDePara("696304-2", pares, "MARTELETE HR2470 127V MAKITA").atual === "6939502", "vista Makita: acha o modelo dentro do texto do equipamento");

const rel = resolverDePara("1615819028", pares);
ok(rel.atual === "1615819028" && rel.relacionados.some((r) => r.codigo === "1600A01U33"), "nome do Bling (parênteses): só aviso, não troca");

ok(resolverDePara("999999-9", pares).caminho.length === 0 && textoDePara(resolverDePara("999999-9", pares)) === "", "sem troca: nada a dizer");

// ciclo em substituídos não trava
const ciclo = resolverDePara("X00001", [P("telecontrol", "X00001", "X00002"), P("telecontrol", "X00002", "X00001")]);
ok(ciclo.laco && ciclo.caminho.length === 1, "ciclo de substituídos para no laço");

// peça de outra versão
const vista = [
  { codigo: "1600A01U34", nome: "Embolo De Martelo" },
  { codigo: "1600A01U33", nome: "Mancal de acionamento" },
  { codigo: "1617000556", nome: "Eixo Castelo" },
];
ok(pecaParecidaNaVista("EMBOLO DO MARTELO", vista)?.codigo === "1600A01U34", "êmbolo antigo acha o da vista");
ok(pecaParecidaNaVista("MANCAL DE ACIONAMENTO (1600A01U33)", vista)?.codigo === "1600A01U33", "mancal acha o da vista");
ok(pecaParecidaNaVista("INTERRUPTOR", vista) === null, "peça sem parecida: nada");

ok(JSON.stringify(codigosNaPergunta("Serve o 1600A01U34 ou o 194992-4 na HR2470? E o 1950012?")) === JSON.stringify(["1600A01U34", "194992-4", "1950012"]), "acha códigos na pergunta (sem o modelo)");

// Caso de Marcus (17/12): vista GWS 9-125 S item 838 1619P14111; no Bling o produto
// 1619P16293 se chama "JOGO DE ENGRENAGENS (1619P14111)" ou "(COD.ANTIGO 1619P14111)".
const engrenagem = [
  P("bling_nome", "1619P16293", "1619P14111", { tipo: "relacionado", novo_texto: null }),
];
const rEng = resolverDePara("1 619 P14 111", engrenagem);
ok(rEng.caminho.length === 0 && rEng.relacionados.some((x) => x.codigo === "1619P16293"), "só parênteses: o produto do Bling aparece como citado (1619P16293)");
const rEng2 = resolverDePara("1619P14111", [P("bling_nome", "1619P14111", "1619P16293", { novo_texto: "1619P16293" }), ...engrenagem]);
ok(rEng2.atual === "1619P16293" && rEng2.atualTexto === "1619P16293", "COD.ANTIGO no nome: código novo 1619P16293");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
