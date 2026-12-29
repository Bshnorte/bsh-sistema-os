// Biblioteca técnica: leitura do JSON da Bosch e ligação máquina → versão.
// Uso: node --experimental-strip-types testes/biblioteca.mts
import { compararPosicao, acharVersoes, chaveCodigo, chaveModelo, compararListas, lerApelidos, lerDiagramaBosch, lerPreco, marcaDoSiteBosch, ORIGEM_BOSCH, compararVersoesPecas, ordenarPorEtiqueta, versaoPadrao, type VersaoResumo } from "../src/lib/biblioteca.ts";
import { tensaoNoTexto, modelosBoschNoTexto, contarModelosBosch } from "../src/lib/biblioteca.ts";
import { contarModelosMakita, lerColetaMakita, modelosMakitaNoTexto, tensaoDaLinhaMakita } from "../src/lib/biblioteca-makita.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "OK    " : "FALHA "}${nome}${ok ? "" : ` => ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}

igual("chave do modelo", chaveModelo("Bosch GBH 2-24 D"), "GBH224D");
igual("chave sem espaço igual", chaveModelo("gbh 2-24d"), "GBH224D");
igual("chave do código", chaveCodigo("3 601 C77 5D0"), "3601C775D0");
igual("preço", [lerPreco(" 5,43"), lerPreco("1.234,56"), lerPreco("")], [5.43, 1234.56, null]);
igual("apelidos", lerApelidos("GWS 850, gws850", "GWS 850 BT"), ["GWS850BT", "GWS850"]);

// Formato real (resumido) da vista explodida da Bosch.
const bosch = {
  productId: "23116",
  productName: "GWS 850 BT",
  productDetails: { productNumber: "3 601 C77 5D0", tradingDescription: "GWS 850 BT", voltage_1: "127 V", countryId: "BR", description: "Esmerilhadeira" },
  spareParts: [{
    page: 1,
    imagePath: "https://www.boschtoolservice.com/resource/public/images/3601C775.E01.gif",
    list: [
      { illustrationNumber: "1", position: "3", partName: "Induzido", partNumber: "1604010B9P", partNumberFormatted: "1 604 010 B9P", quantity: 1, posxmin: 10, posxmax: 20, posymin: 30, posymax: 40, price: " 210,50" },
      { illustrationNumber: "1", position: "3/13.0", partName: "Anel", partNumber: "160460102X", partNumberFormatted: "1 604 601 02X", quantity: 4, posxmin: 1, posxmax: 2, posymin: 3, posymax: 4, price: "",
        hasSubstitution: true, substitutePart: { partNumber: "160460102S", partNumberFormatted: "1 604 601 02S", partName: "Anel de retenção" } },
    ],
  }],
};
const v = lerDiagramaBosch(bosch);
igual("versão lida", [v.modelo, v.codigo, v.tensao, v.pais, v.paginas.length, v.paginas[0].pecas.length], ["GWS 850 BT", "3601C775D0", "127V", "BR", 1, 2]);
igual("peça com substituto", [v.paginas[0].pecas[1].substitutoCodigo, v.paginas[0].pecas[1].quantidade, v.paginas[0].pecas[1].precoReferencia], ["160460102S", 4, null]);
igual("posição = número do desenho", v.paginas[0].pecas.map((p) => p.posicao), ["3", "3/13"]);
igual("ordem das posições", ["16", "3/13", "4", "3", "1/2", "670/602"].sort(compararPosicao), ["1/2", "3", "3/13", "4", "16", "670/602"]);
let recusou = false;
try { lerDiagramaBosch({ ...bosch, spareParts: [{ ...bosch.spareParts[0], imagePath: "https://outro.site/x.gif" }] }); } catch { recusou = true; }
igual("recusa desenho fora da Bosch", recusou, true);
igual("comparar listas", compararListas([{ posicao: "3", codigo: "1604010B9P", substituto_codigo: null }, { posicao: "9", codigo: "VELHO", substituto_codigo: null }], v.paginas[0].pecas),
  { novas: ["160460102X"], sairam: ["VELHO"], substituidas: ["160460102X>160460102S"] });

const versoes: VersaoResumo[] = [
  { id: "a", fabricante: "Bosch", modelo: "GWS 850 BT", codigo_produto: "3601C775D0", codigo_formatado: "3 601 C77 5D0", tensao: "127V", pais: "BR", apelidos: ["GWS850BT", "GWS850"] },
  { id: "b", fabricante: "Bosch", modelo: "GWS 850 BT", codigo_produto: "3601C775E0", codigo_formatado: "3 601 C77 5E0", tensao: "220V", pais: "BR", apelidos: ["GWS850BT", "GWS850"] },
  { id: "c", fabricante: "Bosch", modelo: "GBH2-24 D", codigo_produto: "3611BA02D0", codigo_formatado: "3 611 BA0 2D0", tensao: "127V", pais: "BR", apelidos: ["GBH224D"] },
];
const v220 = lerDiagramaBosch({ ...bosch, productDetails: { ...bosch.productDetails, productNumber: "3 601 HF1 1E0", tradingDescription: "GWS 2200-180 Bare", voltage_1: "127 V", countryId: "BR 220V" } });
igual("tensão vem do país quando a Bosch escreve 'BR 220V'", [v220.tensao, v220.pais, v220.modelo], ["220V", "BR", "GWS 2200-180"]);
versoes.push({ id: "d", fabricante: "Bosch", modelo: "GSB 18V-50", codigo_produto: "3601JH51E0", codigo_formatado: "3 601 JH5 1E0", tensao: "18V", pais: "LAM", apelidos: ["GSB18V50"] });
const ids = (r: ReturnType<typeof acharVersoes>) => ({ certas: r.certas.map((x) => x.id), parecidas: r.parecidas.map((x) => x.id), porCodigo: r.porCodigo });
igual("GWS 850 127V liga direto", ids(acharVersoes(versoes, { modelo: "GWS 850", tensao: "127V" })), { certas: ["a"], parecidas: [], porCodigo: false });
igual("GWS 850 220V liga direto", ids(acharVersoes(versoes, { modelo: "gws 850", tensao: "220V" })), { certas: ["b"], parecidas: [], porCodigo: false });
igual("sem tensão mostra as duas", ids(acharVersoes(versoes, { modelo: "GWS 850", tensao: "" })), { certas: [], parecidas: ["a", "b"], porCodigo: false });
igual("plaqueta manda", ids(acharVersoes(versoes, { modelo: "qualquer", tensao: "127V", codigo: "3 601 C77 5E0" })), { certas: ["b"], parecidas: [], porCodigo: true });
igual("GBH 2-24 D 127V", ids(acharVersoes(versoes, { modelo: "GBH 2-24 D", tensao: "127V" })), { certas: ["c"], parecidas: [], porCodigo: false });
igual("GBH 2-24 D 220V sem versão: mostra a 127V só como parecida", ids(acharVersoes(versoes, { modelo: "GBH 2-24 D", tensao: "220V" })), { certas: [], parecidas: ["c"], porCodigo: false });
igual("GWS 850 CE não liga direto (só \"confira a plaqueta\")", ids(acharVersoes(versoes, { modelo: "GWS 850 CE", tensao: "127V" })), { certas: [], parecidas: ["a"], porCodigo: false });
// OS 95036 (gestor, 21/12/2026): "127" sem V é tensão; modelo existente nunca mistura outro modelo.
igual("tensão sem V: 127 e 110 = 127V, 220 = 220V", [tensaoNoTexto("MARTELETE GBH 2-24 D 127 BOSCH"), tensaoNoTexto("SERRA GDC 150 110 BOSCH"), tensaoNoTexto("GBH 2-24 D 220"), tensaoNoTexto("GBH 2-24 D 110V")], ["127V", "127V", "220V", "127V"]);
igual("número de modelo não vira tensão", [tensaoNoTexto("GKS 220"), tensaoNoTexto("GKS 220 BOSCH")], [null, null]);
{
  const gbh: VersaoResumo[] = [
    { id: "d220", fabricante: "Bosch", modelo: "GBH 2-24 D", codigo_produto: "3611BA02E0", codigo_formatado: "3 611 BA0 2E0", tensao: "220V", pais: "BR", apelidos: ["GBH224D"] },
    { id: "dse127", fabricante: "Bosch", modelo: "GBH 2-24 DSE", codigo_produto: "0611228612", codigo_formatado: "0 611 228 612", tensao: "127V", pais: "BR", apelidos: ["GBH224DSE"] },
    { id: "dsr127", fabricante: "Bosch", modelo: "GBH 2-24 DSR", codigo_produto: "3611B28712", codigo_formatado: "3 611 B28 712", tensao: "127V", pais: "BR", apelidos: ["GBH224DSR"] },
  ];
  igual("95036 com a 127V gravada como \"GBH2-24 D\": casa certo", ids(acharVersoes([...gbh, { id: "d127", fabricante: "Bosch", modelo: "GBH2-24 D", codigo_produto: "3611BA02D0", codigo_formatado: "3 611 BA0 2D0", tensao: "127V", pais: "BR", apelidos: ["GBH224D"] }], { modelo: "MARTELETE GBH 2-24 D 127 BOSCH" })), { certas: ["d127"], parecidas: [], porCodigo: false });
  igual("95036 sem a 127V: só o GBH 2-24 D (outra tensão), sem DSE/DSR", ids(acharVersoes(gbh, { modelo: "MARTELETE GBH 2-24 D 127 BOSCH" })), { certas: [], parecidas: ["d220"], porCodigo: false });
}
igual("modelo fora da biblioteca", ids(acharVersoes(versoes, { modelo: "HR2470", tensao: "127V" })), { certas: [], parecidas: [], porCodigo: false });

igual("bateria com uma versão liga direto", ids(acharVersoes(versoes, { modelo: "GSB 18V-50", tensao: "bateria" })), { certas: ["d"], parecidas: [], porCodigo: false });
igual("GWS 850 sem tensão segue pedindo conferência", ids(acharVersoes(versoes, { modelo: "GWS 850", tensao: "bateria" })), { certas: [], parecidas: ["a", "b"], porCodigo: false });
igual("modelo por extenso do Bling", ids(acharVersoes(versoes, { modelo: "SERRA MARMORE GWS-850 110V BOSCH", tensao: "" })), { certas: ["a"], parecidas: [], porCodigo: false });
igual("modelo por extenso 220", ids(acharVersoes(versoes, { modelo: "Esmerilhadeira gws 850 220v Bosch", tensao: "220V" })), { certas: ["b"], parecidas: [], porCodigo: false });
igual("número maior não confunde", ids(acharVersoes(versoes, { modelo: "SERRA GWS 8500 127V", tensao: "" })).certas, []);
igual("etiqueta: mais recente primeiro", ordenarPorEtiqueta([{ id: "x", etiqueta: "mais_antiga" }, { id: "y" }, { id: "z", etiqueta: "mais_recente" }]).map((v) => v.id), ["z", "y", "x"]);
igual("padrão = escolhida, senão mais recente", [
  versaoPadrao([{ ...versoes[0], etiqueta: "mais_antiga" }, { ...versoes[1], etiqueta: "mais_recente" }], null),
  versaoPadrao([{ ...versoes[0], etiqueta: "mais_antiga" }, { ...versoes[1], etiqueta: "mais_recente" }], "a"),
  versaoPadrao([versoes[0], versoes[1]], null),
], ["b", "a", null]);
versoes.push({ id: "e", fabricante: "Bosch", modelo: "GWS 700", codigo_produto: "3601CA30E1", codigo_formatado: "3 601 CA3 0E1", tensao: "230V", pais: "BR", apelidos: ["GWS700"] });
igual("230 V da Bosch liga com 220 V", ids(acharVersoes(versoes, { modelo: "GWS 700", tensao: "220V" })).certas, ["e"]);
const pc = (posicao: string, codigo: string, nome: string, extra: Record<string, unknown> = {}) => ({ posicao, codigo, codigoFormatado: codigo, nome, quantidade: 1, ...extra });
const cmp = compararVersoesPecas(
  [pc("3", "IND127", "Induzido"), pc("16", "PORTA", "Porta-Escovas"), pc("16", "PORTA", "Porta-Escovas"), pc("21", "CAIXA", "Caixa"), pc("9", "VELHO", "Letreiro", { substitutoCodigo: "NOVO", substitutoFormatado: "NOVO" })],
  [pc("3", "IND220", "Induzido"), pc("16", "PORTA", "Porta-Escovas"), pc("40", "SO-B", "Punho"), pc("9", "NOVO", "Letreiro")],
);
igual("comparação: iguais (com substituto e sem repetir)", cmp.iguais.map((x) => x.a.codigo), ["NOVO", "PORTA"]);
igual("comparação: induzido muda de código", cmp.mudam.map((x) => `${x.a.codigo}>${x.b.codigo}`), ["IND127>IND220"]);
igual("comparação: só numa", [cmp.soA.map((x) => x.codigo), cmp.soB.map((x) => x.codigo)], [["CAIXA"], ["SO-B"]]);

// ---------- Makita (tabela lida da tela do Web-MSI) ----------
const L = (item: string, codigo: string, descricao: string, extra: Record<string, string> = {}) => ({ item, codigo, descricao, quantidade: "1", ...extra });
const coletaMk = {
  modelo: "HR2470", descricao: "MARTELETE COMBINADO 24MM", pais: "BR", origemUrl: "https://makita-msi.com/diagram-parts-list/HR2470/BR",
  paginas: [{ pagina: 1, imagemUrl: "https://contents.makmate.com/models/HR2470/WW/1/layer1.png", largura: 3570, altura: 5052,
    numeros: [{ n: "1", x1: 10, y1: 10, x2: 30, y2: 30 }, { n: "8", x1: 100, y1: 100, x2: 120, y2: 120 }, { n: "14", x1: 200, y1: 200, x2: 220, y2: 220 }] }],
  linhas: [
    L("001", "621706-3", "Estator 115V", { observacao: "127V" }),
    L("001", "621708-9", "Estator 220-240V", { observacao: "220-240V" }),
    L("008", "345360-6", "Guia da mola", { novoAntigo: "*" }),
    L("008-1", "346677-0", "Guia da mola", { intercambiabilidade: "<" }),
    L("C10", "263005-3", "Pino de borracha 6"),
    L("014", "619899-8", "Rotor", { novoAntigo: "*" }),
    L("014-1", "619899-8", "Rotor"),
    L("F05", "1918R1-4", "Tampa de vedação", { cor: "-" }),
  ],
};
const mk = lerColetaMakita(coletaMk);
igual("makita: uma versão por tensão", mk.map((v) => `${v.codigo}|${v.tensao}|${v.codigoFormatado}`), ["HR2470127V|127V|HR2470 127V", "HR2470220V|220V|HR2470 220V"]);
const p127 = mk[0].paginas[0].pecas;
igual("makita: peças da 127V", p127.map((p) => `${p.posicao} ${p.codigoFormatado}${p.substitutoFormatado ? ">" + p.substitutoFormatado : ""}`), ["1 621706-3", "8 345360-6>346677-0", "8 346677-0", "C10 263005-3", "14 619899-8", "F05 1918R1-4"]);
igual("makita: ponto no desenho só na linha atual", p127.filter((p) => p.xMin !== null).map((p) => p.codigoFormatado), ["621706-3", "346677-0", "619899-8"]);
igual("makita: conjunto aponta a posição", p127[3].observacao, "vem no conjunto da posição 8 (346677-0)");
igual("makita: tensão da linha", ["127V", "115V", "220-240V", "230V", "", "PRETO"].map(tensaoDaLinhaMakita), ["127V", "127V", "220V", "220V", "", ""]);
const mkGa = lerColetaMakita({ ...coletaMk, modelo: "GA7020", linhas: [
  L("013A", "516941-5", "Conjunto de armadura 115V", { novoAntigo: "*" }),
  L("013-1A", "517791-1", "Conjunto de armadura 115V"),
  L("013-1E", "517791-1", "Conjunto de armadura 115V"),
  L("013-1B", "517792-9", "Conjunto de armadura 220-240V"),
  L("014", "619899-8", "Rolamento"),
] });
igual("makita: item com letra e tensão no nome", mkGa.map((v) => `${v.codigoFormatado}: ${v.paginas[0].pecas.map((p) => `${p.posicao} ${p.codigoFormatado}${p.substitutoFormatado ? ">" + p.substitutoFormatado : ""}`).join(", ")}`), [
  "GA7020 127V: 13 516941-5>517791-1, 13 517791-1, 14 619899-8",
  "GA7020 220V: 13 517792-9, 14 619899-8",
]);
const mkBat = lerColetaMakita({ ...coletaMk, modelo: "DHP490", descricao: "Parafusadeira/ Furadeira de Impacto a Bateria", linhas: [L("001", "251468-5", "Parafuso")] });
igual("makita bateria: versão única", mkBat.map((v) => `${v.codigo}|${v.tensao}`), ["DHP490|Bateria"]);
let recusouMk = false;
try { lerColetaMakita({ ...coletaMk, paginas: [{ ...coletaMk.paginas[0], imagemUrl: "https://outro.site/x.png" }] }); } catch { recusouMk = true; }
igual("makita: desenho fora do site recusado", recusouMk, true);
const vMk: VersaoResumo[] = mk.map((v, i) => ({ id: `m${i}`, fabricante: "Makita", modelo: v.modelo, codigo_produto: v.codigo, codigo_formatado: v.codigoFormatado, tensao: v.tensao, pais: "BR", apelidos: ["HR2470"] }));
igual("makita: liga pelo texto do Bling", ids(acharVersoes(vMk, { modelo: "MARTELETE HR2470 220V MAKITA" })).certas, ["m1"]);
igual("makita: chave sem a marca", chaveModelo("Makita HR2470"), "HR2470");
igual("makita: modelo no texto da OS", [
  modelosMakitaNoTexto("MARTELETE HR2470 220V MAKITA"),
  modelosMakitaNoTexto("ESMERILHADEIRA 9557HN 127V MAKITA 840W"),
  modelosMakitaNoTexto("PARAFUSADEIRA DHP-490 MAKITA\nobs"),
  modelosMakitaNoTexto("SERRA GDC 150 BOSCH"),
  modelosMakitaNoTexto("FURADEIRA MAKITA 127 V HP1640"),
], [["HR2470"], ["9557HN"], ["DHP490"], [], ["HP1640"]]);
igual("makita: contagem por modelo", contarModelosMakita(["HR2470 220V MAKITA", "HR2470 MAKITA 110V", "GA7020 MAKITA"], tensaoNoTexto), [
  { modelo: "HR2470", total: 2, v127: 1, v220: 1 }, { modelo: "GA7020", total: 1, v127: 0, v220: 0 },
]);

igual("Bosch no texto", ["FURADEIRA GSB 13 RE 127V BOSCH", "GWS 9-125S 220V", "SERRA MARMORE GDC-150 110V", "GSB 18V-50", "GSR 180-LI", "MAKITA GA7020", "GA7021 220V"].map(modelosBoschNoTexto),
  [["GSB 13 RE"], ["GWS 9-125 S"], ["GDC 150"], ["GSB 18V-50"], ["GSR 180-LI"], [], []]);
igual("contar Bosch", contarModelosBosch(["GDC 150 127V", "GDC-150 220V", "GKS 190", null]),
  [{ modelo: "GDC 150", total: 2, v127: 1, v220: 1 }, { modelo: "GKS 190", total: 1, v127: 0, v220: 0 }]);

// Skil e DeWalt (gestor, 29/12/2026): a Skil vem do mesmo site da Bosch, em outra seção.
igual("Skil: marca pelo endereço da coleta", [`${ORIGEM_BOSCH}/br/pt/skil/spareparts/api/product/explosionDiagram/31174`, `${ORIGEM_BOSCH}/br/pt/bosch-pt/spareparts/api/product/explosionDiagram/1`, ""].map(marcaDoSiteBosch), ["Skil", "Bosch", "Bosch"]);
igual("Skil e DeWalt: chave sem a marca", ["Skil 4400", "DeWalt D25133", "SKIL"].map(chaveModelo), ["4400", "D25133", ""]);
const vSk: VersaoResumo[] = [["127V", "F012440001"], ["220V", "F012440002"]].map(([tensao, c], i) => ({ id: `s${i}`, fabricante: "Skil", modelo: "4400", codigo_produto: c, codigo_formatado: c, tensao, pais: "BR", apelidos: ["SKIL4400", "4400SKIL", "4400"] }));
for (const modelo of ["4400", "SKIL 4400", "4400 SKIL", "SERRA MARMORE 4400 127V SKIL", "SERRA MARMORE SKIL 4400"])
  igual(`Skil 4400 escrita "${modelo}"`, ids(acharVersoes([...versoes, ...vSk], { modelo, tensao: "127V" })).certas, ["s0"]);

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
