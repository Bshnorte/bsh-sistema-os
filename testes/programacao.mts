// Programação nova do PCP: efeito antes de valer, cadeado, falta parcial, vencidas, linhas da lista e busca.
// Dados inventados. Uso: npm run teste:programacao
import { CONHECIDAS, lerEntendida, lerInvestigada, registros, semCliente, semNomes, textoEntender } from "../src/lib/pcp-ia.ts";
import { verOs } from "../src/lib/oficina-visao.ts";
import { achar, acharOs, ehPergunta, responder, SUGESTOES } from "../src/lib/busca-pcp.ts";
import { cadeados, diaDoIso, minutoManaus, montarQuadro, REGRAS_INICIAIS, type Calendario, type Entrada, type Os, type Peca, type Pessoa } from "../src/lib/oficina.ts";
import { aplicar, cadeadosSoltos, diasDaTela, efeito, fixarEm, foraDaVez, inversa, lerIntencao, lerMudanca, linhaDoTempo, linhaOs, melhorHorario, montar, naoPode, recusaData, resumir, sinal, slotDe, slotsDe, textoFalta, vencidas, type Montada } from "../src/lib/programacao.ts";

let falhas = 0;
const ok = (c: boolean, t: string, x?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || x === undefined ? "" : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const T = (s: string) => minutoManaus(`${s}:00-04:00`), D = diaDoIso;
const J: Pessoa = { id: "janderson", nome: "Janderson", papel: "tecnico", coordenador: true }, A: Pessoa = { id: "adayan", nome: "Adayan", papel: "tecnico", coordenador: false }, G: Pessoa = { id: "gabriel", nome: "Gabriel", papel: "auxiliar", coordenador: false };
const cal: Calendario = { feriados: new Set(["2027-01-01"]), ausencias: new Map() };
const peca = (sit: Peca["sit"] = "", nome = "Rolamento", m: Partial<Peca> = {}): Peca => ({ chave: nome, codigo: nome, nome, qtd: 1, tem: sit === "ok" ? 1 : 0, sit, origem: null, usado: null, lote: null, chega: null, ...m });
let id = 0;
const os = (st: Os["st"], saida: string | null, m: Partial<Os> = {}): Os => ({
  id: ++id, n: String(95000 + id), maq: "Esmerilhadeira 9557HN", cli: "Ana Souza", marca: "Makita", modelo: "9557HN", tensao: "127V", bling: "", st, entrada: "2027-01-10",
  saida, minuto: 600, proposta: null, limpa: st !== "separar", prioridade: false, sacola: null, pecas: [peca(st === "oficina" ? "ok" : "")], esperaLavar: false, semPecaOk: false, porte: "media", demolidor: false,
  obs: 0, parou: null, prazoDecidido: false, novaEm: null, taxaOk: true, mudarNoBling: null, ...m,
});
const agora = T("2027-01-13T10:20"); // quarta
const ent = (l: Os[], m: Partial<Entrada> = {}): Entrada => ({ os: l, emCurso: [], equipe: [J, A, G], cal, regras: { ...REGRAS_INICIAIS, montar_media_min: 90, remontar_min: 60, orcar_media_min: 40 }, agora, ...m });
const certo = (r: Montada | string): Montada => { if (typeof r === "string") throw new Error(r); return r; };

// ── sinais ──
{
  const a = os("oficina", "2027-01-13", { minuto: 990 }), b = os("oficina", "2027-01-13", { minuto: 720 }), c = os("oficina", "2027-01-20"), d = os("oficina", null);
  const q = montarQuadro(ent([a, b, c, d]));
  ok(sinal(c, q) === "ok" && sinal(d, q) === "", "longe = no prazo; sem data = sem sinal");
  ok(sinal(b, q) === "espera", "pronta 11h50 e o cliente vem 12h: menos de 2 horas, vai esperar", [sinal(b, q), slotDe(q, b.id)]);
}
// ── efeito antes de valer ──
{
  const urg = os("oficina", "2027-01-13", { minuto: 960 }), urg2 = os("oficina", "2027-01-13", { minuto: 960 }), folgada = os("oficina", "2027-01-20", { porte: "grande" });
  const x = ent([urg, urg2, folgada], { equipe: [J, G], regras: { ...REGRAS_INICIAIS, montar_media_min: 90, montar_grande_min: 200 } }), q = montarQuadro(x);
  ok(sinal(urg, q) !== "espera", "sozinha, a urgente fica pronta a tempo", slotDe(q, urg.id));
  const i = certo(montar(q, { tipo: "frente", id: folgada.id, sim: true })), ef = efeito(q, aplicar(x, i.m)), r = resumir(q, ef, i.k);
  ok(ef.espera.length > 0 && r.esp[1] > r.esp[0], "passar a folgada na frente mostra quem vai esperar", r.esp);
  ok(r.propria?.id === folgada.id && r.espera.every((l) => l.sub.includes("cliente vem")), "o efeito fala da própria OS e do cliente", r.propria);
  const m = melhorHorario(q, i.k!, agora);
  ok(m !== null && efeito(q, aplicar(x, m.m)).espera.length === 0, "acha um horário em que ninguém espera", m);
  ok(JSON.stringify(slotsDe(montarQuadro(aplicar(aplicar(x, i.m), inversa(x, i.m)))).map((s) => [s.k, s.s])) === JSON.stringify(slotsDe(q).map((s) => [s.k, s.s])), "desfazer devolve a programação de antes");
}
// ── cadeado ──
{
  const a = os("oficina", "2027-01-15"), b = os("oficina", "2027-01-18"), x = ent([a, b]), q = montarQuadro(x), k = `m${a.id}`;
  const f = fixarEm(q, k, "adayan", T("2027-01-14T14:00"));
  ok(typeof f !== "string" && f.m.travas![k]!.ate === D("2027-01-14"), "arrastar põe cadeado até o fim daquele dia", f);
  if (typeof f !== "string") {
    const q2 = montarQuadro(aplicar(x, f.m)), s = slotDe(q2, a.id)!;
    ok(s.q === "adayan" && s.s === T("2027-01-14T14:00") && Boolean(s.preso), "fica onde a pessoa pôs", s);
    ok(typeof fixarEm(q2, `m${b.id}`, "adayan", T("2027-01-14T14:30")) === "string", "não cabe em cima de outro cadeado");
    const tira = certo(montar(q2, { tipo: "soltar", ks: [k] })); ok(slotDe(montarQuadro(aplicar(q2.x, tira.m)), a.id)!.s === slotDe(q, a.id)!.s, "soltar devolve ao sistema");
    const fecha = certo(montar(q2, { tipo: "falta", q: "adayan", dia: "2027-01-14", de: 460, ate: 1020 })), x3 = aplicar(q2.x, fecha.m), q3 = montarQuadro(x3);
    ok(efeito(q2, x3).suspensos.join() === k && cadeadosSoltos(q3)[0]?.k === k && cadeados(x3).suspensos.length === 1, "falta em cima do cadeado: o sistema encaixa e deixa a pendência", cadeadosSoltos(q3));
  }
  ok(/lavagem|não faz/.test(naoPode(x, J, "l", D("2027-01-14"))) && /sábado/.test(naoPode(x, G, "m", D("2027-01-14"))) && !naoPode(x, G, "m", D("2027-01-16")), "quem faz o quê: técnico não lava, auxiliar só monta no sábado");
  ok(typeof fixarEm(q, k, "gabriel", T("2027-01-14T14:00")) === "string", "arrastar para quem não faz é recusado com o motivo");
}
// ── falta de parte do dia ──
{
  const l = [1, 2, 3, 4].map(() => os("oficina", "2027-01-14")), x = ent(l), q = montarQuadro(x), i = certo(montar(q, { tipo: "falta", q: "adayan", dia: "2027-01-13", de: 780, ate: 1020 })), q2 = montarQuadro(aplicar(x, i.m));
  ok(i.livre && /sai 13h/.test(i.titulo), "falta é livre, sem pedir a ninguém", i.titulo);
  ok(!q2.pl.por.adayan.some((s) => s.e > T("2027-01-13T13:00") && s.s < T("2027-01-13T17:00")), "à tarde o Adayan fica sem serviço", q2.pl.por.adayan);
  ok(slotsDe(q2).filter((s) => s.t === "m").length === 4, "nenhuma montagem se perde");
  const dia = linhaDoTempo(q2)[1].dias[0]; ok(dia.falta?.texto === "sai 13h" && dia.cap < 500, "a linha do tempo mostra a falta", dia.falta);
  ok(textoFalta([460, 1020]) === "não vem" && textoFalta([460, 600]) === "chega 10h", "texto da falta");
  ok(typeof montar(q, { tipo: "falta", q: "loja", dia: "2027-01-14", de: 460, ate: 700 }) === "string", "loja fechada só vale o dia todo");
  ok(typeof montar(q, { tipo: "falta", q: "adayan", dia: "2027-01-13", de: 460, ate: 600 }) === "string", "horário que já passou é recusado");
}
// ── vencidas há mais de 5 dias ──
{
  const velha = os("oficina", "2027-01-05"), nova = os("oficina", "2027-01-15"), espera = os("separar", "2027-01-02", { pecas: [peca("cotando", "Rotor", { previsto: T("2027-01-18T10:00") } as Partial<Peca>)] }), semPrev = os("separar", "2027-01-02", { pecas: [peca("cotando", "Induzido")] });
  const q = montarQuadro(ent([velha, nova, espera, semPrev])), v = vencidas(q), de = (o: Os) => v.find((y) => y.id === o.id);
  ok(v.length === 3 && !de(nova), "só as vencidas há mais de 5 dias", v.map((y) => y.n));
  ok(sinal(velha, q) === "" && linhaOs(velha, q, null).filtros.includes("velha") && linhaOs(velha, q, null).acao?.tipo === "datas", "fora do Cliente vai esperar; o que fazer é propor data");
  ok(slotDe(q, nova.id)!.s <= slotDe(q, velha.id)!.s, "vai para o fim da fila");
  ok(Boolean(de(velha)?.sugerida && de(velha)!.sugerida! > "2027-01-13") && de(semPrev)?.sugerida === null && Boolean(de(espera)?.sugerida && de(espera)!.sugerida! >= "2027-01-19"), "data sugerida conta com a peça; sem previsão, nenhuma", v);
  ok(/passou/.test(recusaData(de(velha)!, "2027-01-10", q.x)) && /não abre/.test(recusaData(de(velha)!, "2027-01-17", q.x)) && /peça/.test(recusaData(de(espera)!, "2027-01-14", q.x)) && recusaData(de(velha)!, "2027-01-20", q.x) === "", "recusa a data que não serve, com o motivo");
}
// ── o que a tela manda é conferido ──
{
  const a = os("oficina", "2027-01-15"), x = ent([a]);
  for (const v of [null, {}, { tipo: "frente", id: "1", sim: true }, { tipo: "hora", k: "x1", q: "adayan", s: 1 }, { tipo: "falta", q: "fulano", dia: "2027-01-14", de: 0, ate: 10 }, { tipo: "falta", q: "adayan", dia: "2027-09-14", de: 460, ate: 1020 }, { tipo: "volta", m: { frente: { 999999: true } }, titulo: "x" }, { tipo: "soltar", ks: ["z"] }]) ok(lerIntencao(v, x) === null, `recusa ${JSON.stringify(v)}`);
  ok(lerIntencao({ tipo: "frente", id: a.id, sim: true, extra: 1 }, x) !== null && lerMudanca({ frente: { [a.id]: true } }, x) !== null, "aceita o certo");
}
// ── busca ──
{
  const a = os("separar", "2027-01-14", { sacola: 7, limpa: true, pecas: [peca("ok", "Rotor")], cli: "João Peçanha" }), b = os("separar", "2027-01-15", { maq: "Furadeira GSB 13", pecas: [peca("cotando", "Interruptor")] }), c = os("oficina", "2027-01-20"), q = montarQuadro(ent([a, b, c]));
  const l = [a, b, c].map((o) => linhaOs(o, q, o === c ? "B-04" : null)), acha = (t: string) => achar(l, t).map((y) => y.id).join();
  { const lista = [os("separar", null, { bling: "Aprovada", pecas: [] }), os("separar", null, { bling: "Aguardando componentes" }), os("separar", null, { bling: "Aguardando componentes", pecas: [peca("falta")] }), os("separar", null, { bling: "Aprovada", esperaLavar: true })], y = montarQuadro(ent(lista));
    ok(lista.map((o) => Number(linhaOs(o, y, null).filtros.includes("separar"))).join("") === "1100" && lista.every((o) => linhaOs(o, y, null).filtros.includes("separar") === verOs(o, y).grupos.includes("separar")), "A separar igual na Programação e no Painel de OS"); }
  ok(acharOs(l, "") === l && acharOs(l, ` ${b.n} `).map((y) => y.id).join() === `${b.id}` && !acharOs([{ ...l[0], n: "95001", busca: "95001 rotor 516" }], "516").length, "em A separar, dígitos são o número da OS, e não o código da peça");
  ok(acha("s7") === String(a.id) && acha("sacola 7") === String(a.id), "acha pela sacola"); ok(acha("pecanha") === String(a.id), "sem acento"); ok(acha("furadeira gsb") === String(b.id) && acha("interruptor") === String(b.id) && acha("b-04") === String(c.id) && acha(b.n) === String(b.id), "máquina, peça, local e número");
  ok(ehPergunta("o que posso mandar para a oficina?") && ehPergunta("quem fica sem serviço primeiro") && !ehPergunta("furadeira"), "sabe o que é pergunta");
  const ex = { prontas: [{ id: 9, n: "94001", maq: "Serra", cli: "Bia", local: "A-01", dias: 2 }], locais: new Map([[c.id, "B-04"]]), ordem: [] }, resp = (t: string) => responder(t, q, ex);
  for (const s of SUGESTOES) ok(resp(s) !== null, `responde: ${s}`);
  ok(Boolean(resp("O que posso mandar para a oficina?")?.itens.some((y) => y.id === a.id && y.mandar)), "o que mandar traz o botão");
  ok(resp(`por que a ${b.n} está parada?`)?.ficha === b.id, "pergunta com número mostra a ficha"); ok(/pronta/i.test(JSON.stringify(resp("onde está a 94001?"))), "acha a pronta que espera o cliente");
  for (const t of [`se liberar a ${b.n} sem a peça, quem atrasa?`, `se a peça da ${b.n} chegar amanhã às 10h, dá tempo?`]) ok(Boolean(resp(t)?.simulacao), `simulação: ${t}`, resp(t));
  ok(resp("qual o sentido da vida?") === null, "não inventa resposta");
  ok(!/R\$/.test(JSON.stringify(SUGESTOES.map(resp))), "sem valores");
}
// ── IA nas perguntas (sem chamar a IA) ──
{
  const a = os("separar", "2027-01-14", { sacola: 7, pecas: [peca("cotando", "Interruptor")], cli: "João Peçanha" }), b = os("oficina", "2027-01-13", { cli: "Construtora Rio Mar", minuto: 720 }), q = montarQuadro(ent([a, b])), ex = { prontas: [{ id: 9, n: "94001", maq: "Serra", cli: "Bia Lima", local: "A-01", dias: 2 }], locais: new Map([[b.id, "B-04"]]), ordem: [`Separar as peças da OS ${a.n}, João Peçanha`], mudou: [] };
  for (const c of CONHECIDAS) { const p = c.replace("[pessoa da oficina]", "Adayan").replace("[número]", a.n).replace("[n]", "3").replace("[hora]", "15h"); ok(Boolean(responder(p, q, ex)?.titulo), `a regra responde: ${p}`, responder(p, q, ex)); }
  const t1 = semCliente("o que falta na máquina do João Peçanha?", q), t2 = semCliente("a do joão vai atrasar?", q);
  ok(!/peçanha|joão/i.test(t1) && t1.includes(a.n) && !/joão/i.test(t2) && t2.includes(a.n) && t2.includes("vai atrasar"), "nome do cliente vira o número da OS", [t1, t2]);
  ok(semCliente("o que o Adayan faz de tarde na oficina?", q) === "o que o Adayan faz de tarde na oficina?" && semCliente("a peça do interruptor chega hoje?", q) === "a peça do interruptor chega hoje?", "palavra comum e gente da oficina ficam");
  const d = semNomes(registros(q, ex), q);
  ok(!/Peçanha|Construtora|Bia/.test(d) && !/R\$/.test(d) && d.includes(`OS ${a.n}`) && d.includes("B-04") && /interruptor \(em processo de compra\)/.test(d) && /94001/.test(d), "registros: tem o que precisa, sem nome de cliente e sem valores", d);
  ok(lerEntendida('{"tipo":"pronta","pergunta":"Quando a 95999 fica pronta?"}', "quando sai?").tipo === "investigar" && lerEntendida(`{"tipo":"pronta","pergunta":"Quando a ${a.n} fica pronta?"}`, `e a ${a.n}, sai quando`).tipo === "pronta", "OS que ninguém citou não passa");
  ok(lerEntendida("não sei", "").tipo === "investigar" && lerEntendida('{"tipo":"fala","texto":"São 12."}', "").tipo === "investigar" && lerEntendida('{"tipo":"fala","texto":"Isso eu não faço aqui."}', "").tipo === "fala", "resposta torta vira investigar");
  const r = lerInvestigada(`{"resposta":"A ${b.n} é a mais urgente. Ela fica pronta às 23h47. Comece por ela.","os":["${b.n}","99999"]}`, d, q);
  ok(r?.ia === true && r.itens.length === 1 && r.itens[0].id === b.id && !r.texto!.includes("23h47") && r.texto!.includes("Comece por ela"), "número inventado é apagado e OS que não existe sai", r);
  ok(lerInvestigada("oi", d, q) === null && lerInvestigada('{"resposta":"Custa R$ 5","os":[]}', d, q) === null, "sem JSON ou com valor: não mostra");
  ok(textoEntender("e amanhã?", { pergunta: "o que o Adayan faz hoje?", resposta: "2 serviços" }, q).includes("Pergunta anterior"), "lembra a pergunta anterior");
  // Perguntas reais que saíram erradas no primeiro dia (27/12/2026).
  ok(/para separar/.test(responder("o que o Henrique deveria separar primeiro na segunda para a oficina não parar?", montarQuadro(ent([os("separar", "2027-01-14", { pecas: [peca("", "Rotor")] }), b])), ex)?.titulo ?? ""), "o que separar primeiro é pergunta de separação");
  { const rem = montarQuadro(ent([b, ...Array.from({ length: 90 }, () => os("remontar", null))])), t = registros(rem, ex); ok(t.length < 9000 && /a remontar, sem data \(90\)/.test(t) && /a remontar 90/.test(t), "as 90 a remontar vão só com o número", t.length); }
  ok(responder("dá para encaixar mais uma montagem com o Adayan na terça?", q, ex) === null && responder("por que o Adayan está parado?", q, ex)?.titulo !== "Adayan não tem serviço programado hoje.", "encaixe em outro dia não vira o serviço de hoje");
  ok(/Totais: .*na oficina 1/.test(d) && /separação encerrada/.test(d) && !d.split("\n").some((l) => l.startsWith(`OS ${b.n}`) && /na sacola|faltam:/.test(l)), "OS que já está na oficina não aparece como sem peça", d);
  ok(lerInvestigada(`{"resposta":"São 47 máquinas sem lavar.","os":["${b.n}"]}`, d, q)?.itens.length === 1, "texto apagado, mas com OS: mostra a lista");
  const mil = montarQuadro(ent(Array.from({ length: 140 }, (_, i) => os(i % 3 ? "separar" : "oficina", `2027-01-${14 + (i % 12)}`)))), n = registros(mil, ex).length; ok(n < 60000, `140 OS cabem em ${n} letras`);
}
ok(diasDaTela(agora).length === 6 && !diasDaTela(agora).includes(D("2027-01-17")), "seis dias, sem domingo");
{ // Oficina cheia: a conta cabe na tela sem travar.
  const l = Array.from({ length: 140 }, (_, i) => os(i % 4 === 0 ? "orcar" : i % 4 === 1 ? "separar" : "oficina", i % 3 ? null : `2027-01-${14 + (i % 12)}`)), t0 = Date.now(), q = montarQuadro(ent(l)); linhaDoTempo(q); l.map((o) => linhaOs(o, q, null)); const ms = Date.now() - t0; ok(ms < 1500, `140 OS em ${ms} ms`);
}
{ // ── entregar à oficina fora da vez ──
  const pronta = (saida: string) => os("separar", saida, { limpa: true, sacola: 1, pecas: [peca("ok", "Rotor")] });
  const perto = Array.from({ length: 24 }, () => pronta("2027-01-15")), longe = pronta("2027-02-10"), q = montarQuadro(ent([...perto, longe])), q1 = montarQuadro(ent([perto[0], longe]));
  ok(/não|montagem da OS/.test(foraDaVez(longe, q)) && /já estão prontas/.test(foraDaVez(longe, q)), "a de outro dia, com prontas na frente: avisa", foraDaVez(longe, q));
  ok(foraDaVez(perto[0], q) === "" && foraDaVez(longe, q1) === "", "a da vez e a do mesmo dia entregam direto", foraDaVez(longe, q1));
  ok(foraDaVez(longe, montarQuadro(ent([...perto.map((o) => ({ ...o, st: "oficina" as const })), longe]))) === "", "as da frente já entregues: nada a avisar");
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
