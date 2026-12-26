// Visão do setor: horas por processo, calendário, críticas e indicadores. Uso: npm run teste:oficina
import { diaDoIso, dataValendo, minutoManaus, montarQuadro, REGRAS_INICIAIS, type Calendario, type Entrada, type Os, type Peca, type Pessoa } from "../src/lib/oficina.ts";
import { criticasDoSetor, dataOriginal, diaDeRemontar, diaPorExtenso, diasDoSetor, horasDoProcesso, indicadores, lerPeriodo, limiteOrcamento, opcoesDeBusca, segundaDe, uteisDesde, type Feito, type Prometido } from "../src/lib/oficina-setor.ts";
import { linhaTaxaPaga, lerPagamento, taxaNoBling } from "../src/lib/painel.ts";

let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const cal: Calendario = { feriados: new Set(["2027-01-01"]), ausencias: new Map() }, D = diaDoIso, T = (s: string) => minutoManaus(`${s}:00-04:00`);
const equipe: Pessoa[] = [{ id: "janderson", nome: "Janderson", papel: "tecnico", coordenador: true }, { id: "adayan", nome: "Adayan", papel: "tecnico", coordenador: false }, { id: "gabriel", nome: "Gabriel", papel: "auxiliar", coordenador: false }];
const peca = (sit: Peca["sit"], nome = "Rolamento"): Peca => ({ chave: "X1", codigo: "X1", nome, qtd: 1, tem: sit === "ok" ? 1 : 0, sit, origem: null, usado: null, lote: null, chega: null });
let id = 0;
const os = (st: Os["st"], saida: string | null, m: Partial<Os> = {}): Os => ({ id: ++id, n: String(96000 + id), maq: "Esmerilhadeira", cli: "Cliente", marca: "Makita", modelo: "", tensao: "", bling: "", st, entrada: "2027-01-13", saida, minuto: 600, proposta: null, limpa: st !== "separar", prioridade: false, sacola: null,
  pecas: [peca(st === "oficina" ? "ok" : "")], esperaLavar: false, semPecaOk: false, porte: "media", demolidor: false, obs: 0, parou: null, prazoDecidido: false, novaEm: null, taxaOk: true, mudarNoBling: null, ...m });
const agora = T("2027-01-13T10:20"), hoje = D("2027-01-13"); // quarta
const quadro = (l: Os[], m: Partial<Entrada> = {}) => montarQuadro({ os: l, emCurso: [], equipe, cal, regras: REGRAS_INICIAIS, agora, manual: { ordem: null, minimos: {} }, ...m });

// Horas do gestor: 4h, 12h40, 5h e 3h20
const h = (d: string, c = cal) => (["o", "m", "l", "r"] as const).map((t) => horasDoProcesso(t, D(d), equipe, c)).join();
ok(h("2027-01-13") === "240,760,300,200", "dia de semana: orçamento 4h, montagem 12h40, lavagem 5h, remontagem 3h20", h("2027-01-13"));
ok(h("2027-01-16") === "0,190,150,90", "sábado do Gabriel: montagem 3h10, lavagem 2h30, remontagem 1h30", h("2027-01-16"));
ok(h("2027-01-18") === "240,760,0,0" && h("2027-01-17") === "0,0,0,0" && h("2027-01-01") === "0,0,0,0", "segunda sem Gabriel; domingo e feriado sem ninguém");
ok(h("2027-01-13", { ...cal, ausencias: new Map([["adayan|2027-01-13", "x"]]) }) === "240,260,300,200", "faltou um técnico: a montagem encolhe");
ok(diaPorExtenso(D("2027-03-09")) === "Terça, 9 de março" && segundaDe(D("2027-01-17")) === D("2027-01-11"), "dia por extenso e segunda da semana");

// Calendário
{
  const a = os("oficina", "2027-01-20"), b = os("orcar", null), feito: Feito = { t: "m", id: 900, n: "95900", maq: "Furadeira", fim: T("2027-01-13T09:00"), quem: "adayan", min: 60 };
  const dias = diasDoSetor(quadro([a, b]), quadro([a, b]).pl, [feito], D("2027-01-11"), D("2027-01-23"));
  ok(dias.length === 12 && dias[5].iso === "2027-01-16" && dias[6].iso === "2027-01-18", "duas semanas, sem domingo");
  const w = dias[2].proc; ok(w.m.qtd === 2 && w.m.min === 100 && w.m.pct === 13 && w.o.qtd === 1, "o feito e o programado contam no dia", w);
  const ja: Feito = { ...feito, t: "o", id: b.id, min: 45 };
  ok(diasDoSetor(quadro([b]), quadro([b]).pl, [ja], hoje, hoje)[0].proc.o.qtd === 1, "orçamento terminado aqui e ainda Em aberto no Bling não conta duas vezes");
  const muitos = Array.from({ length: 6 }, () => os("orcar", null)), dd = diasDoSetor(quadro(muitos), quadro(muitos).pl, [], hoje, hoje)[0];
  ok(dd.proc.o.pct > 100 && /Orçamento passa/.test(dd.avisos[0]), "passou das horas do processo: vermelho e aviso", dd.proc.o);
  const tarde = os("oficina", "2027-01-14", { porte: "maior" }), qt = quadro([tarde], { agora: T("2027-01-13T16:30") });
  ok(diasDoSetor(qt, qt.pl, [], hoje, hoje)[0].avisos.some((x) => x.includes(`OS ${tarde.n}`)), "diz qual não cabe no dia");
}

// Críticas
{
  ok(uteisDesde("2027-01-12", agora, cal) === 1 && uteisDesde("2027-01-08", agora, cal) === 3 && uteisDesde("2027-01-13", agora, cal) === 0, "dias úteis desde a entrada");
  const o0 = os("orcar", null), o1 = os("orcar", null, { entrada: "2027-01-12" }), o2 = os("orcar", null, { entrada: "2027-01-11" });
  const c = criticasDoSetor(quadro([o0, o1, o2]));
  ok(c.length === 2 && c[0].id === o2.id && c[0].nivel === "critica" && c[1].nivel === "atencao", "orçamento: 1 dia útil atenção, 2 crítico", c);
  const espera = os("separar", "2027-01-08", { pecas: [peca("falta")] }), suja = os("separar", "2027-01-08", { pecas: [peca("ok")] }), semPeca = os("oficina", "2027-01-08", { pecas: [peca("comprada")] }), atrasada = os("oficina", "2027-01-08");
  const pausa = (motivo: string) => os("parada", "2027-01-20", { parou: { trabalho: 1, quem: "Adayan", motivo, texto: "não encaixa", peca: null } }), pp = pausa("Falta peça"), po = pausa("Outro");
  const ids = criticasDoSetor(quadro([espera, suja, semPeca, atrasada, pp, po])).map((x) => x.id);
  ok(!ids.includes(espera.id) && !ids.includes(semPeca.id) && !ids.includes(pp.id), "falta de peça é do PCP e não aparece");
  ok(ids.includes(suja.id) && ids.includes(atrasada.id) && ids.includes(po.id), "suja com a peça pronta, atrasada e pausada por outro motivo aparecem", ids);
  ok(!criticasDoSetor(quadro([os("remontar", "2026-12-01"), os("remontar", null), os("oficina", "2027-01-25")])).length, "remontar sem data e o que tem folga não aparecem");
  const l = Array.from({ length: 5 }, () => os("oficina", "2027-01-18", { porte: "maior" })), x = criticasDoSetor(quadro(l, { agora: T("2027-01-15T15:00") }));
  ok(x.some((y) => y.nivel === "atencao" && /Exceção/.test(y.motivo)), "ficou para o sábado = exceção, em atenção", x);
}

// Indicadores
{
  const em = (s: string) => T(s);
  ok(dataOriginal("2027-01-20", [], null) === "2027-01-20" && dataOriginal("2027-01-20", [{ antes: "2027-01-12", depois: "2027-01-20", em: em("2027-01-12T09:00") }], em("2027-01-05T09:00")) === "2027-01-12", "remarcou: vale a data do começo");
  ok(dataOriginal("2027-01-20", [{ antes: null, depois: "2027-01-08", em: em("2027-01-05T09:10") }, { antes: "2027-01-08", depois: "2027-01-12", em: em("2027-01-05T15:00") }, { antes: "2027-01-12", depois: "2027-01-20", em: em("2027-01-11T15:00") }], em("2027-01-05T09:00")) === "2027-01-12", "acerto no primeiro dia não é remarcação");
  ok(dataOriginal("2027-01-20", [{ antes: null, depois: "2027-01-20", em: em("2027-01-09T09:00") }], em("2027-01-05T09:00")) === "2027-01-20", "sem data no começo: vale a primeira posta");
  ok(limiteOrcamento("2027-01-08", cal) === em("2027-01-12T17:00"), "orçamento: 2 dias úteis");
  const p = (t: Prometido["t"], lim: string, fim: string | null, m: Partial<Prometido> = {}): Prometido => ({ t, id: ++id, lim: em(lim), fim: fim && em(fim), saida: null, porPeca: false, ...m });
  const q = quadro([]), f = (t: Feito["t"], fim: string): Feito => ({ t, id: ++id, n: "1", maq: "x", fim: em(fim), quem: null, min: 40 });
  const pr = [p("m", "2027-01-12T17:00", "2027-01-12T15:00"), p("m", "2027-01-12T17:00", "2027-01-13T09:00"), p("m", "2027-01-12T17:00", null, { porPeca: true }), p("m", "2027-01-13T17:00", null), p("m", "2027-01-08T17:00", "2027-01-09T10:00", { saida: "2027-01-11" })];
  const de = D("2027-01-11"), dias = diasDoSetor(q, q.pl, [f("m", "2027-01-12T15:00")], de, D("2027-01-16")), desde = { l: null, o: de, m: de, r: de };
  const sem = indicadores(q, [f("m", "2027-01-12T15:00"), f("m", "2027-01-08T15:00")], pr, dias, de, D("2027-01-16"), desde).find((i) => i.t === "m")!;
  ok(sem.n === 1 && sem.devidas === 2 && sem.noPrazo === 1 && sem.porPeca === 1, "semana: 1 de 2 no prazo; atraso por peça à parte; o que ainda não venceu não conta", sem);
  const dia = indicadores(q, [], pr, dias, hoje, hoje, desde).find((i) => i.t === "m")!; ok(dia.devidas === 1 && dia.noPrazo === 0, "hoje: conta o que vence hoje", dia);
  const antes = indicadores(q, [], pr, dias, D("2027-01-08"), D("2027-01-08"), desde).find((i) => i.t === "m")!; ok(antes.noPrazo === 1, "pronta no sábado para sair segunda está no prazo", antes);
  ok(indicadores(q, [], [], dias, de, hoje, desde)[0].ocup.cap === 0, "sem registro ainda: não inventa ocupação");
}
{
  const x = lerPeriodo({}, hoje), s = lerPeriodo({ p: "semana" }, hoje), m = lerPeriodo({ p: "mes" }, hoje), e = lerPeriodo({ de: "2027-01-04", ate: "2027-02-01" }, hoje);
  ok(x.tipo === "dia" && s.de === D("2027-01-11") && s.ate === D("2027-01-16") && m.de === D("2027-01-01") && m.ate === hoje && e.ate === hoje && e.tipo === "escolhido", "períodos; futuro vira hoje");
  ok([{ de: "2027-01-10", ate: "2027-01-02" }, { de: "x", ate: "2027-01-02" }, { p: "zzz" }].every((y) => lerPeriodo(y, hoje).tipo === "dia"), "período errado = hoje");
}

// Data da remontagem
{
  ok(dataValendo("2027-01-06", agora) && !dataValendo("2027-01-05", agora) && !dataValendo(null, agora), "data vale até 1 semana depois");
  ok(diaDeRemontar(D("2027-01-18"), equipe, cal) === D("2027-01-15") && diaDeRemontar(D("2027-01-19"), equipe, cal) === D("2027-01-16") && diaDeRemontar(D("2027-01-15"), equipe, cal) === D("2027-01-14"), "busca segunda = remonta sexta; terça = sábado, porque segunda é folga");
  const o = os("remontar", null), l = opcoesDeBusca(quadro([o]), o);
  ok(l[0].iso === "2027-01-14" && l[0].depois === 15 && !l.some((d) => d.titulo.startsWith("Domingo")), "opções a partir de amanhã, com a ocupação", l[0]);
  const cheias = Array.from({ length: 7 }, () => os("remontar", "2027-01-15")), c = opcoesDeBusca(quadro([o, ...cheias]), o).find((d) => d.iso === "2027-01-15")!;
  ok(c.cheio && c.antes === 105, "dia cheio não aceita mais", c);
  ok(opcoesDeBusca(quadro([o], { agora: T("2027-01-13T16:45") }), o)[0].iso === "2027-01-15", "às 16h45 não dá mais para amanhã");
  const linhas = (["pix", "dinheiro"] as const).map((f) => linhaTaxaPaga(f, "Neto Silva", "13/01/2027"));
  ok(linhas.every(taxaNoBling) && linhas.every((t) => lerPagamento(t).pago === 0) && linhas[1] === "TAXA PAGA EM DINHEIRO em 13/01/2027, marcada por NETO", "a linha da taxa é reconhecida e não vira valor pago", linhas);
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
