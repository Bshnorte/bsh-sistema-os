// Regras da otimização de estoque (sem banco e sem Bling).
// Uso: node --experimental-strip-types testes/otimizacao-estoque.mts
import { ARRUMACAO_PADRAO, boaPosicao, faixa, faixas, foraDaSequencia, historico, lerArrumacao, lerRelatorio, lugarNoMapa, montarLugares, nomeLugar, somarMes, trocasSugeridas, type Giro } from "../src/lib/otimizacao-estoque.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const lugar = (t: string) => { const l = lugarNoMapa(t); return l && nomeLugar(l.prateleira, l.num); };

ok([["G1 PT4 *", "G1 PT4"], ["H388", "H3 PT88"], ["GAV61", "LOC 61"], ["F5 P103", "PRAT 5 PT103"], ["D7 CX1", "D7 CX1"], ["D6 4 *", "D6"], ["D5 CX", "D5"], ["G4", "G4 (soltas)"]].every(([a, b]) => lugar(a) === b) && lugar("LOJA") === null, "localização do Bling vira lugar no desenho");
ok(somarMes("2026-01", -1) === "2025-12" && somarMes("2026-11", 2) === "2027-01", "conta de meses");
const g: Giro = {
  pecas: [["A", "escova", "H1 PT26", 2], ["B", "mola", "H3 PT63", 0], ["C", "rolamento", "H5 PT23", 9], ["D", "anel", "G3 PT98", 1], ["E", "loja", "LOJA", 1], ["F", "errado", "G2 PT38", 1]],
  saidas: [["A", "2026-11", 20], ["A", "2026-12", 30], ["C", "2026-12", 50], ["D", "2026-10", 7], ["E", "2026-12", 99], ["F", "2026-12", 40]],
  mudancas: [["D", "D6", "2026-12"], ["D", "G1 PT1", "2026-12"]], arrumacao: {}, primeiraFoto: null, ultimaFoto: null, produtos: 6, semLer: 0,
};
const dois = montarLugares(g, ["2026-11", "2026-12"]);
ok(dois.get("H1.26")?.saiu === 50 && dois.size === 5 && dois.get("H3.63")?.comSaldo === 0, "soma os meses por lugar; loja fica fora do mapa");
ok(montarLugares(g, ["2026-10"]).get("D6.0")?.saiu === 7 && !montarLugares(g, ["2026-10"]).has("G3.98"), "mês antigo mostra o lugar da época");
ok(montarLugares(g, ["2026-10", "2026-11"]).get("G3.98")?.saiu === 7, "período de vários meses usa o lugar de hoje");
ok(foraDaSequencia({ prateleira: "G2", num: "38" }, ARRUMACAO_PADRAO) && !foraDaSequencia({ prateleira: "G2", num: "0" }, ARRUMACAO_PADRAO) && !foraDaSequencia({ prateleira: "G4", num: "85" }, ARRUMACAO_PADRAO), "pote de outra prateleira é marcado");
const t = trocasSugeridas(dois, ARRUMACAO_PADRAO, faixas(3));
ok(t.length === 1 && t[0].de.chave === "H1.26" && t[0].para.chave === "H3.63", "troca o que sai e está embaixo com o que não sai na altura da mão; número duvidoso não entra");
const h = historico(g);
ok(h.map((x) => `${x.mes} ${x.saiu} ${x.boas}`).join("|") === "2026-10 7 0|2026-11 20 0|2026-12 120 50", "histórico com a parte que saiu de lugar bom");
ok(boaPosicao("L") && boaPosicao("E4") && !boaPosicao("E6") && !boaPosicao("D4"), "lugar bom: perto da porta e na altura da mão");
ok(faixa(100, faixas(12)) === 0 && faixa(0, faixas(12)) === 4 && faixa(1, faixas(1)) === 3, "cores pelo tamanho do período");
ok(lerArrumacao("G1", [1, 45, 15])?.join() === "1,45,15" && [["G9", 1, 2, 1], ["G1", 5, 2, 1], ["G1", 1, 400, 9], ["G1", 1, 9, 0], ["G1", 1.5, 9, 2]].every(([k, ...v]) => lerArrumacao(k as string, v as number[]) === null), "arrumação sem sentido é recusada");
const r1 = lerRelatorio("Código\tProduto\tLocalização\tQuantidade *\tValor **\tParticipação\n6072RSF\tROLAMENTO\tH5 PT23 *\t1.548,0000\t9,00\t3 %\n6072RSF\tROLAMENTO\tH5 PT23 *\t1.548,0000\t9,00\t3 %\nTotal (1 Itens)\t\t\t\t\t");
ok(r1?.tipo === "saidas" && r1.linhas.length === 1 && r1.linhas[0].quantidade === 1548 && r1.linhas[0].local === "H5 PT23 *", "lê a tabela de saídas copiada do Bling, sem repetir linha");
const r2 = lerRelatorio("Código\tGTIN/EAN\tProduto\tLocalização\tUnidade\tQuantidade\nX1\t\tPEÇA\t\tPC\t-1,0000");
ok(r2?.tipo === "saldos" && r2.linhas[0].local === "" && r2.linhas[0].quantidade === -1 && lerRelatorio("qualquer coisa") === null, "lê a tabela de saldos e recusa outro texto");
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
