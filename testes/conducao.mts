// Lista da manhã, "Faça agora" e posição. Uso: npm run teste:conducao
import { aCaminho, efeitoDaChegada, listaDoDia, perguntas, porPrevisao, proximaRodada, rodadaDe, tarefas, textoManha, ultimas, type Compras, type LoteAberto, type Passo } from "../src/lib/conducao.ts";
import { montarLinhas, type Cotacao, type ItemCompra } from "../src/lib/compras.ts";
import { hora, minutoManaus, montarQuadro, REGRAS_INICIAIS, type Os, type Peca, type Pessoa } from "../src/lib/oficina.ts";

let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const J: Pessoa = { id: "janderson", nome: "Janderson", papel: "tecnico", coordenador: true }, G: Pessoa = { id: "gabriel", nome: "Gabriel", papel: "auxiliar", coordenador: false };
const iso = (s: string) => `${s}:00-04:00`, T = (s: string) => minutoManaus(iso(s)), agora = T("2027-01-13T10:40"), cal = { feriados: new Set<string>(["2027-01-20"]), ausencias: new Map<string, string>() };
const peca = (nome: string, sit: Peca["sit"], lote: number | null = null): Peca => ({ chave: nome, codigo: nome, nome, qtd: 1, sit, tem: sit === "ok" ? 1 : 0, origem: null, usado: null, lote, chega: null });
let id = 0;
const os = (saida: string | null, m: Partial<Os> = {}): Os => ({
  id: ++id, n: String(95000 + id), maq: "Furadeira", cli: "Cliente", marca: "Bosch", modelo: "", tensao: "", bling: "Aprovada", st: "separar", entrada: "2027-01-10", saida, minuto: null, proposta: null, limpa: true, prioridade: false, sacola: null, pecas: [peca("ROTOR", "")],
  esperaLavar: false, semPecaOk: false, porte: "media", demolidor: false, obs: 0, parou: null, prazoDecidido: true, novaEm: null, taxaOk: true, mudarNoBling: null, ...m,
});
const quadro = (l: Os[], em = agora) => montarQuadro({ os: l, emCurso: [], equipe: [J, G], cal, regras: REGRAS_INICIAIS, agora: em });
let it = 0;
const item = (o: Os, nome: string, m: Partial<ItemCompra> = {}): ItemCompra => ({ id: ++it, os: o.id, n: o.n, chave: nome, codigo: nome, nome, marca: "Bosch", qtd: 1, usado: null, situacao: "cotando", fornecedor: null, preco: null, prazo: null, hunterOs: null, hunterN: null, clienteAceitou: false, origem: "pcp", ...m });
const cot = (fornecedor: string, m: Partial<Cotacao> = {}): Cotacao => ({ fornecedor, marcado: true, escolhido: false, qtdPedida: null, enviado: false, respondido: false, naoTem: false, preco: null, qtdTem: null, prazo: null, ...m });
const lote = (n: number, situacao: LoteAberto["situacao"], itens: ItemCompra[], c: Record<string, Cotacao[]> = {}): LoteAberto => ({ id: n, situacao, itens, linhas: montarLinhas(itens, new Map(Object.entries(c))) });
const compras = (l: Os[], lotes: LoteAberto[] = []): Compras => ({ lotes, regra: { os: new Map(l.map((o) => [o.id, o])), cal, agora, regras: REGRAS_INICIAIS } });
const passo = (chave: string, resposta: string, em: number, previsto: number | null = null): Passo => ({ chave, resposta, em, previsto, texto: "", quem: "Henrique" });
const nada = new Set<number>(), r1030 = T("2027-01-13T10:30");

ok(rodadaDe(T("2027-01-13T10:29"), cal) === null && rodadaDe(agora, cal) === r1030 && hora(rodadaDe(T("2027-01-13T16:10"), cal)!) === "16h", "rodadas 10h30, 13h30 e 16h");
ok(rodadaDe(T("2027-01-16T11:00"), cal) === null && rodadaDe(T("2027-01-20T11:00"), cal) === null, "sábado e feriado não têm posição");
ok(proximaRodada(agora) === "às 13h30" && proximaRodada(T("2027-01-13T17:00")) === "no próximo dia de trabalho", "diz quando pergunta de novo");
{
  const longe = os("2027-02-10"), amanha = os("2027-01-14"), velha = os("2027-01-05"), comprada = os("2027-01-15", { pecas: [peca("ESCOVA", "falta")] }), l = [longe, velha, comprada, amanha];
  const t = tarefas(quadro(l), compras(l), [], nada);
  ok(t[0].abre.tipo === "separar" && t[0].abre.ids.join() === String(amanha.id), "separa só as que têm pressa, a vencida e a distante não entram", t);
  ok(t[1]?.titulo === `Comprar escova para a ${comprada.n}` && t[1].abre.tipo === "comprar", "peça que falta vira compra", t[1]);
  ok(!JSON.stringify(t).includes(velha.n), "vencida há mais de 5 dias não passa na frente");
  const d = tarefas(quadro(l), compras(l), [passo("separar", "depois", agora - 5)], nada);
  ok(d.at(-1)!.chave === "separar", "deixada para depois vai para o fim");
  ok(tarefas(quadro(l), compras(l), [passo("separar", "depois", agora - 1440)], nada)[0].chave === "separar", "no outro dia volta para o lugar");
}
{
  const o = os("2027-01-14", { pecas: [peca("ROTOR", "cotando", 7)] }), l = [o], i = [item(o, "ROTOR")];
  const pede = tarefas(quadro(l), compras(l, [lote(7, "cotando", i, { ROTOR: [cot("Gama")] })]), [], nada);
  ok(pede.some((x) => x.chave === "pedir:7" && x.abre.tipo === "ir" && x.abre.href === "/pcp/compra?lote=7"), "lote sem pedido: pedir preço", pede);
  const c = compras(l, [lote(7, "cotando", i, { ROTOR: [cot("Gama", { enviado: true, enviadoEm: iso("2027-01-13T09:00") })] })]);
  ok(!tarefas(quadro(l), c, [], nada).some((x) => /pedir|aprovar/.test(x.chave)), "esperando resposta não é tarefa");
  const p = perguntas(quadro(l), c, [], r1030);
  ok(p.length === 1 && p[0].chave === "cot:7:Gama" && /hoje 9h/.test(p[0].texto), "é pergunta da posição", p);
  ok(!perguntas(quadro(l), c, [passo("cot:7:Gama", "esperando", agora)], r1030).length, "respondida sai da rodada");
  ok(perguntas(quadro(l), c, [passo("cot:7:Gama", "esperando", agora)], T("2027-01-13T13:30")).length === 1, "na rodada seguinte pergunta de novo");
  ok(!perguntas(quadro(l), compras(l, [lote(7, "cotando", i, { ROTOR: [cot("Gama", { enviado: true, enviadoEm: iso("2027-01-13T10:35") })] })]), [], r1030).length, "pedido feito depois das 10h30 espera a próxima");
  const pronto = tarefas(quadro(l), compras(l, [lote(7, "cotando", i, { ROTOR: [cot("Gama", { enviado: true, respondido: true, preco: 10, prazo: "2 horas" })] })]), [], nada);
  ok(pronto.some((x) => x.chave === "aprovar:7"), "preços prontos: mandar para o Marcus", pronto);
  ok(!/R\$|10,00/.test(JSON.stringify([pede, p, pronto])), "nenhum valor aparece");
}
{
  const o = os("2027-01-15", { pecas: [peca("ROTOR", "comprada", 8)] }), l = [o], i = [item(o, "ROTOR", { situacao: "comprada", fornecedor: "Gama", prazo: "24 horas", decididoEm: iso("2027-01-12T09:00") })], c = compras(l, [lote(8, "comprado", i)]);
  ok(aCaminho(c, new Map())[0].previsto === T("2027-01-13T09:00"), "previsão = liberação mais o prazo do fornecedor");
  ok(aCaminho(compras(l, [lote(8, "comprado", [{ ...i[0], decididoEm: iso("2027-01-16T11:00") }])]), new Map())[0].previsto === T("2027-01-18T09:00"), "domingo a loja não recebe: segunda cedo");
  ok(tarefas(quadro(l), c, [], nada).some((x) => x.chave === "receber:8:Gama"), "passou da hora: conferir se chegou");
  const nova = [passo("via:8:Gama", "amanha", agora, T("2027-01-14T09:00"))];
  ok(!tarefas(quadro(l), c, nova, nada).some((x) => x.chave === "receber:8:Gama") && aCaminho(c, ultimas(nova))[0].previsto === T("2027-01-14T09:00"), "nova previsão vale na conta");
  ok(!perguntas(quadro(l), c, nova, T("2027-01-13T13:30")).length && perguntas(quadro(l, T("2027-01-14T10:40")), c, nova, T("2027-01-14T10:30")).length === 1, "só volta a perguntar no dia prometido");
  const e = efeitoDaChegada(quadro(l), i, T("2027-01-15T09:00"));
  ok(e.espera.length === 1 && !efeitoDaChegada(quadro(l), i, T("2027-01-14T09:00")).atrasa.length, "peça atrasada: sabe se o cliente vai esperar");
  ok(!perguntas(quadro(l), compras(l, [lote(8, "comprado", [{ ...i[0], hunterOs: 9 }])]), [], r1030).length, "peça do Hunter não tem fornecedor para cobrar");
}
{
  const a = os("2027-01-14", { minuto: 420, n: "96001", limpa: false }), b = os("2027-01-13", { n: "96002" }), l = [os("2027-01-18", { n: "96003", pecas: [peca("A", "ok"), peca("B", "")], sacola: 4 }), a, b];
  const q = quadro(l, T("2027-01-13T07:30")), t = tarefas(q, compras(l), [], nada), p = perguntas(q, compras(l), [], T("2027-01-13T07:00")), dia = listaDoDia(t, p, q), x = textoManha("Henrique", dia);
  ok(dia.every((y, i) => !i || y.grupo >= dia[i - 1].grupo) && /^Bom dia, Henrique/.test(x) && !/Terminar a separação/.test(x) && dia.some((y) => y.titulo.startsWith("Separar") && y.porque.includes("96003")), "lista da manhã em ordem crítica", x);
  ok(textoManha("H", Array.from({ length: 80 }, (_, i) => ({ titulo: `Tarefa comprida número ${i}`, porque: "", grupo: 2 as const }))).length <= 960, "cabe na mensagem da Chavinha");
  ok(/Nenhuma tarefa/.test(textoManha("H", [])), "dia sem tarefa");
}
{
  const prev = (sit: Peca["sit"], itens: Partial<ItemCompra>[]) => { const o = os("2027-01-20", { pecas: [peca("ROTOR", sit, 8)] }), l = [o], q = quadro(l); porPrevisao(q, compras(l, [lote(8, "comprado", itens.map((m) => item(o, "ROTOR", { decididoEm: iso("2027-01-13T09:00"), ...m })))]), []); return q.x.os[0].pecas[0].previsto; };
  const a = { situacao: "comprada", fornecedor: "Gama", prazo: "24 horas" } as const, b = { situacao: "comprada", fornecedor: "Delta", prazo: "48 horas" } as const;
  ok(prev("comprada", [a]) === T("2027-01-14T09:00") && prev("comprada", [b, a]) === T("2027-01-15T09:00") && prev("comprada", [a, b]) === T("2027-01-15T09:00"), "comprada em partes: vale a parte que chega por último");
  ok(prev("comprada", [a, { ...b, prazo: null }]) === null, "uma parte sem prazo: sem previsão");
  ok(prev("cotando", [a, { situacao: "cotando" }]) === undefined, "falta comprar o resto: a peça não tem previsão ainda");
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
