// Venda nova, data mudada e "O que mudou". Uso: npm run teste:chegadas
import { escreverNovidades, eventoDaSituacao, pecasQueMudaram, receberChegadas, vaiEsperar, type Evento } from "../src/lib/chegadas.ts";
import { minutoManaus, dentroDoCorte, montarQuadro, REGRAS_INICIAIS, type Entrada, type Os, type Pessoa } from "../src/lib/oficina.ts";

let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const J: Pessoa = { id: "janderson", nome: "Janderson", papel: "tecnico", coordenador: true }, G: Pessoa = { id: "gabriel", nome: "Gabriel", papel: "auxiliar", coordenador: false };
const T = (s: string) => minutoManaus(`${s}:00-04:00`), agora = T("2027-01-13T10:20"), ms = Date.parse("2027-01-13T10:20:00-04:00");
let id = 0;
const os = (saida: string | null, m: Partial<Os> = {}): Os => ({
  id: ++id, n: String(95000 + id), maq: "Esmerilhadeira", cli: "Cliente", marca: "", modelo: "", tensao: "", bling: "Aprovada", st: "oficina", entrada: "2027-01-10", saida, minuto: null, proposta: null, limpa: true, prioridade: false, sacola: null, pecas: [],
  esperaLavar: false, semPecaOk: false, porte: "media", demolidor: false, obs: 0, parou: null, prazoDecidido: false, novaEm: null, taxaOk: true, mudarNoBling: null, ...m,
});
const ent = (l: Os[], m: Partial<Entrada> = {}): Entrada => ({ os: l, emCurso: [], equipe: [J, G], cal: { feriados: new Set(), ausencias: new Map() }, regras: { ...REGRAS_INICIAIS, montar_media_min: 120 }, agora, manual: { ordem: null, minimos: {} }, ...m });
const venda = (em = "2027-01-13T14:00:00Z"): Os["mudou"] => ({ tipo: "venda", em, de: null });

ok(!vaiEsperar({ saida: "2027-01-14", minuto: 600 }, T("2027-01-14T08:00")) && vaiEsperar({ saida: "2027-01-14", minuto: 600 }, T("2027-01-14T08:01")), "pronta 2h antes do cliente = não espera");
ok(vaiEsperar({ saida: "2027-01-14", minuto: null }, T("2027-01-14T07:50")) && !vaiEsperar({ saida: null, minuto: null }, agora), "sem hora = abertura da loja; sem data = ninguém espera");
{
  const a = os("2027-01-15"), v = os("2027-01-20", { mudou: venda() }), r = receberChegadas(ent([a, v]), ms);
  ok(!r.chegadas.size && r.os.every((o) => o.dataFila === undefined), "venda que cabe entra sozinha");
}
{
  // Um técnico, 5h40 até as 17h: duas montagens de 2h já ocupam o dia. A venda para amanhã 7h40 empurraria uma.
  const a = os("2027-01-14"), b = os("2027-01-14"), v = os("2027-01-14", { minuto: 480, mudou: venda() }), x = ent([a, b, v], { agora: T("2027-01-13T12:30") }), r = receberChegadas(x, ms);
  ok(r.chegadas.has(v.id) && r.os.find((o) => o.id === v.id)!.dataFila === null, "venda que não cabe fica fora da conta", [...r.chegadas]);
  const q = montarQuadro({ ...x, os: r.os }), sem = montarQuadro({ ...x, os: [a, b] });
  ok(q.pl.os.get(a.id)!.m!.s === sem.pl.os.get(a.id)!.m!.s && q.pl.os.get(b.id)!.m!.s === sem.pl.os.get(b.id)!.m!.s, "as outras OS não mudam de horário");
  ok(dentroDoCorte(r.os.find((o) => o.id === v.id)!, x), "a peça que falta entra na compra sem esperar a decisão");
  ok(r.chegadas.get(v.id)!.dia >= Math.floor(T("2027-01-15T00:00") / 1440), "a data proposta é depois da pedida");
  ok(!receberChegadas(ent([a, b, { ...v, prazoDecidido: true }], { agora: x.agora }), ms).chegadas.size, "decidida não volta a perguntar");
  ok(!receberChegadas(ent([a, b, { ...v, mudou: venda("2027-01-05T14:00:00Z") }], { agora: x.agora }), ms).chegadas.size, "aprovada há mais de 3 dias não é chegada");
  ok(!receberChegadas(ent([a, b, v], { agora: x.agora, emCurso: [{ id: v.id, t: "m", pessoa: "janderson", inicio: x.agora - 10 }] }), ms).chegadas.size, "já em montagem não pergunta");
  const nov = escreverNovidades([{ id: v.id, tipo: "venda", em: "2027-01-13T14:00:00Z", antes: "Orçada", depois: "Aprovada" }], q, r.chegadas, new Map([[v.id, { n: v.n, maq: "Rompedor", cli: "Construtora", quem: "Neto" }]]));
  ok(nov.length === 1 && nov[0].tom === "r" && /Neto aprovou uma venda/.test(nov[0].texto) && /Não mexi nas outras. O Marcus decide/.test(nov[0].efeito), "a novidade conta que espera decisão", nov);
}
{
  const hoje = os("2027-01-13", { mudou: venda() });
  ok(!receberChegadas(ent([hoje]), ms).chegadas.size, "para hoje sem hora: vale até a loja fechar");
}
ok(eventoDaSituacao("Aguardando aprovação", "Aprovada") === "venda" && eventoDaSituacao("Aprovada", "Aguardando componentes") === null && eventoDaSituacao("Aguardando componentes", "Aprovada") === null, "venda nova só quando entra na programação");
ok(eventoDaSituacao("Aprovada", "Não aprovada") === "saiu" && eventoDaSituacao("Consertar equipamento", "Serviço concluído") === null && eventoDaSituacao("Aprovada", "Impedida") === "saiu", "saiu: só quando não foi concluída");
ok(pecasQueMudaram("A1 x1 R$50; B2 x2 R$8", "A1 x1 R$60; C3 x1 R$9") === "entrou C3 (1); saiu B2" && pecasQueMudaram("A1 x1 R$50", "A1 x1 R$90") === "" && pecasQueMudaram("A1 x1 R$50", "A1 x3 R$50") === "mudou A1 de 1 para 3", "peças: diz o que mudou, sem valor");
{
  const o = os("2027-01-20", { mudou: { tipo: "data", em: "2027-01-13T14:00:00Z", de: "2027-01-15" } }), q = montarQuadro(ent([o])), info = new Map([[o.id, { n: o.n, maq: "Serra", cli: "X", quem: "" }]]);
  const ev = (em: string, antes: string, depois: string): Evento => ({ id: o.id, tipo: "data", em, antes, depois });
  const n = escreverNovidades([ev("2027-01-13T14:00:00Z", "2027-01-18", "2027-01-20"), ev("2027-01-13T13:00:00Z", "2027-01-15", "2027-01-18")], q, new Map(), info);
  ok(n.length === 1 && /de sex 15\/01 para qua 20\/01/.test(n[0].texto) && n[0].tom === "o", "duas mudanças de data viram uma", n);
  ok(!escreverNovidades([ev("2027-01-13T14:00:00Z", "2027-01-18", "2027-01-20"), ev("2027-01-13T13:00:00Z", "2027-01-20", "2027-01-18")], q, new Map(), info).length, "voltou à data de antes: não é novidade");
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
