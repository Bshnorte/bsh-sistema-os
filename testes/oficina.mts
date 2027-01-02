// Regras da Oficina e do PCP. Uso: npm run teste:oficina
import {
  falta, outrasSacolas, textoDivergencia, textoOutras, textoParcial, unidadesNaSacola, alertasDoBling, cadeados, capacidade, completa, conferirPrazo, critica, demolidorGrande, dentroDoCorte, chaveAviso, deveAguardar, fugiuDoPrazo, mudaNoBling, podeImpedir, sacolaADesfazer, podeLiberarSacola, semDataPrevista, saiuSemUsar, diaDe, diaDoIso, filaDaSituacao, hora, janelas, lerRegras, limite, minutoManaus,
  montarQuadro, nivel, porteDaMaquina, primeiraSaida, programar, quando, REGRAS_INICIAIS, sacolaLivre, salvaNoSabado, situacao, situacaoDaPeca, sugerir, textoSaida,
  type Calendario, type Entrada, type Os, type Peca, type Pessoa,
} from "../src/lib/oficina.ts";

import { chaveBling, situacoesDoBling, temPicking, verOs } from "../src/lib/oficina-visao.ts";

import { montarPecas, montarSacola } from "../src/lib/pecas-da-os.ts";

let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };

const cal: Calendario = { feriados: new Set(["2027-01-01"]), ausencias: new Map() };
const J: Pessoa = { id: "janderson", nome: "Janderson", papel: "tecnico", coordenador: true };
const A: Pessoa = { id: "adayan", nome: "Adayan", papel: "tecnico", coordenador: false };
const G: Pessoa = { id: "gabriel", nome: "Gabriel", papel: "auxiliar", coordenador: false };
const T = (s: string) => minutoManaus(`${s}:00-04:00`);
const peca = (sit: Peca["sit"] = "", chave = "X1"): Peca => ({ chave, codigo: chave, nome: "Rolamento", qtd: 1, tem: sit === "ok" ? 1 : 0, sit, origem: sit === "ok" ? "Estoque" : null, usado: null, lote: null, chega: null });
let id = 0;
const os = (st: Os["st"], saida: string | null, m: Partial<Os> = {}): Os => ({
  id: ++id, n: String(95000 + id), maq: "Esmerilhadeira 9557HN", cli: "Cliente", marca: "Makita", modelo: "9557HN", tensao: "127V", bling: "", st, entrada: "2027-01-10",
  saida, minuto: 600, proposta: null, limpa: st !== "separar", prioridade: false, sacola: null, pecas: [peca(st === "oficina" ? "ok" : "")], esperaLavar: false, semPecaOk: false, porte: "media", demolidor: false,
  obs: 0, parou: null, prazoDecidido: false, novaEm: null, taxaOk: true, mudarNoBling: null, ...m,
});
// Quarta, 13/01/2027, 10h20 (como no protótipo).
const agora = T("2027-01-13T10:20");
const ent = (l: Os[], m: Partial<Entrada> = {}): Entrada => ({ os: l, emCurso: [], equipe: [J, A, G], cal, regras: { ...REGRAS_INICIAIS, montar_media_min: 90, remontar_min: 60, orcar_media_min: 40 }, agora, ...m });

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
ok(janelas(J, diaDoIso("2027-01-16"), cal).length === 0 && janelas(G, diaDoIso("2027-01-16"), cal, "m").length === 1 && capacidade(G, diaDoIso("2027-01-16"), cal) === 430, "sábado: só o Gabriel, montagem de manhã (3h10) e lavagem à tarde");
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
  const p3 = programar(ent([...orc, m], { emCurso: [{ id: orc[0].id, t: "o", pessoa: "adayan", inicio: agora - 10 }], feito: new Map([[orc[0].id, 25]]) }));
  ok(p3.por.adayan[0].e === agora + 5, "retomado: a previsão desconta o que já foi trabalhado");
  const noite = T("2027-01-13T20:00"), p4 = programar(ent([orc[0]], { agora: noite, emCurso: [{ id: orc[0].id, t: "o", pessoa: "adayan", inicio: noite - 10 }] }));
  ok(p4.os.get(orc[0].id)!.o!.e === noite + 30, "fora do horário da loja conta o relógio", hora(p4.os.get(orc[0].id)!.o!.e));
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

{
  const s = os("remontar", null), c = os("remontar", "2027-01-19"), x = ent([s, c]), q = montarQuadro(x);
  ok(!q.pl.os.get(s.id) && Boolean(q.pl.os.get(c.id)?.r) && !critica(s, q) && situacao(s, q).texto === "Desmontada, sem data", "remontar sem data não ocupa a agenda do Gabriel");
  const v8 = os("remontar", "2027-01-05"), v7 = os("remontar", "2027-01-06"), w = montarQuadro(ent([v8, v7]));
  ok(!w.pl.os.get(v8.id) && !fugiuDoPrazo(v8, w) && Boolean(w.pl.os.get(v7.id)?.r) && fugiuDoPrazo(v7, w), "remontar com data vencida há mais de 1 semana = sem data");
  const t = os("remontar", "2027-01-19", { taxaOk: false }), tq = montarQuadro(ent([t]));
  ok(!tq.pl.os.get(t.id) && !critica(t, tq) && situacao(t, tq).texto === "Desmontada, sem a taxa", "remontar sem a taxa no Bling não entra na programação");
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

// Data vencida há mais de 5 dias, fora da conta, não passa na frente
{
  const v = os("oficina", "2026-12-20", { dataFila: null }), n = os("oficina", "2027-01-18"), q = montarQuadro(ent([v, n], { equipe: [J, G] }));
  ok(q.pl.os.get(n.id)!.m!.s < q.pl.os.get(v.id)!.m!.s && !critica(v, q) && !sugerir(q).length, "a vencida vai para o fim da fila e sai das críticas");
}

// A separar = aprovadas (gestor, 25/12 18:30) e as que têm peça sem marcar, mesmo Aguardando (gestor, 28/12)
{
  const g = (m: Partial<Os>, saida: string | null = "2027-01-15") => { const o = os("separar", saida, { bling: "Aprovada", ...m }); return verOs(o, montarQuadro(ent([o]))); };
  const tem = (v: ReturnType<typeof g>, ...l: string[]) => ["separar", "peca"].every((x) => (v.grupos as string[]).includes(x) === l.includes(x));
  ok(tem(g({}), "separar") && g({}).acao === "separar", "aprovada sem sacola = a separar");
  ok(tem(g({ sacola: 3 }), "separar", "peca") && g({ sacola: 3 }).acao === "continuar", "aprovada com sacola incompleta = a separar e esperando peça");
  ok(tem(g({ bling: "Aguardando componentes" }), "separar", "peca") && g({ bling: "Aguardando componentes" }).acao === "conferir", "Aguardando componentes com peça sem marcar = a separar e esperando peça (gestor, 28/12)");
  ok(tem(g({ bling: "Aguardando componentes", sacola: 3, pecas: [peca("falta")] }), "peca"), "Aguardando com tudo conferido = só esperando peça");
  ok(tem(g({ sacola: 3, pecas: [peca("falta")] }), "separar", "peca") && tem(g({ sacola: 3, pecas: [peca("ok")] }), "separar"), "aprovada com tudo conferido continua a separar até ir para a oficina");
  ok(tem(g({ pecas: [] }), "separar") && !tem(g({ esperaLavar: true }), "separar"), "aprovada sem peça aparece; já mandada, não");
  ok(!g({}).semData && g({}, null).semData && !g({ bling: "Aguardando componentes" }, null).semData, "sem data prevista: marca só a aprovada");
  ok(temPicking(g({})) && temPicking(g({ sacola: 3 }, null)) && !temPicking(g({ pecas: [] })) && !temPicking(g({ esperaLavar: true })), "picking: toda aprovada com peça, com ou sem data, até ser mandada");
  ok(semDataPrevista(null) && semDataPrevista("0000-00-00") && !semDataPrevista("2027-01-15"), "Bling: 0000-00-00 é sem data");
}

// Falta e cadeado
{
  const a = os("oficina", "2027-01-14"), b = os("oficina", "2027-01-20"), c = os("oficina", "2027-01-20"), hoje = diaDe(agora);
  const y = ent([a, b], { cal: { ...cal, ausencias: new Map([["janderson|2027-01-13", "não veio"]]) } });
  ok(programar(y).por.janderson.every((j) => diaDe(j.s) > hoje), "quem não veio não recebe trabalho hoje");
  const meia = { ...cal, ausencias: new Map([["janderson|2027-01-13", [780, 1020] as const]]) };
  ok(JSON.stringify(janelas(J, hoje, meia)) === JSON.stringify([[hoje * 1440 + 460, hoje * 1440 + 720]]) && !janelas(J, hoje, { ...cal, ausencias: new Map([["janderson|2027-01-13", [460, 1020] as const]]) }).length, "falta só à tarde: a manhã continua");
  const s = T("2027-01-14T14:00"), k = `m${b.id}`, x = ent([a, b, c], { travas: { [k]: { q: "adayan", s, ate: hoje + 1 } } }), p = programar(x), tb = p.os.get(b.id)!.m!;
  ok(tb.q === "adayan" && tb.s === s && tb.preso === true, "com cadeado fica na pessoa e na hora pedidas", tb);
  ok(p.os.get(c.id)!.m!.s < s && Object.values(p.por).every((l) => l.every((j, i) => !i || l[i - 1].e <= j.s)), "as outras enchem os horários em volta, sem sobrepor");
  const falta = { ...x, cal: { ...cal, ausencias: new Map([["adayan|2027-01-14", "não vem"]]) } };
  ok(cadeados(falta).suspensos.join() === k && programar(falta).os.get(b.id)!.m!.s !== s, "a pessoa faltou: o cadeado fica suspenso e a OS volta para a fila");
  ok(!cadeados({ ...x, agora: T("2027-01-14T17:00") }).suspensos.length && !programar({ ...x, agora: T("2027-01-14T17:00") }).os.get(b.id)!.m!.preso, "o cadeado do arraste solta às 17h do dia");
  ok(cadeados({ ...x, agora: T("2027-01-14T14:10") }).ativos[k]?.s === T("2027-01-14T14:10") && cadeados({ ...x, agora: T("2027-01-14T12:20"), travas: { [k]: { q: "adayan", s: T("2027-01-14T11:50"), ate: null } } }).ativos[k]?.s === T("2027-01-14T13:00"), "passou da hora sem começar: vai para o primeiro horário");
  ok(cadeados({ ...x, emCurso: [{ id: b.id, t: "m", pessoa: "adayan", inicio: agora }] }).suspensos.length === 0, "já começou: o cadeado some");
  ok(cadeados({ ...x, travas: { [k]: x.travas![k], [`m${c.id}`]: { q: "adayan", s: s + 30, ate: null } } }).suspensos.join() === `m${c.id}`, "dois cadeados no mesmo horário: o segundo fica suspenso");
}

// Sábado do Gabriel: exceção para o que não coube até sexta
{
  const sexta = T("2027-01-15T14:00"), sab = diaDoIso("2027-01-16"), l = Array.from({ length: 6 }, () => os("oficina", "2027-01-18"));
  const x = ent(l, { agora: sexta }), p = programar(x), g = p.por.gabriel;
  ok(g.length === 2 && g.every((j) => j.t === "m" && diaDe(j.s) === sab) && p.por.janderson.every((j) => diaDe(j.s) === sab - 1), "enche até sexta; o que não cabe vai para o sábado do Gabriel", p.por);
  ok(g[0].s === T("2027-01-16T07:40") && g[1].e <= T("2027-01-16T10:50"), "sábado: 7h40 às 10h50");
  const q = montarQuadro(x), o = l.find((y) => y.id === g[0].id)!;
  ok(critica(o, q) === "" && salvaNoSabado(o.saida, g[0].e), "pronta sábado para sair segunda = exceção, não crítica");
  const folgada = os("oficina", "2027-01-18"); ok(!programar(ent([folgada], { agora: sexta })).por.gabriel.length, "cabe na sexta: não vai para o sábado");
  const longe = os("oficina", "2027-01-25"); ok(!programar(ent([...l, longe], { agora: sexta })).por.gabriel.some((j) => j.id === longe.id), "a que tem folga espera a segunda");
  ok(primeiraSaida(T("2027-01-16T10:00"), cal) === diaDoIso("2027-01-18"), "pronta sábado = sai segunda");
}

// Prazo impossível
{
  const nova = os("separar", "2027-01-14", { porte: "maior" });
  const q = montarQuadro(ent([nova], { agora: T("2027-01-13T15:50") }));
  const c = conferirPrazo(nova, q)!;
  ok(!c.possivel && c.dia === diaDoIso("2027-01-15"), "aprovada 15h50 para sair amanhã: a primeira data é sexta", c);
  ok(conferirPrazo(nova, montarQuadro(ent([nova])))!.possivel, "aprovada 10h20 dá tempo");
}

ok(sacolaLivre([1, 2, 4]) === 3 && sacolaLivre([]) === 1, "menor sacola livre");
{
  // Nomes como estão escritos nas OS reais.
  const casos: Record<string, string[]> = {
    pequena: ["PARAFUSADEIRA HP330D 127V MAKITA", "FURADEIRA GSB 13 RE 127V BOSCH", "FURADEIRA GSB 20-2RE 220V BOSCH", "FURADEIRA HP 1640 127V MAKITA", "PARAFAUSADEIRA GO BOSCH", "PARAFUSADEIRA GSB 18V-50 18V BOSCH", "GSB 18V 50 BOSCH PARAFUSADEIRA",
      "COMBO GSR 120-LI GDR 120-LI", "ESMERILHADEIRA GWS 850 127V BOSCH", "ESMERILHADEIRA GWS 700 220V BOSCH", "ESMERILHADEIRA GWS 9-125 S ???V BOSCH", "ESMERILHADEIRA M9510 127V", "ESMERILHADEIRA MAKITA M9507 - 110V", "ESMERILHADEIRA GWS 180-LI", "ESMERILHADEIRA GWS 18V-10", "ga5090",
      "SERRA MARMORE GDC 150 127V BOSCH", "SERRA MAMORE GDC 14-40 127V BOSCH", "SERRA TICO TICO GST 85 PBE 110V - BOSCH", "Carregador DC10wb 127/220v MAKITA", "micro retifica dremel 3000 127v", "FURADEIRA PARARFUSADEIRA GSB 13 RE 127V BOSCH"],
    media: ["MARTELETE GBH 2-24 D 220V BOSCH", "Martelete gbh 2-24d 127v Bosch", "MARTELTE GBH 2 24D 127V BOSCH", "MARTELETE GBH 180-LI", "MARTELETE HR2470 110V MAKITA", "MARTELETE HR 2470 127V MAKITA", "MARTELETE HR2016 127V MAKITA", "MARTELETE D25133-B2 220V DEWALT", "MARTELETE STANLEY 127V MAKITA",
      "LIXADEIRA GBR 14 CA TENSÃO ??? BOSCH", "ESMERILHADEIRA GBR 15 CA 220V BOSCH", "LIXADEIRA ORBITAL GEX 125-1 127V BOSCH", "LIXADEIRA SA7021 127V MAKITA", "ESMERILHADEIRA GWS 22-180 220V BOSCH", "ESMERLHADEIRA GWS 22-180 127V BOSCH", "ESMERILHADEIRA GWS 22U 127V BOSCH", "ESMERILHADEIRA GWS 20-180 - 110V BOSCH", "ESMERILHADEIRA GWS 2200-180 - 110V", "ESMERILHADEIRA SA7000 110V MAKITA",
      "POLITRIX GPO 14 E 127V BOSCH", "SERRA CIRCULAR GKS 190 127V BOSCH", "Máquina sem nome"],
    maior: ["MARTELETE GBH 5-40 D 220V BOSCH", "MARTELETE GBH 11 DE 220V BOSCH", "MARTELETE GSH 11 220V BOSCH", "MARTELO GSH 500 220V BOSCH", "MARTELO GSH 5-40", "Martelete 5 kg", "SERRA ESQUADRIA MLS100 220V MAKITA", "SERRA POLICORT GCO 2000 BOSCH", "POLICORTE GCO 14-24 BOSCH", "LAVA-JATO HW101 127V MAKITA", "LAVA JATO GHP 200 110V BOSCH", "LAVADOURA HW101 127V MAKITA", "ASPIRADOR VC3210L 127V MAKITA"],
  };
  for (const [p, l] of Object.entries(casos)) { const ruins = l.filter((m) => porteDaMaquina(m) !== p).map((m) => `${m} = ${porteDaMaquina(m)}`); ok(!ruins.length, `porte ${p}: ${l.length} nomes reais`, ruins); }
  const tempo = (porte: Os["porte"], st: Os["st"], demolidor = false) => { const o = os(st, st === "remontar" ? "2027-01-20" : null, { porte, demolidor }), s = Object.values(programar(ent([o], { regras: REGRAS_INICIAIS, agora: T("2027-01-13T07:40") })).os.get(o.id)!)[0]!; return s.e - s.s; };
  ok(tempo("pequena", "oficina") === 30 && tempo("media", "oficina") === 40 && tempo("maior", "oficina") === 60, "montagem: 30, 40 e 60 min");
  ok(tempo("pequena", "remontar") === 30 && tempo("maior", "remontar") === 30 && tempo("maior", "remontar", true) === 60, "remontagem: 30 min, demolidor grande 1 hora");
  ok(["MARTELO GSH 500 220V BOSCH", "MARTELETE GSH 11 220V BOSCH", "MARTELETE GBH 5-40 D 220V BOSCH", "MARTELETE GBH 11 DE 220V BOSCH", "Martelo rompedor 11 kg"].every(demolidorGrande)
    && !["MARTELETE GBH 2-24 D 127V", "MARTELETE HR2470", "SERRA POLICORT GCO 2000 BOSCH", "LAVA-JATO HW101", "ESMERILHADEIRA GWS 22-180", "Martelete 3 kg"].some(demolidorGrande), "quem é demolidor grande");
  ok(tempo("pequena", "orcar") === 30 && tempo("media", "orcar") === 45 && tempo("maior", "orcar") === 45 && tempo("maior", "orcar", true) === 90, "orçamento: 30, 45 e demolidor 1h30");
  ok(tempo("pequena", "separar") === 30 && tempo("media", "separar") === 30 && tempo("maior", "separar") === 50, "lavagem: 30 min, maiores 50");
}
{
  const v = os("oficina", "2027-01-08"), p1 = os("parada", "2027-01-08"), p2 = os("parada", "2027-01-29"), b = os("oficina", "2027-01-29"), q = montarQuadro(ent([v, p1, p2, b]));
  ok(fugiuDoPrazo(v, q) && fugiuDoPrazo(p1, q) && !fugiuDoPrazo(p2, q) && !fugiuDoPrazo(b, q), "críticas: só quem fugiu do prazo; pausada dentro do prazo não entra");
  ok(chaveAviso(1, "2027-01-08") !== chaveAviso(1, "2027-01-29") && chaveAviso(1, null) === "avisar:1:sem", "nova data no Bling permite pedir outra vez");
}
{
  const i = os("impedida", "2027-01-08"), q = montarQuadro(ent([i]));
  ok((["orcar", "separar", "oficina", "parada"] as const).every(podeImpedir) && !(["remontar", "pronta", "impedida"] as const).some(podeImpedir), "impedida recebe de qualquer fase, menos remontar e concluída");
  ok(filaDaSituacao("Impedida") === "impedida" && !q.pl.os.get(i.id) && !q.pj.os.get(i.id) && !fugiuDoPrazo(i, q), "impedida: fora da lavagem, da montagem e das críticas");
}
{
  const s = (situacao: string, sacola: number | null, naSacola = 2, ativa = false) => sacolaADesfazer({ ativa, situacao, sacola, naSacola });
  ok(s("Impedida", 7) && s("Impedida", null) && s("montar equipamento", null) && s("Não aprovada", 3), "sacola a desfazer: impedida ou recusada, com a sacola no PCP ou já na oficina");
  ok(!s("Impedida", 7, 0) && !s("Aprovada", 7, 2, true) && !s("Serviço concluído", null), "vazia, na fila ou conserto feito com a sacola entregue: nada a desfazer");
  ok(s("Serviço concluído", 7) && !saiuSemUsar("Serviço concluído") && !saiuSemUsar("Aprovada") && saiuSemUsar("Sucata"), "concluída direto no Bling com sacola aberta: alguém confirma que foi usada");
}
ok(lerRegras({ montar_maior_min: 70, lavagem_min: "x", bling_situacao: "true" }).montar_maior_min === 70 && lerRegras({ lavagem_min: "x" }).lavagem_min === 30 && !lerRegras({ bling_situacao: true }).bling_situacao.length, "parâmetros com defesa");
{
  const r = lerRegras({ bling_situacao: ["Consertar equipamento"] }), so = lerRegras({ bling_situacao: ["Consertar equipamento"], bling_so_os: [95100] });
  ok(alertasDoBling({ data: { alertas: ["Não foi possível lançar estoque."] } }) === "Não foi possível lançar estoque." && alertasDoBling(null) === "" && alertasDoBling({ data: { id: 1 } }) === "", "Bling: lê o motivo quando muda sem a baixa");
  ok(!mudaNoBling(REGRAS_INICIAIS, "95100", "Consertar equipamento"), "Bling: começa sem mudar nada sozinho");
  ok(mudaNoBling(r, "1", "Consertar Equipamento") && !mudaNoBling(r, "1", "Serviço concluído"), "Bling: só a situação liberada");
  ok(mudaNoBling(so, "95100", "Consertar equipamento") && !mudaNoBling(so, "95101", "Consertar equipamento"), "Bling: no teste, só a OS escolhida");
  const o = (m: Partial<Os>) => os("separar", null, { bling: "Aprovada", sacola: 3, pecas: [peca("ok"), peca("falta")], ...m });
  ok(deveAguardar(o({})) && deveAguardar(o({ pecas: [peca("ok"), peca("")] })), "sacola incompleta: Aguardando componentes");
  ok(deveAguardar(o({ pecas: [peca("")] })) && podeLiberarSacola(o({ pecas: [peca("")] })) && podeLiberarSacola(o({ pecas: [peca("falta")] })), "sacola vazia: o PCP pode liberar");
  ok(![o({}), o({ pecas: [{ ...peca("falta"), tem: 1 }] }), o({ sacola: null }), o({ esperaLavar: true, pecas: [peca("")] })].some(podeLiberarSacola), "com peça dentro, mesmo só parte, ou já mandada: não libera");
  ok(unidadesNaSacola({ situacao: "ok", origem: "Estoque", guardada: null }, 2) === 2 && unidadesNaSacola({ situacao: "falta" }, 2) === 0 && unidadesNaSacola(null, 2) === 0, "sacola: tudo ou nada continua igual");
  ok(unidadesNaSacola({ situacao: "ok", origem: "Estoque", guardada: 1 }, 2) === 1 && falta({ qtd: 2, tem: 1 }) === 1, "pede 2 e tem 1: 1 na sacola, comprar 1");
  ok(unidadesNaSacola({ situacao: "ok", origem: "Compra Gama", guardada: "1.000" }, 2) === 2, "a compra do resto chegou: completa");
  ok(unidadesNaSacola({ situacao: "ok", origem: "Estoque", guardada: 2 }, 1) === 1, "a OS baixou a quantidade no Bling: não passa do pedido");
  const l = [o({ id: 1, n: "1", sacola: 1 }), o({ id: 2, n: "2", sacola: 5 }), o({ id: 3, n: "3", sacola: 6, pecas: [{ ...peca("ok"), origem: "Hunter OS 9" }] }), o({ id: 4, n: "4", sacola: null })];
  const outras = outrasSacolas(l, [{ id: 9, n: "9", sacola: 2, pecas: [{ chave: "X1", qtd: 2, origem: "Estoque" }] }], 1, "X1");
  ok(textoOutras(outras) === "S2/2 S5/1", "outras sacolas: conta as a desfazer; não conta a própria, a sem sacola nem a do Hunter");
  const div = (saldo: number, achou = 0) => textoDivergencia({ n: "1", quem: "Henrique", codigo: "X1", nome: "Rolamento", pede: 2, achou, saldo, outras });
  ok(/Bling mostra 4.*pede 2, Henrique achou 0/.test(div(4)) && /S2, OS 9: 2 un/.test(div(4)) && /Sem explicação: 1 un/.test(div(4)), "divergência: mostra as sacolas e o que sobra sem explicação");
  ok(/explicam a diferença/.test(div(3)) && div(0) === "" && div(-1) === "" && div(1, 1) === "" && div(5, 2) === "", "saldo todo em sacolas; sem saldo ou tudo achado não avisa");
  ok(textoParcial({ qtd: 2, tem: 1, sit: "cotando" }) === "1 de 2 na sacola, " && textoParcial({ qtd: 2, tem: 2, sit: "ok" }) === "", "texto da parte separada");
  ok(![o({ sacola: null }), o({ pecas: [peca("ok")] }), o({ bling: "Aguardando componentes" }), o({ esperaLavar: true })].some(deveAguardar), "sem sacola, completa, já aguardando ou já mandada: não muda");
}
{
  const muitos = [...Array.from({ length: 60 }, () => os("orcar", null)), ...Array.from({ length: 40 }, (_, i) => os("oficina", `2027-01-${14 + (i % 14)}`)), ...Array.from({ length: 40 }, (_, i) => os("separar", `2027-01-${14 + (i % 14)}`))];
  const t = Date.now(); montarQuadro(ent(muitos)); const ms = Date.now() - t;
  ok(ms < 1500, `140 OS programadas em ${ms} ms`);
}

{
  const l = ["montar equipamento", "Impedida", "Aprovada", "Aguardando componentes", "aprovada ", "Consertar equipamento"].map((bling) => ({ bling }));
  const r = situacoesDoBling(l);
  ok(r.map((s) => s.nome).join("|") === "Aprovada|Aguardando componentes|Consertar equipamento|Montar equipamento|Impedida", "filtro por situação: uma vez cada, na ordem do trabalho", r);
  ok(l.filter((x) => chaveBling(x.bling) === r[0].chave).length === 2 && !situacoesDoBling([]).length, "filtro por situação: maiúscula e espaço não separam a mesma situação");
}

// Sacola nos documentos da OS (Painel do comercial, 27/12/2026)
{
  const it = (codigo: string, quantidade: number, nome = codigo) => ({ os_bling_id: 1, codigo, nome, quantidade });
  const itens = [it("A-1", 1), it("B-2", 3), it("B 2", 2), it("C-3", 1), it("D-4", 1)];
  const est = [
    { bling_id: 1, chave: "A1", situacao: "ok", origem: "Estoque" }, { bling_id: 1, chave: "B2", situacao: "ok", origem: "Estoque", guardada: 2 },
    { bling_id: 1, chave: "C3", situacao: "falta" }, { bling_id: 1, chave: "Z9", situacao: "ok", origem: "Estoque", guardada: 1 }, { bling_id: 2, chave: "D4", situacao: "ok" },
  ];
  const com = [{ bling_id: 1, chave: "C3", situacao: "comprada", lote_id: 4, prazo: "2 dias", qtd: 1 }];
  const pecas = [...montarPecas(itens, est, com).get(1)!.values()], s = montarSacola(7, pecas, est.filter((e) => e.bling_id === 1));
  ok(pecas.length === 4 && pecas[1].qtd === 5, "peças repetidas da OS viram uma linha só", pecas);
  ok(s.dentro.map((x) => `${x.chave}:${x.qtd}`).join("|") === "A1:1|B2:2 de 5|Z9:1", "sacola: o que está dentro, a parte e a peça que saiu da OS", s.dentro);
  ok(s.faltam.map((x) => `${x.chave}:${x.qtd}:${x.detalhe}`).join("|") === "B2:3:falta, a comprar|C3:1:comprada, a caminho, lote 4, prazo de 2 dias|D4:1:a separar", "sacola: o que falta e em que pé está", s.faltam);
  ok(!/pre[cç]o|valor|R\$/i.test(JSON.stringify(s)), "sacola: sem valores");
  // Aprovada e ainda não pedida não está a caminho (gestor, 28/12/2026).
  const texto = (m: object, agora?: number, previsto?: number) => { const [p] = [...montarPecas([it("C-3", 1)], [], [{ ...com[0], ...m }]).get(1)!.values()]; return situacaoDaPeca({ ...p, previsto }, agora); };
  ok(texto({ fornecedor: "Gama", pedido_em: null }) === "aprovada, falta pedir na Gama, lote 4" && texto({ fornecedor: "Gama", pedido_em: "2026-12-28T12:00:00Z" }) === "pedida na Gama, a caminho, lote 4, prazo de 2 dias", "situação: separa o que falta pedir do que está a caminho", texto({ fornecedor: "Gama" }));
  ok(/falta tirar da máquina do Hunter/.test(texto({ fornecedor: "Hunter" })) && /era para chegar/.test(texto({ fornecedor: "Gama", pedido_em: "x" }, 2000, 1000)) && /, chega /.test(texto({ fornecedor: "Gama", pedido_em: "x" }, 1000, 2000)), "situação: Hunter, previsão e atraso");
}

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
