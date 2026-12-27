// Regras da Lista de compra. Uso: npm run teste:compras
import { faltaDaPeca, marcacaoInicial, margemDaOs, pecasFaltando, resumir, type OsAvaliada, type ParteAvaliada, type PecaAvaliada } from "../src/lib/aprovacao.ts";
import {
  atende, chegaTarde, cobertura, dividir, grupoDoItem, lerRetorno, marcarInicial, melhor, minutosDoPrazo, montarLinhas, ninguemTem, niveis, passaDoLimite, porFornecedor, pronta,
  proximoNivel, receber, respostaAnterior, soTem, sugerirEstoque, textoCompra, textoPedido, valorDaLinha, type Cotacao, type ItemCompra, type Regra,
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

ok(niveis("Bosch")[0].join() === "TV Lar,Xavier" && niveis("makita")[0].join() === "Makita" && niveis("Skil")[0].join() === "Gama", "ordem por marca");
const [l] = montarLinhas([item(1, 1, "515611-3"), item(2, 2, "515611.3")], new Map());
ok(l.qtd === 2 && l.itens.length === 2, "a mesma peça de duas OS vira uma linha");
ok(montarLinhas([item(1, 1, "A1"), item(2, null, "A1")], new Map()).length === 2 && grupoDoItem(item(1, null, "A-1")) === "E:A1", "estoque separado da OS");
ok(marcarInicial(l, r).join() === "Makita,Gama", "Makita com OS para hoje: pede na Gama junto");
ok(marcarInicial({ marca: "Makita", itens: [item(2, 2, "X")] }, r).join() === "Makita", "com folga: só a Makita");
ok(marcarInicial({ marca: "Bosch", itens: [] }, r).join() === "TV Lar,Xavier", "Bosch: TV Lar e Xavier juntos");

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
const nao = (f: string) => cot(f, { respondido: true, naoTem: true });
ok(proximoNivel(com([nao("Makita")])).join() === "Gama" && !proximoNivel(com([nao("Makita"), cot("Gama")])).length, "não tem: passa para o próximo fornecedor");
ok(ninguemTem(com(["Makita", "Gama", "ATD", "Santos"].map(nao))) && !ninguemTem(com([nao("Makita")])), "ninguém tem");

const t = lerRetorno("Bom dia! 515611-3 tenho 2, R$ 1.189,90 cada, chega em 2 horas. 2607200ex1 não tenho. N 398 EX R$48 amanhã", ["515611-3", "2607200EX1", "N398EX", "999"]);
ok(t.get("515611-3")!.preco === 1189.9 && t.get("515611-3")!.qtd === 2 && t.get("515611-3")!.prazo === "2 horas", "lê preço, quantidade e prazo", t.get("515611-3"));
ok(t.get("2607200EX1")!.naoTem && t.get("N398EX")!.preco === 48 && !t.has("999"), "lê não tem, código espaçado e ignora o que não veio", [...t]);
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
ok(textoCompra("Gama", [{ codigo: "A", qtd: 1, preco: 10 }, { codigo: "A", qtd: 2, preco: 10 }], "Bia Souza").replace(/\s/g, " ") === "Bia, pode separar para a BSH Norte: A, 3 un., R$ 10,00 cada" && textoCompra("Makita", [{ codigo: "A", qtd: 1, preco: 10 }]) === "A\t1", "texto do pedido de compra");
ok(unidadesNaSacola({ situacao: "ok", origem: "Compra Gama", guardada: 1, recebida: 2 }, 5) === 3 && unidadesNaSacola({ situacao: "ok", origem: "Compra Gama", guardada: 1 }, 5) === 5 && unidadesNaSacola({ situacao: "ok", origem: "Estoque", guardada: 2 }, 5) === 2, "sacola soma estoque e a parte que chegou");
const pc = (fornecedor: string, codigo: string, qtd: number, valor: number, os: string) => ({ fornecedor, codigo, nome: codigo, qtd, valor, os });
const pf = porFornecedor([pc("Hunter", "Z", 1, 0, "OS 9"), pc("Xavier", "A", 1, 10, "OS 1"), pc("TV Lar", "B", 1, 50, "OS 1"), pc("Xavier", "A", 2, 20, "OS 2")]);
ok(pf.map((f) => f.fornecedor).join() === "TV Lar,Xavier,Hunter" && pf[1].total === 30 && pf[1].pecas.length === 1 && pf[1].pecas[0].qtd === 3 && pf[1].pecas[0].os === "OS 1, OS 2", "compra por fornecedor soma a mesma peça e o valor");

const guardada = (fornecedor: string, preco: number | null, naoTem = false) => ({ grupo: "A", fornecedor, naoTem, preco });
ok(respostaAnterior([guardada("Gama", 90), guardada("Xavier", 70), guardada("Gama", 90), guardada("Gama", 100)], "A", "Gama")?.preco === 100, "resposta nova não apaga a anterior");
ok(respostaAnterior([guardada("Gama", 90), guardada("Gama", null, true)], "A", "Gama")?.naoTem === true && respostaAnterior([guardada("Gama", 90)], "A", "Gama") === null && respostaAnterior([], "A", "Gama") === null, "antes não tinha, ou primeira resposta");
// Aprovação na Gerência: tudo muda com o que o gestor marca.
const pt = (id: number, qtd: number, preco: number, tarde = false): ParteAvaliada => ({ id, fornecedor: "Gama", qtd, preco, chega: "2 horas", tarde, ultima: null });
const pa = (chave: string, qtd: number, tem: number, venda: number, custo: number | null, partes: ParteAvaliada[]): PecaAvaliada => ({ chave, codigo: chave, nome: chave, qtd, tem, venda, custo, partes });
const oa = (id: number, mao: number, pecas: PecaAvaliada[]): OsAvaliada => ({ id, n: String(id), maq: "", saida: "", mao, recusada: false, pecas, avisos: [] });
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
const r0 = resumir([O1], [], new Set());
ok(r0.total === 0 && r0.margem === null && r0.completas === 0 && pecasFaltando(O1, new Set()).length === 1 && faltaDaPeca(O1.pecas[0], new Set()) === 3, "nada marcado");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
