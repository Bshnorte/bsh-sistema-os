// Biblioteca técnica: leitura do JSON da Bosch e ligação máquina → versão.
// Uso: node --experimental-strip-types testes/biblioteca.mts
import { compararPosicao, acharVersoes, chaveCodigo, chaveModelo, compararListas, lerApelidos, lerDiagramaBosch, lerPreco, compararVersoesPecas, ordenarPorEtiqueta, versaoPadrao, type VersaoResumo } from "../src/lib/biblioteca.ts";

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

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
