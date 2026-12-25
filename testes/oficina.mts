// Regras da Oficina e do PCP. Uso: npm run teste:oficina
import {
  capacidade, completa, conferirPrazo, critica, dentroDoCorte, diaDe, diaDoIso, filaDaSituacao, hora, janelas, lerRegras, limite, maquinaGrande, minutoManaus,
  montarQuadro, mover, nivel, primeiraSaida, programar, quando, REGRAS_INICIAIS, sacolaLivre, situacao, sugerir, textoSaida,
  type Calendario, type Entrada, type Os, type Peca, type Pessoa,
} from "../src/lib/oficina.ts";

let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };

const cal: Calendario = { feriados: new Set(["2027-01-01"]), ausencias: new Map() };
const J: Pessoa = { id: "janderson", nome: "Janderson", papel: "tecnico", coordenador: true };
const A: Pessoa = { id: "adayan", nome: "Adayan", papel: "tecnico", coordenador: false };
const G: Pessoa = { id: "gabriel", nome: "Gabriel", papel: "auxiliar", coordenador: false };
const T = (s: string) => minutoManaus(`${s}:00-04:00`);
const peca = (sit: Peca["sit"] = "", chave = "X1"): Peca => ({ chave, codigo: chave, nome: "Rolamento", qtd: 1, sit, origem: sit === "ok" ? "Estoque" : null, usado: null, lote: null, chega: null });
let id = 0;
const os = (st: Os["st"], saida: string | null, m: Partial<Os> = {}): Os => ({
  id: ++id, n: String(95000 + id), maq: "Esmerilhadeira 9557HN", cli: "Cliente", marca: "Makita", modelo: "9557HN", tensao: "127V", bling: "", st, entrada: "2027-01-10",
  saida, minuto: 600, proposta: null, limpa: st !== "separar", prioridade: false, sacola: null, pecas: [peca(st === "oficina" ? "ok" : "")], esperaLavar: false, semPecaOk: false, grande: false,
  obs: 0, parou: null, prazoDecidido: false, novaEm: null, mudarNoBling: null, ...m,
});
// Quarta, 13/01/2027, 10h20 (como no protótipo).
const agora = T("2027-01-13T10:20");
const ent = (l: Os[], m: Partial<Entrada> = {}): Entrada => ({ os: l, emCurso: [], equipe: [J, A, G], cal, regras: REGRAS_INICIAIS, agora, manual: { ordem: null, minimos: {} }, ...m });

// Situações do Bling
ok(filaDaSituacao("Aprovada") === "aprovada" && filaDaSituacao("Aguardando peça") === "aprovada", "Aprovada e Aguardando peça = a separar");
ok(filaDaSituacao("Não aprovada") === null && filaDaSituacao("Aguardando aprovação") === null, "Não aprovada e Aguardando aprovação ficam fora");
ok(filaDaSituacao("Consertar equipamento") === "oficina" && filaDaSituacao("montar equipamento") === "remontar", "Consertar = oficina; Montar = remontar");
ok(filaDaSituacao("remontado sem conserto") === null && filaDaSituacao("Em aberto") === "orcar", "remontado fora; Em aberto = orçar");

// Relógio e prazo
ok(quando(agora, agora) === "hoje 10h20" && hora(T("2027-01-13T08:00")) === "8h", "hora escrita");
ok(limite({ saida: "2027-01-14" }, cal) === T("2027-01-13T17:00"), "sai quinta = pronta quarta 17h");
ok(limite({ saida: "2027-01-16" }, cal) === T("2027-01-15T17:00") && limite({ saida: "2027-01-18" }, cal) === T("2027-01-15T17:00"), "sábado e segunda = sexta 17h");
ok(limite({ saida: "2027-01-02" }, cal) === T("2026-12-31T17:00"), "feriado não conta como dia de trabalho");
ok(limite({ saida: null }, cal) === null, "sem data = sem limite");
ok(diaDe(T("2027-01-15T00:00")) === diaDoIso("2027-01-15"), "dia certo");
ok(primeiraSaida(T("2027-01-15T16:00"), cal) === diaDoIso("2027-01-16"), "pronta sexta 16h = sai sábado");
ok(primeiraSaida(T("2027-01-18T10:00"), cal) === diaDoIso("2027-01-19"), "pronta segunda = sai terça");
ok(textoSaida({ saida: "2027-01-14", minuto: 600 }, agora) === "sai qui 10h" && textoSaida({ saida: null, minuto: null }, agora) === "sem data de saída", "texto da saída");

ok(dentroDoCorte({ saida: "2027-01-19" }, { cal, agora }) && !dentroDoCorte({ saida: "2027-01-20" }, { cal, agora }) && !dentroDoCorte({ saida: null }, { cal, agora }), "corte da compra: 3 dias de trabalho");

// Quem trabalha quando
ok(janelas(J, diaDoIso("2027-01-16"), cal).length === 0 && janelas(G, diaDoIso("2027-01-16"), cal).length === 1, "sábado: só o Gabriel, à tarde");
ok(janelas(G, diaDoIso("2027-01-18"), cal).length === 0 && capacidade(J, diaDoIso("2027-01-18"), cal) === 500, "segunda: folga do Gabriel; técnico 8h20");

// Programação
{
  const o1 = os("oficina", "2027-01-14"), o2 = os("oficina", "2027-01-15");
  const p = programar(ent([o2, o1]));
  ok(p.os.get(o1.id)?.m?.s === agora, "a de saída mais próxima começa agora");
  ok(p.os.get(o1.id)?.m?.q !== p.os.get(o2.id)?.m?.q, "duas montagens: uma para cada técnico");
  const fim = programar(ent([o1], { agora: T("2027-01-13T11:20") })).os.get(o1.id)!.m!;
  ok(fim.e === T("2027-01-13T13:50"), "montagem que passa do almoço termina 13h50", hora(fim.e));
  const tarde = programar(ent([o1], { agora: T("2027-01-13T16:00") })).os.get(o1.id)!.m!;
  ok(tarde.s === T("2027-01-14T07:40"), "não cabe até 17h: vai para o dia seguinte, 7h40", quando(tarde.s, agora));
}
{
  const orc = [1, 2, 3].map(() => os("orcar", null)), m = os("oficina", "2027-01-20");
  const p = programar(ent([...orc, m]));
  const donos = new Set(orc.map((o) => p.os.get(o.id)!.o!.q));
  ok(donos.size === 1, "orçamentos num bloco só, com um técnico");
  ok(!donos.has(p.os.get(m.id)!.m!.q), "o outro segue na montagem");
  const p2 = programar(ent([...orc, m], { emCurso: [{ id: orc[0].id, t: "o", pessoa: "adayan", inicio: agora - 10 }] }));
  ok(p2.os.get(orc[1].id)!.o!.q === "adayan", "quem começou a orçar continua orçando");
  ok(p2.por.adayan[0].fazendo && p2.por.adayan[0].e === agora + 30, "em curso termina 30 min depois");
}
{
  const l1 = os("separar", "2027-01-15"), l2 = os("separar", "2027-01-18", { esperaLavar: true }), r = os("remontar", "2027-01-19");
  const p = programar(ent([l1, l2, r]));
  ok(p.por.gabriel.map((j) => j.id).join() === [l2.id, l1.id, r.id].join(), "Gabriel: a que só falta lavar primeiro, remontagem depois");
  ok(!p.os.get(l1.id)?.m, "sem lavar e sem peça não entra na montagem");
  const pj = programar(ent([l1], { prever: true })).os.get(l1.id)!;
  ok(pj.m!.s >= pj.l!.e, "previsão: monta só depois de lavar");
  const r2 = os("remontar", "2027-01-14"), muitas = Array.from({ length: 12 }, () => os("separar", "2027-01-20"));
  ok(programar(ent([...muitas, r2])).por.gabriel[0].id === r2.id, "remontagem que ia atrasar passa na frente da lavagem");
}

// Situação, crítica e cor
{
  const a = os("separar", "2027-01-14"), q = montarQuadro(ent([a]));
  ok(situacao(a, q).texto === "Aprovada, a separar" && critica(a, q) === "falta peça e precisa ficar pronta hoje", "a separar para hoje = crítica");
  const b = os("separar", "2027-01-13"); ok(critica(b, montarQuadro(ent([b]))) === "já devia estar pronta", "limite já passou");
  const c = os("separar", "2027-01-29"); ok(nivel(c, montarQuadro(ent([c]))) === "", "longe = branco");
  const d = os("separar", "2027-01-15"); ok(nivel(d, montarQuadro(ent([d]))) === "n1", "até 2 dias = amarelo");
  const e = os("separar", "2027-01-20", { pecas: [], limpa: true }); ok(completa(e) && situacao(e, montarQuadro(ent([e]))).texto === "Pronta para a oficina", "sem peça e limpa = pronta");
  const f = os("separar", null); ok(critica(f, montarQuadro(ent([f]))) === "" && nivel(f, montarQuadro(ent([f]))) === "", "sem data não fica crítica");
}

// Sugestões
{
  const pronta = os("separar", "2027-01-14", { limpa: true, pecas: [peca("ok")] });
  const separar = os("separar", "2027-01-14"), comprar = os("separar", "2027-01-15", { limpa: true, pecas: [peca("falta")] });
  const marcus = os("separar", "2027-01-15", { limpa: true, pecas: [{ ...peca("marcus"), lote: 3 }] }), longe = os("separar", "2027-01-28");
  const s = sugerir(montarQuadro(ent([longe, comprar, separar, pronta, marcus])));
  ok(s[0].acao === "separar" && s[1].acao === "mandar", "a mais apertada primeiro", s.map((x) => x.acao));
  ok(s.some((x) => x.id === comprar.id && x.acao === "comprar") && s.some((x) => x.acao === "lembrar" && x.lote === 3), "comprar e lembrar o Marcus");
  ok(!s.some((x) => x.id === longe.id), "a que tem folga não aparece");
  const tarde = os("oficina", "2027-01-13");
  ok(sugerir(montarQuadro(ent([tarde])))[0]?.acao === "avisar" && !sugerir(montarQuadro(ent([tarde])), new Set([tarde.id])).length, "avisar uma vez só");
}

// Remontagem já vencida (dados reais têm dezenas) não segura a lavagem das aprovadas
{
  const velhas = Array.from({ length: 12 }, () => os("remontar", "2026-10-05")), nova = os("separar", "2027-01-14");
  const p = programar(ent([...velhas, nova])).por.gabriel;
  ok(p[0].k === `l${nova.id}`, "lavagem antes da remontagem vencida", p[0]);
  const s = sugerir(montarQuadro(ent([os("separar", "2026-10-05")])));
  ok(s.some((y) => y.acao === "separar") && s.every((y) => !/ainda hoje/.test(y.texto)), "atrasada não promete montar hoje", s);
}

// Arrastar
{
  const a = os("oficina", "2027-01-14"), b = os("oficina", "2027-01-20"), c = os("oficina", "2027-01-20"), sep = os("separar", "2027-01-20");
  const x = ent([a, b, c, sep]), hoje = diaDe(agora);
  const r1 = mover(x, `m${b.id}`, "l", { pessoa: "gabriel", dia: hoje, antesDe: null });
  ok(r1.tipo === "recusa" && /coluna certa/.test(r1.texto), "montagem na coluna da lavagem = não");
  ok(mover(x, `m${sep.id}`, "m", { pessoa: "adayan", dia: hoje, antesDe: null }).tipo === "recusa", "sem lavar não entra na montagem");
  const r2 = mover(x, `m${b.id}`, "m", { pessoa: "janderson", dia: hoje + 1, antesDe: null });
  ok(r2.tipo === "pode", "mudar para amanhã, com folga = pode", r2);
  if (r2.tipo === "pode") {
    const p = programar({ ...x, manual: { ordem: r2.ordem, minimos: r2.minimos } }).os.get(b.id)!.m!;
    ok(p.q === "janderson" && diaDe(p.s) === hoje + 1, "ficou no dia e no técnico pedidos");
  }
  const r3 = mover(x, `m${a.id}`, "m", { pessoa: "adayan", dia: hoje + 1, antesDe: null });
  ok(r3.tipo === "atrasa" && r3.os[0].id === a.id && r3.melhor !== null, "adiar a que sai amanhã = avisa que atrasa e sugere outro horário", r3.tipo);
  ok(mover(x, `m${b.id}`, "m", { pessoa: "adayan", dia: diaDoIso("2027-01-16"), antesDe: null }).tipo === "recusa", "técnico não trabalha sábado");
  const y = ent([a, b], { cal: { ...cal, ausencias: new Map([["janderson|2027-01-13", "não veio"]]) } });
  ok(programar(y).por.janderson.every((j) => diaDe(j.s) > hoje), "quem não veio não recebe trabalho hoje");
}

// Prazo impossível
{
  const nova = os("separar", "2027-01-14", { grande: true });
  const q = montarQuadro(ent([nova], { agora: T("2027-01-13T15:50") }));
  const c = conferirPrazo(nova, q)!;
  ok(!c.possivel && c.dia === diaDoIso("2027-01-15"), "aprovada 15h50 para sair amanhã: a primeira data é sexta", c);
  ok(conferirPrazo(nova, montarQuadro(ent([nova])))!.possivel, "aprovada 10h20 dá tempo");
}

ok(sacolaLivre([1, 2, 4]) === 3 && sacolaLivre([]) === 1, "menor sacola livre");
ok(maquinaGrande("Martelo rompedor 11 kg") && maquinaGrande("Bosch GSH 11E") && !maquinaGrande("Martelete GBH 2-24"), "martelo grande leva 50 min");
ok(lerRegras({ montagem_min: 60, lavagem_min: "x", bling_situacao: "true" }).montagem_min === 60 && lerRegras({ lavagem_min: "x" }).lavagem_min === 30 && !lerRegras({ bling_situacao: "true" }).bling_situacao, "parâmetros com defesa");
{
  const muitos = [...Array.from({ length: 60 }, () => os("orcar", null)), ...Array.from({ length: 40 }, (_, i) => os("oficina", `2027-01-${14 + (i % 14)}`)), ...Array.from({ length: 40 }, (_, i) => os("separar", `2027-01-${14 + (i % 14)}`))];
  const t = Date.now(); montarQuadro(ent(muitos)); const ms = Date.now() - t;
  ok(ms < 1500, `140 OS programadas em ${ms} ms`);
}

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
