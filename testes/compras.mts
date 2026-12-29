// Regras da Lista de compra. Uso: npm run teste:compras
import { faltaDaPeca, marcacaoInicial, margemDaOs, pecasFaltando, porFornecedor, resumir, vencimento, type OsAvaliada, type ParteAvaliada, type PecaAvaliada } from "../src/lib/aprovacao.ts";
import {
  atende, chegaTarde, cobertura, comFrete, dividir, grupoDoItem, lerFrete, lerRetorno, marcarInicial, melhor, mudaTudo, marcaDaPeca, respostaDaPlanilha, minutosDoPrazo, montarLinhas, ninguemTem, niveis, passaDoLimite, porQueNao, prazoDaResposta, prazoPadrao, previsaoDeSaida, pronta,
  proximoNivel, receber, repartirChegada, respostaAnterior, freteDe, soHunter, soTem, sugerirEstoque, textoCompra, textoPedido, valorDaLinha, type Cotacao, type ItemCompra, type Linha, type Regra,
} from "../src/lib/compras.ts";
import { minutoManaus, REGRAS_INICIAIS, unidadesNaSacola } from "../src/lib/oficina.ts";

let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const item = (id: number, os: number | null, codigo: string, m: Partial<ItemCompra> = {}): ItemCompra => ({
  id, os, n: os == null ? null : String(os), chave: codigo.replace(/\W/g, ""), codigo, nome: "Induzido", marca: "Makita", qtd: 1, usado: null, situacao: "cotando", fornecedor: null, preco: null, prazo: null,
  hunterOs: null, hunterN: null, clienteAceitou: false, origem: "pcp", ...m,
});
const cot = (fornecedor: string, m: Partial<Cotacao> = {}): Cotacao => ({ fornecedor, marcado: true, escolhido: false, qtdPedida: null, enviado: true, respondido: false, naoTem: false, preco: null, qtdTem: null, prazo: null, ...m });
const resp = (f: string, preco: number, prazo = "2 horas", m: Partial<Cotacao> = {}) => cot(f, { respondido: true, preco, prazo, ...m });
const r: Regra = {
  agora: minutoManaus("2027-01-13T10:20:00-04:00"), regras: REGRAS_INICIAIS, cal: { feriados: new Set(), ausencias: new Map() },
  os: new Map([[1, { n: "95104", saida: "2027-01-14", porte: "maior" }], [2, { n: "95110", saida: "2027-01-20", porte: "pequena" }]]),
};

ok(niveis("Bosch")[0].join() === "TV Lar,Xavier" && niveis("makita")[0].join() === "Makita,Gama" && JSON.stringify(niveis("Skil")) === JSON.stringify(niveis("Bosch")) && JSON.stringify(niveis("DeWalt")) === '[["Xavier","Gama"]]' && marcaDaPeca("SKIL - ROTOR", "Bosch") === "Skil", "ordem por marca");
const [l] = montarLinhas([item(1, 1, "515611-3"), item(2, 2, "515611.3")], new Map());
ok(l.qtd === 2 && l.itens.length === 2, "a mesma peça de duas OS vira uma linha");
ok(montarLinhas([item(1, 1, "A1"), item(2, null, "A1")], new Map()).length === 2 && grupoDoItem(item(1, null, "A-1")) === "E:A1", "estoque separado da OS");
ok(marcarInicial({ marca: "Makita" }).join() === "Makita,Gama" && marcarInicial({ marca: "Bosch" }).join() === "TV Lar,Xavier", "já vêm marcados: Makita e Gama na Makita, TV Lar e Xavier na Bosch");
ok(marcaDaPeca("MAKITA - ROTOR 220V", "Bosch") === "Makita" && marcaDaPeca("ROLAMENTO 606", "Bosch") === "Bosch" && marcaDaPeca("Escova Makita", "Bosch") === "Bosch", "a marca no começo do nome da peça vale mais que a da máquina");
{
  const li = (grupo: string, c: Cotacao[], qtd = 1) => ({ grupo, qtd, cotacoes: c }), ls = [li("A", []), li("B", [cot("Gama", { enviado: false })]), li("C", [cot("Gama")]), li("D", [resp("Gama", 10)]), li("E", [cot("Gama", { marcado: false, respondido: true, naoTem: true })]), li("H", [], 0)];
  ok(mudaTudo(ls, "Gama", true).join() === "A" && mudaTudo(ls, "Gama", false).join() === "B" && mudaTudo(ls, "Xavier", true).join() === "A,B,C,D,E", "marcar e desmarcar tudo: o pedido, o respondido e o Hunter não mudam");
}

ok(minutosDoPrazo("2 horas") === 120 && minutosDoPrazo("3 dias") === 4320 && minutosDoPrazo("") === null, "prazos");
ok(chegaTarde(l, "24 horas", r).join() === "95104" && !chegaTarde(l, "2 horas", r).length, "24 horas não serve para a de amanhã");
const com = (c: Cotacao[]) => ({ ...l, cotacoes: c });
ok(melhor(com([resp("Makita", 90, "24 horas"), resp("Gama", 110)]), r)!.fornecedor === "Gama", "menor preço que chega a tempo");
ok(melhor(com([resp("Makita", 90), resp("Gama", 110)]), r)!.fornecedor === "Makita", "os dois a tempo: menor preço");
ok(melhor(com([resp("Makita", 90), resp("Gama", 110, "2 horas", { escolhido: true })]), r)!.fornecedor === "Gama", "a escolha do Henrique vale");
ok(melhor(com([resp("Makita", 90, "2 horas", { qtdTem: 1 }), resp("Gama", 110)]), r)!.fornecedor === "Gama" && soTem(l, resp("X", 1, "2 horas", { qtdTem: 1 })) === 1, "quem tem tudo antes de quem tem parte");
ok(melhor(com([cot("Makita")]), r) === null && !pronta(com([cot("Makita")]), r), "sem resposta não vai para aprovação");
ok(!pronta(com([resp("Internet", 50, "12 dias")]), r) && pronta({ ...com([resp("Internet", 50, "12 dias")]), itens: l.itens.map((i) => ({ ...i, clienteAceitou: true })) }, r), "internet só depois que o cliente aceita");
ok(valorDaLinha(com([resp("Makita", 90)]), r) === 180, "valor da linha");
// Peça do Hunter reservada para uma das duas OS: só a outra é comprada (28/12/2026).
const [comH] = montarLinhas(l.itens.map((i, k) => (k ? i : { ...i, hunterOs: 900, hunterN: "900" })), new Map([[l.grupo, [resp("Makita", 90)]]]));
ok(comH.qtd === l.qtd - l.itens[0].qtd && !soHunter(comH) && soHunter({ itens: [comH.itens[0]] }), "a reservada do Hunter sai da quantidade a pedir", comH.qtd);
ok(valorDaLinha(comH, r) === 90 * comH.qtd && dividir(comH, r).partes.map((x) => x.fornecedor).sort().join() === "Hunter,Makita", "Hunter sem custo para uma OS, compra para a outra", valorDaLinha(comH, r));
const nao = (f: string) => cot(f, { respondido: true, naoTem: true });
ok(proximoNivel(com([nao("Makita")])).join() === "Gama" && !proximoNivel(com([nao("Makita"), cot("Gama")])).length, "não tem: passa para o próximo fornecedor");
ok(ninguemTem(com(["Makita", "Gama", "ATD", "Santos"].map(nao))) && !ninguemTem(com([nao("Makita")])), "ninguém tem");

const t = lerRetorno("Bom dia! 515611-3 tenho 2, R$ 1.189,90 cada, chega em 2 horas. 2607200ex1 não tenho. N 398 EX R$48 amanhã", ["515611-3", "2607200EX1", "N398EX", "999"]);
ok(t.get("515611-3")!.preco === 1189.9 && t.get("515611-3")!.qtd === 2 && t.get("515611-3")!.prazo === "2 horas", "lê preço, quantidade e prazo", t.get("515611-3"));
ok(t.get("2607200EX1")!.naoTem && t.get("N398EX")!.preco === 48 && !t.has("999"), "lê não tem, código espaçado e ignora o que não veio", [...t]);
ok(["Gama", "TV Lar", "Xavier", "ABA", "ATD", "Santos", "Makita"].map(prazoPadrao).join() === "2 horas,2 horas,2 horas,2 horas,2 horas,2 horas,24 horas", "prazo padrão: Manaus em 2 horas, Makita em 24");
ok(prazoDaResposta(null, "tenho por 52,90", "Gama") === "2 horas" && prazoDaResposta("3 dias", "chega em 3 dias", "Gama") === "3 dias" && prazoDaResposta(null, "SOMENTEPRA PEDIDO", "Gama") === "" && prazoDaResposta(null, "sob encomenda", "Gama") === "", "o que ele escreveu vale; encomenda fica para o PCP escolher");
ok(lerRetorno("CB-3250 R$ 10,00", ["CB-325"]).size === 0, "não confunde código parecido");
ok(textoPedido("Makita", [{ codigo: "515611-3", qtd: 2 }], { primeiro: true }) === "515611-3\t2" && textoPedido("Gama", [{ codigo: "A", qtd: 1 }], { primeiro: false }) === "Preciso das peças abaixo:\nA, 1 un.", "texto do pedido");
const s = sugerirEstoque([
  { codigo: "CB-325", nome: "Escova", marca: "Makita", saiu: 14, saldo: 3, custo: 7 }, { codigo: "CARO", nome: "Induzido", marca: "Makita", saiu: 14, saldo: 0, custo: 300 },
  { codigo: "CHEIO", nome: "Rolamento", marca: "Bosch", saiu: 5, saldo: 20, custo: 5 }, { codigo: "SEM", nome: "?", marca: "", saiu: 9, saldo: null, custo: 5 },
]);
ok(s.length === 1 && s[0].codigo === "CB-325" && s[0].qtd === 4, "repor só a barata, que gira e está acabando", s);
ok(passaDoLimite(100, 11) && !passaDoLimite(100, 10), "limite de 10%");
const p = (chave: string, sit: "ok" | "falta" | "comprada") => ({ chave, codigo: chave, nome: "", qtd: 1, tem: 0, sit, origem: null, usado: null, lote: null, chega: null });
const B1 = new Map([["B", 1]]);
ok(atende({ pecas: [p("A", "ok"), p("B", "falta")] }, B1).tudo && atende({ pecas: [p("B", "falta"), p("C", "falta")] }, B1).falta.join() === "C", "atende tudo ou diz o que falta");
const at = atende({ pecas: [p("A", "ok"), p("B", "falta"), p("C", "falta")] }, B1);
ok(at.vai === 1 && at.total === 2 && !at.tudo, "atende em parte: conta as peças que vêm e as que faltavam");
const cinco = { ...p("B", "falta"), qtd: 5, tem: 1 };
ok(!atende({ pecas: [cinco] }, new Map([["B", 3]])).tudo && atende({ pecas: [cinco] }, new Map([["B", 4]])).tudo, "3 de 4 que faltam não resolve a peça");
ok(atende({ pecas: [{ ...cinco, caminho: 1 }] }, new Map([["B", 3]])).tudo && !atende({ pecas: [{ ...cinco, caminho: 1 }] }, new Map([["B", 3]]), false).tudo, "a parte já comprada em outro lote conta, menos no próprio lote comprado");
const parcial = com([resp("Gama", 110, "2 horas", { qtdTem: 1 })]), inteira = com([resp("Gama", 110)]);
const dp = dividir(parcial, r);
ok(dp.partes.length === 1 && dp.partes[0].item.os === 1 && dp.sobra.length === 1 && dp.sobra[0].item.os === 2, "quem só tem 1 atende a OS que sai antes", dp);
ok(cobertura([parcial], r, true).size === 1 && cobertura([inteira], r, true).size === 2 && cobertura([com([cot("Gama")])], r, true).size === 0 && valorDaLinha(parcial, r) === 110, "valor e cobertura só do que o fornecedor tem");
const varias = { ...com([resp("Gama", 100, "2 horas", { qtdTem: 3 }), resp("Xavier", 120), resp("Internet", 10, "12 dias")]), itens: [item(1, 1, "A", { qtd: 5 })], qtd: 5 };
const dv = dividir(varias, r).partes;
ok(dv.map((x) => `${x.fornecedor}${x.qtd}`).join() === "Xavier5", "havendo quem tenha tudo, compra num só", dv);
const escolhida = dividir({ ...varias, cotacoes: varias.cotacoes.map((c) => ({ ...c, escolhido: c.fornecedor === "Gama" })) }, r);
ok(escolhida.partes.map((x) => `${x.fornecedor}${x.qtd}`).join() === "Gama3,Xavier2" && !escolhida.sobra.length, "escolhida a que tem 3: as outras 2 vêm do próximo, nunca da internet", escolhida.partes);
ok(cobertura([{ ...inteira, itens: l.itens.map((i) => ({ ...i, fornecedor: "Gama" })) }], r, false).size === 2 && cobertura([{ ...inteira, itens: l.itens.map((i) => ({ ...i, fornecedor: "Gama", situacao: "chegou" as const })) }], r, false).size === 0, "depois de liberada vale o gravado; o que já chegou não conta de novo");
ok(receber([{ id: 1, qtd: 3 }, { id: 2, qtd: 1 }, { id: 3, qtd: 2 }], { 1: 2, 2: 9 }).map((x) => `${x.veio}/${x.falta}`).join() === "2/1,1/0,0/2", "recebe parte, nunca mais do que pediu");
const chegaram = (total: number) => { const x = repartirChegada([{ id: 9, qtd: 1 }, { id: 2, qtd: 2 }, { id: 5, qtd: 1 }], total); return [x[9], x[2], x[5]].join(); };
ok(chegaram(2) === "1,1,0" && chegaram(9) === "1,2,1" && chegaram(0) === "0,0,0", "veio menos: quem sai antes leva primeiro, estoque por último", chegaram(2));
ok(textoCompra("Gama", [{ codigo: "A", qtd: 1, preco: 10 }, { codigo: "A", qtd: 2, preco: 10 }], "Bia Souza").replace(/\s/g, " ") === "Bia, pode separar para a BSH Norte: A, 3 un., R$ 10,00 cada" && textoCompra("Makita", [{ codigo: "A", qtd: 1, preco: 10 }]) === "A\t1", "texto do pedido de compra");
ok(unidadesNaSacola({ situacao: "ok", origem: "Compra Gama", guardada: 1, recebida: 2 }, 5) === 3 && unidadesNaSacola({ situacao: "ok", origem: "Compra Gama", guardada: 1 }, 5) === 5 && unidadesNaSacola({ situacao: "ok", origem: "Estoque", guardada: 2 }, 5) === 2, "sacola soma estoque e a parte que chegou");
// Escolha do lote todo, contando a busca em cada fornecedor.
const li = (codigo: string, os: number, qtd: number, cotacoes: Cotacao[]): Linha => ({ ...montarLinhas([item(os * 100 + codigo.charCodeAt(0), os, codigo, { qtd })], new Map())[0], cotacoes });
const quemVende = (ls: Linha[], frete: number) => comFrete(ls, { ...r, frete }).map((x) => dividir(x, { ...r, frete }).partes.map((p) => `${p.fornecedor}${p.qtd}`).join("+")).join();
const duas = [li("A", 2, 1, [resp("Gama", 100), resp("Xavier", 90)]), li("B", 2, 1, [resp("Gama", 50)])];
ok(quemVende(duas, 25) === "Gama1,Gama1" && quemVende(duas, 5) === "Xavier1,Gama1", "R$ 10 a menos não paga outra busca de R$ 25, mas paga uma de R$ 5", [quemVende(duas, 25), quemVende(duas, 5)]);
const f25 = { ...r, frete: 25 }, juntas = comFrete(duas, f25);
ok(/Xavier cobra R\$\s10,00 a menos, mas seria mais uma busca \(R\$\s25,00\)/.test(porQueNao(juntas[0], f25) ?? "") && porQueNao(juntas[1], f25) === null, "diz por que não foi no mais barato", porQueNao(juntas[0], f25));
ok(quemVende([{ ...duas[0], cotacoes: duas[0].cotacoes.map((c) => ({ ...c, escolhido: c.fornecedor === "Xavier" })) }, duas[1]], 25) === "Xavier1,Gama1", "o toque do Henrique vale mais que o frete");
const pressa = [li("A", 1, 1, [resp("Gama", 100), resp("Xavier", 40, "3 dias")]), li("B", 1, 1, [resp("Xavier", 40, "3 dias"), resp("Gama", 90)])];
ok(quemVende(pressa, 25) === "Gama1,Gama1" && /chega depois do prazo/.test(porQueNao(comFrete(pressa, f25)[0], f25) ?? ""), "chegar no prazo vale mais que preço e frete");
ok(quemVende([li("A", 2, 5, [resp("Gama", 100, "2 horas", { qtdTem: 3 }), resp("Xavier", 200, "2 horas", { qtdTem: 2 })])], 500) === "Gama3+Xavier2", "cobrir a OS vale mais que o frete");
const internet = [li("A", 2, 1, [resp("Internet", 10, "12 dias")]), li("B", 2, 1, [resp("Gama", 50), resp("Xavier", 40)])];
ok(quemVende(internet, 25) === ",Xavier1" && porQueNao(internet[1], f25) === null, "internet não entra sem o cliente aceitar", quemVende(internet, 25));
const muitos = Array.from({ length: 30 }, (_, k) => li(String.fromCharCode(65 + k), k % 2 ? 1 : 2, 2, Array.from({ length: 9 }, (_, f) => resp(`F${f}`, 50 + ((k * 7 + f * 13) % 40))))), t0 = performance.now();
comFrete(muitos, f25); ok(performance.now() - t0 < 1500, "30 peças e 9 fornecedores em menos de 1,5 s", Math.round(performance.now() - t0));
ok(freteDe({ frete: 12, fretes: { Gama: 20 } }, "Gama") === 20 && freteDe({ frete: 12 }, "Gama") === 12 && freteDe({ frete: 12 }, "Internet") === 0, "busca: valor real do lote, senão a média; internet entrega");
ok(lerFrete(null) === 12 && lerFrete({ frete: 0 }) === 0 && lerFrete({ frete: 18.5 }) === 18.5 && lerFrete({ frete: -1 }) === 12, "custo da busca: R$ 12 até o gestor mudar");
ok(previsaoDeSaida({ saida: "2027-01-14", minuto: 900 }) === "qui 14/01, às 15h" && previsaoDeSaida({ saida: null, minuto: null }) === "sem data no Bling", "previsão de saída com data e hora", previsaoDeSaida({ saida: "2027-01-14", minuto: 900 }));

const guardada = (fornecedor: string, preco: number | null, naoTem = false) => ({ grupo: "A", fornecedor, naoTem, preco });
ok(respostaAnterior([guardada("Gama", 90), guardada("Xavier", 70), guardada("Gama", 90), guardada("Gama", 100)], "A", "Gama")?.preco === 100, "resposta nova não apaga a anterior");
ok(respostaAnterior([guardada("Gama", 90), guardada("Gama", null, true)], "A", "Gama")?.naoTem === true && respostaAnterior([guardada("Gama", 90)], "A", "Gama") === null && respostaAnterior([], "A", "Gama") === null, "antes não tinha, ou primeira resposta");
// Coluna da Makita preenchida pela planilha.
{
  const lm = (c: Partial<Cotacao>, qtd = 2) => ({ qtd, cotacoes: [cot("Makita", { enviado: false, ...c })] }), auto = { respondido: true, daPlanilha: "2027-01-13T10:00:00Z" };
  ok(JSON.stringify(respostaDaPlanilha(lm({}), 25, 58.3)) === '{"naoTem":false,"preco":58.3,"qtd":25}' && respostaDaPlanilha(lm({}), 0, 58.3)?.naoTem === true, "tem: preço e quantidade; não tem: marca que não tem");
  ok([respostaDaPlanilha(lm({}), 5, null), respostaDaPlanilha(lm({ marcado: false }), 5, 1), respostaDaPlanilha(lm({ respondido: true, preco: 50 }), 0, 1), respostaDaPlanilha(lm({}, 0), 5, 1), respostaDaPlanilha({ qtd: 1, cotacoes: [cot("Gama")] }, 5, 1)].every((x) => x === null), "não mexe: sem preço, desmarcada, respondida por uma pessoa, Hunter e outro fornecedor");
  ok(respostaDaPlanilha(lm({ ...auto, preco: 10, qtdTem: 5 }), 5, 10) === null && respostaDaPlanilha(lm({ ...auto, preco: 10, qtdTem: 5 }), 0, 10)?.naoTem === true, "planilha nova: refaz só o que mudou");
}

// Aprovação na Gerência: tudo muda com o que o gestor marca.
const pt = (id: number, qtd: number, preco: number, tarde = false): ParteAvaliada => ({ id, fornecedor: "Gama", qtd, preco, chega: "2 horas", tarde, ultima: null });
const pa = (chave: string, qtd: number, tem: number, venda: number, custo: number | null, partes: ParteAvaliada[]): PecaAvaliada => ({ chave, codigo: chave, nome: chave, qtd, tem, venda, custo, partes });
const oa = (id: number, mao: number, pecas: PecaAvaliada[]): OsAvaliada => ({ id, n: String(id), maq: "", saida: "", mao, total: 500, recebido: 200, conferir: false, recusada: false, pecas, avisos: [] });
const O1 = oa(1, 100, [pa("A", 5, 2, 80, 40, [pt(1, 3, 50)])]), O2 = oa(2, 60, [pa("B", 1, 0, 100, null, [pt(2, 1, 70, true)]), pa("C", 1, 0, 30, null, [])]), est = [{ ...pt(3, 1, 30), codigo: "E", nome: "E" }];
ok(marcacaoInicial([O1, O2], est).join() === "1,3", "a OS que não fica completa vem desmarcada");
ok(margemDaOs(O1, new Set([1]))?.pct === 43 && margemDaOs(O1, new Set([1]))?.lucro === 170 && margemDaOs(O1, new Set()) === null, "margem da OS: 3 compradas a R$ 50 e 2 da sacola a R$ 40", margemDaOs(O1, new Set([1])));
ok(margemDaOs(oa(3, 0, [pa("A", 5, 2, 80, null, [pt(1, 3, 50)])]), new Set([1])) === null && margemDaOs(oa(3, 0, [pa("A", 1, 0, 0, 40, [pt(1, 1, 50)])]), new Set([1])) === null, "sem custo ou sem venda não inventa margem");
const ra = resumir([O1, O2], est, new Set([1, 3]));
ok(ra.total === 180 && ra.estoque === 30 && ra.completas === 1 && ra.os === 2 && ra.faturamento === 500 && ra.incompletas === 0 && ra.margem === 38 && ra.passaEstoque, "números do alto só do que está marcado", ra);
const rb = resumir([O1, O2], est, new Set([1, 2]));
ok(rb.total === 220 && rb.completas === 1 && rb.incompletas === 70 && rb.estoque === 0 && !rb.passaEstoque, "comprar para OS que não completa aparece como dinheiro parado", rb);
const O4 = oa(4, 50, [pa("B", 1, 0, 100, 60, [pt(4, 1, 70, true)])]), rt = resumir([O4], [], new Set([4]));
ok(rt.completas === 1 && rt.tarde === 1 && rt.faturamento === 150, "completa, mas depois do prazo", rt);
ok(ra.aReceber === 300 && resumir([{ ...O1, recebido: 900 }], [], new Set([1])).aReceber === 0, "a receber só das completas, nunca negativo", ra.aReceber);
const cond = (fornecedor: string, dias: number | null, busca = 12) => ({ fornecedor, condicao: null, dias, busca });
const Xav = (id: number) => ({ ...pt(id, 1, 100), fornecedor: "Xavier" }), Hun = { ...pt(9, 1, 0), fornecedor: "Hunter, OS 9" };
const O5 = oa(5, 0, [pa("A", 2, 0, 80, null, [pt(5, 1, 50), Xav(6)]), pa("H", 1, 0, 80, null, [Hun])]), cxa = porFornecedor([O1, O5], est, new Set([1, 3, 5, 6, 9]), [cond("Gama", 0), cond("Xavier", 28, 20)]);
ok(cxa.pecas === 330 && cxa.buscas === 32 && cxa.hoje === 262 && cxa.depois === 100 && cxa.semCondicao === 0, "caixa: à vista e buscas hoje, boleto depois", cxa);
ok(cxa.fornecedores.map((x) => x.fornecedor).join() === "Gama,Xavier" && cxa.fornecedores[0].itens[0].qtd === 4 && cxa.fornecedores[0].itens[0].os.join() === "OS 1,OS 5", "mesma peça somada; Hunter fica fora", cxa.fornecedores);
ok(porFornecedor([O1], [], new Set([1]), [cond("Gama", null)]).semCondicao === 150 && vencimento(28, Date.parse("2026-12-28T23:00:00-04:00")) === "25/01", "sem condição não entra em hoje nem em depois");
const r0 = resumir([O1], [], new Set());
ok(r0.total === 0 && r0.margem === null && r0.completas === 0 && pecasFaltando(O1, new Set()).length === 1 && faltaDaPeca(O1.pecas[0], new Set()) === 3, "nada marcado");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
