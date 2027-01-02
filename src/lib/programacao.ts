// Programação do PCP (gestor, 26/12/2026, protótipo final v2): os três sinais, o efeito de cada mudança antes de ela
// valer, o cadeado por OS e a nova data da que venceu há mais de 5 dias. Só contas, sem banco e sem tela.
// Teste: npm run teste:programacao
import {
  cadeados, completa, clienteVem, dataNaFila, dataVelha, daTempo, ddmm, diaDe, diaDoIso, diaIso, duracao, encaixa, esperaRemontar, faltam, fase, FIM, FOLGA_MIN, hora, INICIO, janelas, janelasCheias, limite, lojaAbre, montarQuadro, naSacola,
  nomeDia, textoSit, NOME_TIPO, paraSeparar, porSaida, primeiraSaida, prontaParaOficina, quando, salvaNoSabado, semana, semVer, tempoDe, tempoMontar, textoSaida, tipoNaJanela, atrasoDias, vaiEsperar,
  type Entrada, type Os, type Pessoa, type Quadro, type Slot, type Tipo, type Trava, type Travas,
} from "./oficina.ts";

import { textoAte } from "./congelamento.ts";

const DIA = 1440;
export const plural = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;
export const maiuscula = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

// ───────────── o que muda ─────────────

/** Uma mudança na programação. null = tira o cadeado ou a falta. A mesma mudança serve para simular, gravar e desfazer. */
export type Mudanca = {
  travas?: Record<string, Trava | null>;
  frente?: Record<string, boolean>;
  lavar?: Record<string, boolean>;
  /** "pessoa|2027-01-13" → [de, até] em minutos do dia. */
  faltas?: Record<string, [number, number] | null>;
};
export const diaTodo = ([de, ate]: readonly [number, number]) => de <= INICIO && ate >= FIM;

export function aplicar(x: Entrada, m: Mudanca): Entrada {
  const travas: Record<string, Trava> = { ...x.travas };
  for (const [k, v] of Object.entries(m.travas ?? {})) { if (v) travas[k] = v; else delete travas[k]; }
  const { frente = {}, lavar = {}, faltas = {} } = m;
  const os = Object.keys(frente).length || Object.keys(lavar).length ? x.os.map((o) => (o.id in frente || o.id in lavar ? { ...o, prioridade: frente[o.id] ?? o.prioridade, lavarAntes: lavar[o.id] ?? o.lavarAntes } : o)) : x.os;
  let { cal } = x;
  if (Object.keys(faltas).length) {
    const a = new Map(cal.ausencias);
    for (const [k, v] of Object.entries(faltas)) { if (v) a.set(k, diaTodo(v) ? "não vem" : v); else a.delete(k); }
    cal = { ...cal, ausencias: a };
  }
  return { ...x, os, cal, travas };
}
/** O contrário da mudança, para "Desfazer". */
export function inversa(x: Entrada, m: Mudanca): Mudanca {
  const os = new Map(x.os.map((o) => [String(o.id), o])), r: Mudanca = {};
  if (m.travas) r.travas = Object.fromEntries(Object.keys(m.travas).map((k) => [k, x.travas?.[k] ?? null]));
  if (m.frente) r.frente = Object.fromEntries(Object.keys(m.frente).map((k) => [k, Boolean(os.get(k)?.prioridade)]));
  if (m.lavar) r.lavar = Object.fromEntries(Object.keys(m.lavar).map((k) => [k, Boolean(os.get(k)?.lavarAntes)]));
  if (m.faltas) r.faltas = Object.fromEntries(Object.keys(m.faltas).map((k) => { const f = x.cal.ausencias.get(k); return [k, f == null ? null : typeof f === "string" ? [INICIO, FIM] : [f[0], f[1]]]; }));
  return r;
}
/** Lê o que veio da tela ou do banco. null = não é uma mudança possível. */
export function lerMudanca(v: unknown, x: Entrada): Mudanca | null {
  if (!v || typeof v !== "object") return null;
  const e = v as Record<string, unknown>, r: Mudanca = {}, hoje = diaDe(x.agora), obj = (y: unknown) => (y && typeof y === "object" && !Array.isArray(y) ? Object.entries(y) : []);
  const pessoa = (q: unknown) => x.equipe.some((p) => p.id === q), temOs = (id: string) => x.os.some((o) => String(o.id) === id), minuto = (n: unknown): n is number => Number.isInteger(n);
  for (const [k, t] of obj(e.travas)) {
    if (!/^[omlr]\d{1,15}$/.test(k)) return null;
    if (t == null) { (r.travas ??= {})[k] = null; continue; }
    const { q, s, ate } = t as Trava;
    if (!pessoa(q) || !minuto(s) || s < (hoje - 1) * DIA || s > (hoje + 60) * DIA || (ate != null && !minuto(ate)) || !temOs(k.slice(1))) return null;
    (r.travas ??= {})[k] = { q, s, ate: ate ?? null };
  }
  for (const c of ["frente", "lavar"] as const) for (const [k, b] of obj(e[c])) { if (!temOs(k) || typeof b !== "boolean") return null; (r[c] ??= {})[k] = b; }
  for (const [k, f] of obj(e.faltas)) {
    const [q, d] = k.split("|");
    if (!(pessoa(q) || q === "loja") || !/^\d{4}-\d{2}-\d{2}$/.test(d ?? "") || Number.isNaN(Date.parse(d)) || diaDoIso(d) < hoje || diaDoIso(d) > hoje + 90) return null;
    if (f != null && !(Array.isArray(f) && f.length === 2 && f.every(minuto) && f[0] >= 0 && f[0] < f[1] && f[1] <= DIA)) return null;
    (r.faltas ??= {})[k] = f as [number, number] | null;
  }
  return Object.keys(r).length ? r : null;
}

// ───────────── quando fica pronta e o sinal ─────────────

export type Sinal = "" | "ok" | "folga" | "espera";
export const NOME_SINAL: Record<Exclude<Sinal, "">, string> = { ok: "No prazo", folga: "Sem folga", espera: "Cliente vai esperar" };
export const slotsDe = (q: Quadro): Slot[] => Object.values(q.pl.por).flat();
export const slotDe = (q: Quadro, id: number): Slot | undefined => slotsDe(q).filter((s) => s.id === id).sort((a, b) => a.s - b.s)[0];
/** Falta peça e ninguém liberou começar sem ela. */
export const dependePeca = (o: Os) => o.st === "separar" && !completa(o) && !o.semPecaOk;

/**
 * Entregar agora foge da programação? Só quando a montagem dela é em outro dia e há máquina pronta, ainda com o PCP, que
 * começa antes. "" = pode entregar. Não impede: quem entrega decide sabendo.
 */
export function foraDaVez(o: Os, q: Quadro): string {
  const ini = (id: number) => (q.pl.os.get(id)?.m ?? q.pj.os.get(id)?.m)?.s, dela = ini(o.id), hoje = diaDe(q.x.agora);
  if (dela == null || diaDe(dela) <= hoje) return "";
  const antes = q.x.os.flatMap((y) => { const s = y.id !== o.id && prontaParaOficina(y) ? ini(y.id) : undefined; return s != null && diaDe(s) < diaDe(dela) ? [{ n: y.n, s }] : []; }).sort((a, b) => a.s - b.s);
  if (!antes.length) return "";
  return `Na programação, a montagem da OS ${o.n} é ${quando(dela, q.x.agora)}. Antes dela ${antes.length === 1 ? `vem a ${antes[0].n}, que já está pronta` : `vêm ${antes.slice(0, 4).map((y) => y.n).join(", ")}${antes.length > 4 ? ` e mais ${antes.length - 4}` : ""}, que já estão prontas`} para entregar.`;
}

/** Quando fica pronta: no plano, ou prevista enquanto falta lavar ou peça. No orçamento, quando ele termina. */
export function ficaPronta(o: Os, q: Quadro): { t: number; prev: boolean } | null {
  const pl = q.pl.os.get(o.id), pj = q.pj.os.get(o.id);
  if (o.st === "orcar") return pl?.o ? { t: pl.o.e, prev: false } : null;
  const certo = pl?.m ?? pl?.r;
  if (certo) return { t: certo.e, prev: false };
  if (!pj?.m) return null;
  // Peça a caminho: a montagem só começa depois que ela chega.
  const vem = dependePeca(o) ? Math.max(0, ...faltam(o).map((p) => p.previsto ?? 0)) : 0, tec = q.x.equipe.find((p) => p.papel === "tecnico");
  if (!vem || !tec) return { t: pj.m.e, prev: true };
  return { t: Math.max(pj.m.e, encaixa(tec, Math.max(vem, q.x.agora) + (o.limpa ? 0 : tempoDe("l", o, q.x.regras)), tempoDe("m", o, q.x.regras), q.x.cal).e), prev: true };
}
/** Data velha e a que espera decisão não têm sinal. */
export function sinal(o: Os, q: Quadro): Sinal {
  if (!dataNaFila(o) || dataVelha(o, q.x.agora) || esperaRemontar(o, q.x.agora)) return "";
  const f = ficaPronta(o, q);
  if (!f) return "";
  if (vaiEsperar(o, f.t, diaDe(q.x.agora))) return "espera";
  return o.st === "orcar" || daTempo(o, f.t, q.x.cal) ? "ok" : "folga";
}
/** Fica pronta no sábado do Gabriel para sair depois dele. */
export const excecaoSabado = (o: Os, q: Quadro): boolean => {
  const f = o.st === "orcar" || !dataNaFila(o) ? null : ficaPronta(o, q);
  return Boolean(f) && salvaNoSabado(dataNaFila(o), f!.t) && f!.t > (limite(o, q.x.cal) ?? Infinity);
};
export const vemTx = (o: Pick<Os, "saida" | "minuto">, agora: number) => textoSaida(o, agora).replace("sai ", "");
export const dataTx = (d: number, m: number | null, hoje: number) => `${nomeDia(d, hoje)}${d - hoje <= 6 && d !== hoje ? ` ${ddmm(d)}` : ""}${m == null ? "" : ` às ${hora(m)}`}`;
export function textoPronta(o: Os, q: Quadro): string {
  const f = ficaPronta(o, q), { agora } = q.x;
  if (!f) return "";
  if (dependePeca(o)) return semVer(o) ? "depois de separar" : faltam(o).every((p) => (p.previsto ?? 0) > agora) ? `prevista ${quando(f.t, agora)}, com a peça` : "depende da peça";
  return `${o.st === "orcar" ? "orçamento " : f.prev ? "prevista " : ""}${quando(f.t, agora)}`;
}
/** Primeira data que a oficina consegue cumprir. Peça sem previsão: null, porque qualquer data seria outra promessa vazia. */
export function sugerida(o: Os, q: Quadro): number | null {
  const f = ficaPronta(o, q), fal = o.semPecaOk ? [] : faltam(o).filter((p) => p.sit !== "");
  if (!f || fal.some((p) => p.previsto == null)) return null;
  return primeiraSaida(fal.length ? Math.max(f.t, ...fal.map((p) => diaDe(p.previsto!) * DIA + FIM)) : f.t, q.x.cal);
}

// ───────────── o efeito, antes de valer ─────────────

type Par = { o: Os; a: { t: number } | null; d: { t: number; prev: boolean } };
export type Efeito = { q2: Quadro; mudam: { o: Os; a: Slot; d: Slot }[]; espera: Par[]; pior: Par[]; folga: Par[]; esp: [number, number]; meta: [number, number]; suspensos: string[] };
/** Compara antes e depois: quem muda de horário, quem perde a meta das 17h e qual cliente passa a esperar. */
export function efeito(q: Quadro, novo: Entrada): Efeito {
  const q2 = montarQuadro(novo), antes = new Map(slotsDe(q).map((s) => [s.k, s])), depois = new Map(novo.os.map((o) => [o.id, o])), era = new Map(q.x.os.map((o) => [o.id, o]));
  const r: Efeito = { q2, mudam: [], espera: [], pior: [], folga: [], esp: [0, 0], meta: [0, 0], suspensos: [] };
  for (const s of slotsDe(q2)) { const a = antes.get(s.k); if (a && !s.fazendo && (a.q !== s.q || a.s !== s.s)) r.mudam.push({ o: depois.get(s.id)!, a, d: s }); }
  r.mudam.sort((x, y) => x.d.s - y.d.s);
  for (const o2 of novo.os) {
    const o = era.get(o2.id), sa = o ? sinal(o, q) : "", sd = sinal(o2, q2);
    if (sa === "espera") r.esp[0]++;
    if (sd === "espera") r.esp[1]++;
    if (sa === "folga" || (sa === "espera" && o2.st !== "orcar")) r.meta[0]++;
    if (sd === "folga" || (sd === "espera" && o2.st !== "orcar")) r.meta[1]++;
    if (sd !== "espera" && sd !== "folga") continue;
    const a = o ? ficaPronta(o, q) : null, x: Par = { o: o2, a, d: ficaPronta(o2, q2)! };
    if (sd === "espera" && sa !== "espera") r.espera.push(x);
    else if (sd === "espera" && a && x.d.t > a.t) r.pior.push(x);
    else if (sd === "folga" && sa === "ok") r.folga.push(x);
  }
  const ja = new Set(cadeados(q.x).suspensos);
  r.suspensos = cadeados(novo).suspensos.filter((k) => !ja.has(k));
  return r;
}
export type LinhaEfeito = { id: number; n: string; maq: string; sub: string; de: string; para: string };
/** O efeito em texto, para a tela. */
export type Resumo = {
  propria: LinhaEfeito | null; esp: [number, number]; meta: [number, number]; mudam: number;
  espera: LinhaEfeito[]; folga: LinhaEfeito[]; pior: LinhaEfeito[]; outras: LinhaEfeito[]; suspensos: string[];
};
const nomeDe = (q: Quadro, id: string) => q.x.equipe.find((p) => p.id === id)?.nome ?? "";
export const textoSlot = (q: Quadro, s: Pick<Slot, "s" | "q">) => `${quando(s.s, q.x.agora)}, ${nomeDe(q, s.q)}`;
export function resumir(q: Quadro, ef: Efeito, k?: string | null): Resumo {
  const { agora } = q.x, hoje = diaDe(agora), id = k ? Number(k.slice(1)) : 0, vem = (o: Os) => (dataNaFila(o) ? `cliente vem ${vemTx(o, agora)}` : "sem data combinada");
  const par = (x: Par): LinhaEfeito => {
    const sobra = clienteVem(x.o, hoje)! - x.d.t;
    return { id: x.o.id, n: x.o.n, maq: x.o.maq, sub: `${vem(x.o)}${sobra > FOLGA_MIN ? "" : sobra > 0 ? `, só ${duracao(sobra)} depois` : sobra === 0 ? ", na mesma hora" : ", antes de ficar pronta"}`, de: x.a ? `pronta ${quando(x.a.t, agora)}` : "", para: `${x.d.prev ? "prevista" : "pronta"} ${quando(x.d.t, agora)}` };
  };
  const mov = (m: Efeito["mudam"][number]): LinhaEfeito => ({ id: m.o.id, n: m.o.n, maq: m.o.maq, sub: `${NOME_TIPO[m.d.t]}, ${vem(m.o)}`, de: textoSlot(q, m.a), para: textoSlot(q, m.d) });
  const citadas = new Set([...ef.espera, ...ef.pior, ...ef.folga].map((x) => x.o.id)), dela = ef.mudam.find((m) => m.d.k === k), n = new Map(q.x.os.map((o) => [o.id, o.n]));
  const fica = !dela && k ? slotsDe(ef.q2).find((s) => s.k === k) : undefined, o = id ? ef.q2.x.os.find((y) => y.id === id) : undefined;
  return {
    propria: dela ? mov(dela) : fica && o ? { id, n: o.n, maq: o.maq, sub: `${NOME_TIPO[fica.t]}, ${vem(o)}`, de: "", para: textoSlot(q, fica) } : null, esp: ef.esp, meta: ef.meta, mudam: ef.mudam.length,
    espera: ef.espera.map(par), folga: ef.folga.map(par), pior: ef.pior.map(par), outras: ef.mudam.filter((m) => m.o.id !== id && !citadas.has(m.o.id)).slice(0, 60).map(mov),
    suspensos: ef.suspensos.map((s) => n.get(Number(s.slice(1))) ?? s.slice(1)),
  };
}

// ───────────── pôr num horário ─────────────

/** Motivo de a pessoa não poder fazer o trabalho naquele dia. "" = pode. */
export function naoPode(x: Entrada, p: Pessoa, t: Tipo, d: number): string {
  if ((t === "l" || t === "r") && p.papel !== "auxiliar") return `${p.nome} não faz ${NOME_TIPO[t]}.`;
  if ((t === "m" || t === "o") && p.papel === "auxiliar" && !(t === "m" && semana(d) === 6)) return t === "m" ? `${p.nome} só monta no sábado de manhã.` : `${p.nome} não faz orçamento.`;
  return janelas(p, d, x.cal, tipoNaJanela(p, t)).some(([, b]) => b > x.agora) ? "" : `${p.nome} não trabalha ${nomeDia(d, diaDe(x.agora))}.`;
}
export type Fixa = { m: Mudanca; s: number; q: string };
/** Põe a OS com cadeado num horário. Devolve o motivo quando a regra não deixa. O cadeado do arraste vale até as 17h daquele dia. */
export function fixarEm(q: Quadro, k: string, pessoa: string, quer: number): Fixa | string {
  const { x } = q, t = k[0] as Tipo, o = x.os.find((y) => y.id === Number(k.slice(1))), p = x.equipe.find((y) => y.id === pessoa), d = diaDe(quer), atual = slotsDe(q).find((s) => s.k === k);
  if (!o || !p || !atual) return "Este trabalho não está mais na programação. Atualize a tela.";
  if (atual.fazendo) return "Este trabalho já começou.";
  const nao = naoPode(x, p, t, d);
  if (nao) return nao;
  const cur = (q.pl.por[pessoa] ?? []).find((s) => s.fazendo), s = Math.max(quer, x.agora, cur ? cur.e : 0), r = encaixa(p, s, tempoDe(t, o, x.regras), x.cal, tipoNaJanela(p, t));
  if (diaDe(r.s) !== d || diaDe(r.e) !== d) return "Não cabe mais nesse dia.";
  const bate = slotsDe(q).find((y) => y.preso && y.k !== k && y.q === pessoa && y.s < r.e && y.e > r.s);
  if (bate) return `Esse horário está com cadeado para a OS ${x.os.find((y) => y.id === bate.id)?.n}.`;
  return { m: { travas: { [k]: { q: pessoa, s: r.s, ate: d } } }, s: r.s, q: pessoa };
}
/** O primeiro horário do dia, depois dos cadeados que já existem. */
export function fixarNoDia(q: Quadro, k: string, pessoa: string, d: number): Fixa | string {
  const { x } = q, t = k[0] as Tipo, o = x.os.find((y) => y.id === Number(k.slice(1))), p = x.equipe.find((y) => y.id === pessoa);
  if (!o || !p) return "Este trabalho não está mais na programação. Atualize a tela.";
  const nao = naoPode(x, p, t, d);
  if (nao) return nao;
  let ini = Math.max(x.agora, janelas(p, d, x.cal, tipoNaJanela(p, t)).find(([, b]) => b > x.agora)![0]);
  const dur = tempoDe(t, o, x.regras);
  for (const s of slotsDe(q).filter((y) => y.preso && y.k !== k && y.q === pessoa && diaDe(y.s) === d).sort((a, b) => a.s - b.s)) if (ini + dur > s.s) ini = Math.max(ini, s.e);
  return fixarEm(q, k, pessoa, ini);
}
/** O horário mais perto do pedido em que nenhum cliente espera e, se der, ninguém perde a meta. */
export function melhorHorario(q: Quadro, k: string, quer: number, prazoMs = 1500): (Fixa & { limpo: boolean }) | null {
  const { x } = q, hoje = diaDe(x.agora), t = k[0] as Tipo, tem = slotsDe(q).find((s) => s.k === k), cand: [string, number][] = [];
  for (const p of x.equipe) for (let d = hoje; d < hoje + 7; d++) {
    if (naoPode(x, p, t, d)) continue;
    const js = janelas(p, d, x.cal, tipoNaJanela(p, t)), l = (q.pl.por[p.id] ?? []).filter((s) => diaDe(s.s) === d && s.k !== k);
    for (const s of new Set([...js.map((j) => j[0]), ...l.map((y) => y.e), ...js.flatMap(([a, b]) => { const g: number[] = []; for (let m = Math.ceil(a / 60) * 60; m < b; m += 60) g.push(m); return g; })])) if (s >= x.agora) cand.push([p.id, s]);
  }
  let segundo: (Fixa & { limpo: boolean }) | null = null;
  const ate = Date.now() + prazoMs, vistos = new Set<string>();
  for (const [p, s] of cand.sort((a, b) => Math.abs(a[1] - quer) - Math.abs(b[1] - quer))) {
    if (Date.now() > ate) break;
    const r = fixarEm(q, k, p, s);
    if (typeof r === "string" || (tem && r.q === tem.q && r.s === tem.s) || vistos.has(r.q + r.s)) continue;
    vistos.add(r.q + r.s);
    const ef = efeito(q, aplicar(x, r.m));
    if (ef.espera.length) continue;
    if (!ef.folga.length) return { ...r, limpo: true };
    segundo ??= { ...r, limpo: false };
  }
  return segundo;
}
/** Passar na frente: solta o cadeado dela e a põe antes das outras. */
export const naFrente = (q: Quadro, id: number, sim = true): { m: Mudanca; k: string | null } => {
  const s = slotDe(q, id);
  return { m: { frente: { [id]: sim }, ...(sim && s && q.x.travas?.[s.k] ? { travas: { [s.k]: null } } : {}) }, k: s?.k ?? null };
};

// ───────────── carga e tempo livre ─────────────

export function carga(q: Quadro, p: Pessoa, d: number, feitoMin = 0): { cap: number; usado: number; pct: number } {
  const js = janelas(p, d, q.x.cal), cap = js.reduce((s, [a, b]) => s + b - a, 0);
  const usado = feitoMin + (q.pl.por[p.id] ?? []).reduce((s, y) => s + js.reduce((z, [a, b]) => z + Math.max(0, Math.min(b, y.e) - Math.max(a, y.s)), 0), 0);
  return { cap, usado, pct: cap ? Math.min(100, Math.round((usado / cap) * 100)) : 0 };
}
/** Primeiro buraco de 15 minutos ou mais na fila da pessoa. */
export function ficaLivre(q: Quadro, p: Pessoa): number | null {
  const { agora, cal } = q.x, hoje = diaDe(agora), oc = (q.pl.por[p.id] ?? []).map((s) => [s.s, s.e]).sort((a, b) => a[0] - b[0]);
  for (let d = hoje; d < hoje + 10; d++) for (const [a, b] of janelas(p, d, cal)) {
    let t = Math.max(a, agora);
    if (t >= b) continue;
    for (const [s, e] of oc) { if (e <= t || s >= b) continue; if (s - t >= 15) return t; t = Math.max(t, e); }
    if (b - t >= 15) return t;
  }
  return null;
}
/** Horas de montagem que já podem começar: lavadas e com peça, ou liberadas. */
export function prontasParaMontar(q: Quadro): { n: number; min: number } {
  const l = q.x.os.filter((o) => (o.st === "oficina" && !q.x.emCurso.some((c) => c.id === o.id)) || prontaParaOficina(o));
  return { n: l.length, min: l.reduce((s, o) => s + tempoMontar(o.porte, q.x.regras), 0) };
}
export const textoFalta = ([de, ate]: readonly [number, number]) => (de <= INICIO && ate >= FIM ? "não vem" : ate >= FIM ? `sai ${hora(de)}` : de <= INICIO ? `chega ${hora(ate)}` : `fora ${hora(de)} às ${hora(ate)}`);

// ───────────── o que segura cada OS ─────────────

/** O que segura a OS agora e quem resolve. null = nada, está na fila ou em trabalho. */
export function segura(o: Os, q: Quadro): { que: string; quem: string } | null {
  const { agora } = q.x, r = (que: string, quem: string) => ({ que, quem });
  if (o.st === "pronta" || q.x.emCurso.some((c) => c.id === o.id && c.t !== "l")) return null;
  if (o.st === "congelada") return r(`Congelada, ${textoAte(o.gelo?.ate ?? null, agora)}: ${o.gelo?.motivo ?? ""}`, "PCP");
  if (o.st === "impedida") return r("Impedida, não dá para executar", "Consultor");
  if (o.st === "parada") return r(`Conserto parado${o.parou ? `: ${o.parou.motivo.toLowerCase()}` : ""}`, "PCP");
  const esp = esperaRemontar(o, agora);
  if (esp) return r(`Falta ${{ "sem a taxa": "a taxa", "sem data": "a data do cliente", "sem taxa e sem data": "a taxa e a data do cliente" }[esp]}`, "Consultor");
  if (o.st === "separar") {
    if (semVer(o)) return r(`Falta separar ${plural(semVer(o), "peça", "peças")}`, "PCP");
    const f = o.semPecaOk ? undefined : faltam(o)[0];
    if (f) return f.sit === "comprada" ? r(`Peça ainda não chegou: ${f.nome.toLowerCase()}${f.previsto ? `, prevista ${quando(f.previsto, agora)}` : ""}`, "Fornecedor") : f.sit === "marcus" ? r(`Compra esperando aprovação: ${f.nome.toLowerCase()}`, "Marcus") : r(`Falta comprar: ${f.nome.toLowerCase()}`, "Compra");
    if (!o.limpa) { const g = q.x.equipe.find((p) => p.papel === "auxiliar"); return r("Falta lavar", g?.nome ?? "Lavagem"); }
    return r("Falta entregar à oficina", "PCP");
  }
  if (o.saida && o.dataFila === null && !dataVelha(o, agora)) return r("O prazo prometido não cabe, falta decidir", "Marcus");
  if (dataVelha(o, agora)) return o.novaData ? r("Esperando o cliente aceitar a nova data", "Consultor") : r("Data vencida, falta propor outra", "PCP");
  return null;
}
const FAZENDO: Record<Tipo, string> = { o: "Orçando", m: "Montando", l: "Lavando", r: "Remontando" };
export function situacaoCurta(o: Os, q: Quadro): string {
  const c = q.x.emCurso.find((y) => y.id === o.id), g = segura(o, q);
  if (c) return `${FAZENDO[c.t]} agora, ${nomeDe(q, c.pessoa)}`;
  if (o.st === "pronta") return "Pronta";
  if (o.st === "congelada") return "Congelada";
  if (o.st === "orcar") return "Aguardando orçamento";
  if (o.st === "oficina") return "Aguardando montagem";
  if (g && ["Fornecedor", "Compra", "Marcus"].includes(g.quem)) return "Aguardando peça";
  return g?.que ?? (o.st === "remontar" ? "A remontar" : "");
}

// ───────────── a lista da tela ─────────────

export const FILTROS = [
  ["todas", "Todas"], ["espera", "Cliente vai esperar"], ["folga", "Sem folga"], ["velha", "Vencidas há mais de 5 dias"], ["orcar", "A orçar"], ["separar", "A separar"], ["peca", "Esperando peça"], ["lavar", "Falta lavar"], ["prontas", "Prontas para a oficina"], ["oficina", "Na oficina"], ["remontar", "Remontar"], ["congeladas", "Congeladas"],
] as const;
export type Filtro = (typeof FILTROS)[number][0];
export type AcaoLinha = "mandar" | "separar" | "liberar" | "frente" | "datas";
export type LinhaOs = {
  id: number; n: string; maq: string; cli: string; local: string | null; sacola: number | null; sinal: Sinal; excecao: boolean; filtros: Filtro[];
  /** null = orçamento ou remontagem: não se aplica. */
  lavada: boolean | null; pecas: [number, number] | null;
  vem: string; velha: { dias: number; era: string; proposta: string | null } | null;
  pronta: string; prevista: boolean; acao: { tipo: AcaoLinha; texto: string } | null; sit: string; situacao: string; segura: { que: string; quem: string } | null;
  /** O próximo trabalho dela, se dá para mexer. */
  slot: { k: string; q: string; dia: number; texto: string; preso: boolean; ate: string | null } | null; servicos: string[];
  /** Por que está nesta posição, sem valores. */
  porque: string; inicio: number | null;
  busca: string; ordem: number;
};
export const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function acaoDe(o: Os, q: Quadro, s: Slot | undefined): LinhaOs["acao"] {
  const { agora } = q.x;
  if (q.x.emCurso.some((c) => c.id === o.id && c.t !== "l") || o.st === "pronta" || o.st === "impedida" || o.st === "parada" || o.st === "congelada") return null;
  if (dataVelha(o, agora) && !o.novaData) return { tipo: "datas", texto: "Propor nova data" };
  if (esperaRemontar(o, agora)) return null;
  if (o.st === "separar" && !o.esperaLavar && semVer(o)) return { tipo: "separar", texto: "Separar" };
  if (prontaParaOficina(o)) return { tipo: "mandar", texto: "Entregar à oficina" };
  if (o.st === "separar" && !o.esperaLavar && dependePeca(o)) return { tipo: "liberar", texto: "Liberar sem a peça" };
  return s && !s.fazendo && !o.prioridade ? { tipo: "frente", texto: "Passar na frente" } : null;
}
/** A justificativa da prioridade, com o que o sistema sabe. */
export function porqueDaOrdem(o: Os, agora: number): string {
  if (o.st === "congelada" || o.st === "pronta" || o.st === "impedida") return "";
  const l = [...(o.orc?.nivel === 0 ? [] : o.prioridade ? ["passada na frente pelo PCP"] : []), ...(o.st === "orcar" ? o.orc?.porque ?? [] : [dataVelha(o, agora) ? "data vencida, no fim da fila até ter nova data" : o.saida ? `entrega combinada ${vemTx(o, agora)}` : "sem data combinada, no fim da fila"])];
  return maiuscula(l.join(", "));
}
export function linhaOs(o: Os, q: Quadro, local: string | null): LinhaOs {
  const { agora } = q.x, hoje = diaDe(agora), velha = dataVelha(o, agora), sn = sinal(o, q), f = ficaPronta(o, q), semPeca = fase(o) === "orcar" || fase(o) === "remontar", s = slotDe(q, o.id), g = segura(o, q);
  const pl = q.pl.os.get(o.id) ?? {}, trava = s && q.x.travas?.[s.k], filtros: Filtro[] = [o.st === "congelada" ? "congeladas" : "todas"];
  const por = (c: boolean, x: Filtro) => { if (c && o.st !== "congelada") filtros.push(x); };
  por(sn === "espera", "espera"); por(sn === "folga", "folga"); por(velha, "velha"); por(o.st === "orcar", "orcar");
  por(paraSeparar(o), "separar"); por(o.st === "separar" && !semVer(o) && !completa(o), "peca"); por(o.st === "separar" && !o.limpa, "lavar"); por(prontaParaOficina(o), "prontas"); por(o.st === "oficina", "oficina"); por(o.st === "remontar", "remontar");
  const falta = dependePeca(o) && !semVer(o) ? faltam(o)[0] : undefined;
  return {
    id: o.id, n: o.n, maq: o.maq, cli: o.cli, local, sacola: o.sacola, sinal: sn, excecao: excecaoSabado(o, q), filtros, lavada: semPeca ? null : o.limpa, pecas: semPeca ? null : [naSacola(o), o.pecas.length],
    vem: o.saida ? vemTx(o, agora) : "", velha: velha ? { dias: atrasoDias(o, agora), era: ddmm(diaDoIso(o.saida!)), proposta: o.novaData ? dataTx(diaDoIso(o.novaData), null, hoje) : null } : null,
    pronta: textoPronta(o, q), prevista: Boolean(f?.prev), acao: acaoDe(o, q, s), situacao: situacaoCurta(o, q), segura: g,
    sit: falta ? `falta ${falta.nome.toLowerCase()}, ${falta.previsto ? `chega ${quando(falta.previsto, agora)}` : textoSit(falta).replace(/^falta, /, "")}` : s && !s.fazendo ? `${NOME_TIPO[s.t]} ${quando(s.s, agora)}` : g ? g.que.toLowerCase() : "",
    slot: s && !s.fazendo ? { k: s.k, q: s.q, dia: diaDe(s.s), texto: `${maiuscula(NOME_TIPO[s.t])} ${textoSlot(q, s)}`, preso: Boolean(s.preso), ate: s.preso && trava?.ate != null ? nomeDia(trava.ate, hoje) : null } : null,
    servicos: (["l", "o", "m", "r"] as Tipo[]).flatMap((t) => { const y = pl[t] ?? (t === "m" ? q.pj.os.get(o.id)?.m : undefined); return y ? [`${maiuscula(NOME_TIPO[t])}: ${pl[t] ? "" : "prevista "}${y.fazendo ? `agora, até ${hora(y.e)}` : quando(y.s, agora)}, ${nomeDe(q, y.q)}`] : []; }),
    porque: porqueDaOrdem(o, agora), inicio: s?.s ?? null,
    busca: semAcento([o.n, o.maq, o.cli, local ?? "", ...o.pecas.flatMap((p) => [p.nome, p.codigo])].join(" ")), ordem: (velha ? 3 : sn === "espera" ? 0 : sn === "folga" ? 1 : 2) * 1e9 + (o.saida ? diaDoIso(o.saida) * DIA + (o.minuto ?? FIM) : 9e8),
  };
}
/** As que venceram há mais de 5 dias, com a data que a oficina consegue. */
export type Vencida = { id: number; n: string; maq: string; cli: string; dias: number; sugerida: string | null; nota: string; semPrevisao: boolean; esperaPeca: boolean };
export function vencidas(q: Quadro): Vencida[] {
  return q.x.os.filter((o) => o.st !== "congelada" && dataVelha(o, q.x.agora) && !o.novaData).sort(porSaida).map((o) => {
    const d = sugerida(o, q), f = faltam(o).filter((p) => p.sit !== ""), sem = f.find((p) => p.previsto == null);
    return {
      id: o.id, n: o.n, maq: o.maq, cli: o.cli, dias: atrasoDias(o, q.x.agora), sugerida: d == null ? null : diaIso(d), semPrevisao: d == null, esperaPeca: dependePeca(o) && f.length > 0,
      nota: d == null ? (sem && !o.semPecaOk ? `falta ${sem.nome.toLowerCase()}, sem previsão de chegada` : o.st === "parada" ? "conserto parado" : "sem previsão") : f.length && !o.semPecaOk ? "conta com a peça que está a caminho" : semVer(o) ? "conta com as peças em estoque, ainda falta separar" : "",
    };
  });
}
/** Motivo de a data não servir. "" = serve. */
export function recusaData(v: Pick<Vencida, "sugerida" | "esperaPeca">, iso: string, x: Pick<Entrada, "agora" | "cal">): string {
  const d = diaDoIso(iso);
  if (Number.isNaN(d) || d < diaDe(x.agora)) return "essa data já passou";
  if (d > diaDe(x.agora) + 120) return "data longe demais";
  if (!lojaAbre(d, x.cal)) return "a loja não abre nesse dia";
  return v.esperaPeca && v.sugerida && iso < v.sugerida ? `a peça não chega a tempo, só a partir de ${ddmm(diaDoIso(v.sugerida))}` : "";
}

// ───────────── a linha do tempo ─────────────

export type Barra = { k: string; id: number; n: string; maq: string; t: Tipo; de: number; ate: number; fazendo: boolean; preso: boolean; sinal: Sinal; velha: boolean; dica: string };
export type DiaPessoa = {
  dia: number; cap: number; usado: number; pct: number; folga: boolean; falta: { texto: string; de: number; ate: number; chave: string } | null;
  /** Trabalhos que a pessoa pode receber nesse dia. */
  aceita: Tipo[]; barras: Barra[]; feitas: { n: string; t: Tipo; de: number; ate: number }[]; previstas: { id: number; n: string; maq: string; texto: string; sinal: Sinal; velha: boolean }[];
};
export type LinhaPessoa = { id: string; nome: string; auxiliar: boolean; dias: DiaPessoa[] };
export type FeitaHoje = { n: string; t: Tipo; q: string; de: number; ate: number };
export const DIAS_TELA = 6;
/** Os próximos dias em que a oficina trabalha (domingo fica fora). */
export function diasDaTela(agora: number): number[] {
  const l: number[] = [];
  for (let d = diaDe(agora); l.length < DIAS_TELA; d++) if (semana(d) !== 0) l.push(d);
  return l;
}
export function linhaDoTempo(q: Quadro, feitas: FeitaHoje[] = []): LinhaPessoa[] {
  const { x } = q, hoje = diaDe(x.agora), mapa = new Map(x.os.map((o) => [o.id, o])), dias = diasDaTela(x.agora);
  return x.equipe.map((p) => ({
    id: p.id, nome: p.nome, auxiliar: p.papel === "auxiliar",
    dias: dias.map((d): DiaPessoa => {
      const chave = `${p.id}|${diaIso(d)}`, f = x.cal.ausencias.get(chave), fora: [number, number] | null = f == null ? null : typeof f === "string" ? [INICIO, FIM] : [f[0], f[1]];
      const minhas = d === hoje ? feitas.filter((y) => y.q === p.id) : [], c = carga(q, p, d, minhas.reduce((s, y) => s + y.ate - y.de, 0));
      const marca = (o: Os) => ({ sinal: sinal(o, q), velha: dataVelha(o, x.agora) });
      return {
        dia: d, ...c, folga: !janelasCheias(p, d, x.cal).length, falta: fora && { texto: textoFalta(fora), de: fora[0], ate: fora[1], chave },
        aceita: (["o", "m", "l", "r"] as Tipo[]).filter((t) => !naoPode(x, p, t, d)),
        barras: (q.pl.por[p.id] ?? []).filter((s) => (s.fazendo ? hoje : diaDe(s.s)) === d).map((s) => {
          const o = mapa.get(s.id)!, m = marca(o);
          return { k: s.k, id: s.id, n: o.n, maq: o.maq, t: s.t, de: Math.max(INICIO, s.s - d * DIA), ate: Math.min(FIM, s.e - d * DIA), fazendo: s.fazendo, preso: Boolean(s.preso), ...m, dica: `${o.n} ${o.maq}, ${NOME_TIPO[s.t]} ${hora(s.s)} às ${hora(s.e)}, ${textoSaida(o, x.agora)}${m.sinal ? `. ${NOME_SINAL[m.sinal]}` : ""}` };
        }),
        feitas: minhas.map(({ n, t, de, ate }) => ({ n, t, de: Math.max(INICIO, de - d * DIA), ate: Math.min(FIM, ate - d * DIA) })).filter((y) => y.ate > y.de),
        previstas: (q.pj.por[p.id] ?? []).filter((s) => s.t === "m" && diaDe(s.s) === d && mapa.get(s.id)!.st === "separar").sort((a, b) => a.s - b.s)
          .map((s) => { const o = mapa.get(s.id)!; return { id: o.id, n: o.n, maq: o.maq, texto: dependePeca(o) ? (semVer(o) ? "falta separar" : "se a peça chegar") : hora(s.s), ...marca(o) }; }),
      };
    }),
  }));
}

/** Cadeados que não cabem mais, com o horário novo. */
export function cadeadosSoltos(q: Quadro): { k: string; id: number; n: string; era: string; ficou: string; urgente: boolean }[] {
  const travas: Travas = q.x.travas ?? {};
  return cadeados(q.x).suspensos.flatMap((k) => {
    const s = slotsDe(q).find((y) => y.k === k), o = q.x.os.find((y) => y.id === Number(k.slice(1)));
    return s && o ? [{ k, id: o.id, n: o.n, era: textoSlot(q, travas[k]), ficou: textoSlot(q, s), urgente: sinal(o, q) === "espera" }] : [];
  });
}

// ───────────── o que a pessoa pediu na tela ─────────────

/** O pedido da tela. O servidor refaz a conta com a programação do momento, também quando o gestor autoriza depois. */
export type Intencao =
  | { tipo: "frente"; id: number; sim: boolean } | { tipo: "lavar"; id: number } | { tipo: "hora"; k: string; q: string; s: number } | { tipo: "dia"; k: string; q: string; d: number }
  | { tipo: "fixar"; k: string } | { tipo: "soltar"; ks: string[] } | { tipo: "falta"; q: string; dia: string; de: number; ate: number } | { tipo: "desfalta"; chave: string }
  | { tipo: "volta"; m: Mudanca; titulo: string };
/** `sempre` = mostra o efeito mesmo sem prejuízo. `livre` = não precisa de autorização, só avisa o gestor. */
export type Montada = { m: Mudanca; k: string | null; id: number | null; titulo: string; sempre: boolean; livre: boolean; feito: (q2: Quadro) => string };
export function montar(q: Quadro, i: Intencao): Montada | string {
  const { x } = q, SAIU = "Este trabalho não está mais na programação. Atualize a tela.", num = (id: number) => x.os.find((o) => o.id === id)?.n, achou = (q2: Quadro, k: string | null) => slotsDe(q2).find((s) => s.k === k);
  const base = { sempre: false, livre: false }, nomeK = (k: string) => num(Number(k.slice(1))) ?? "";
  if (i.tipo === "frente") {
    const n = num(i.id);
    if (!n) return SAIU;
    const { m, k } = naFrente(q, i.id, i.sim);
    return { ...base, m, k, id: i.id, titulo: i.sim ? `Passar a OS ${n} na frente` : `OS ${n}: voltar à ordem normal`, sempre: i.sim && Boolean(k), feito: (q2) => { const s = achou(q2, k); return i.sim ? `OS ${n} ${s ? `na frente: ${textoSlot(q2, s)}.` : "passa na frente assim que puder começar."}` : `OS ${n} voltou à ordem normal.`; } };
  }
  if (i.tipo === "lavar") {
    const n = num(i.id), k = `l${i.id}`;
    return n ? { ...base, m: { lavar: { [i.id]: true } }, k, id: i.id, titulo: `Lavar a OS ${n} antes`, feito: (q2) => { const s = achou(q2, k); return `OS ${n}: lavagem ${s ? textoSlot(q2, s) : "primeiro"}.`; } } : SAIU;
  }
  if (i.tipo === "hora" || i.tipo === "dia") {
    const r = i.tipo === "hora" ? fixarEm(q, i.k, i.q, i.s) : fixarNoDia(q, i.k, i.q, i.d);
    return typeof r === "string" ? r : { ...base, m: r.m, k: i.k, id: Number(i.k.slice(1)), titulo: `Mudar a OS ${nomeK(i.k)} para ${textoSlot(q, r)}`, feito: () => `OS ${nomeK(i.k)}: ${textoSlot(q, r)}. Com cadeado até as 17h do dia.` };
  }
  if (i.tipo === "fixar") {
    const s = achou(q, i.k);
    return s && !s.fazendo ? { ...base, m: { travas: { [i.k]: { q: s.q, s: s.s, ate: null } } }, k: i.k, id: s.id, titulo: `Fixar a OS ${nomeK(i.k)}`, feito: () => `OS ${nomeK(i.k)} com cadeado: ${textoSlot(q, s)}. Vale até alguém soltar.` } : SAIU;
  }
  if (i.tipo === "soltar") {
    const ks = i.ks.filter((k) => x.travas?.[k]);
    if (!ks.length) return "Este cadeado já foi solto.";
    const um = ks.length === 1;
    return { ...base, m: { travas: Object.fromEntries(ks.map((k) => [k, null])) }, k: um ? ks[0] : null, id: um ? Number(ks[0].slice(1)) : null, titulo: um ? `Soltar a OS ${nomeK(ks[0])}` : `Soltar os ${ks.length} cadeados`, feito: () => (um ? `OS ${nomeK(ks[0])} solta. O sistema cuida do horário.` : `${ks.length} cadeados soltos.`) };
  }
  if (i.tipo === "falta" || i.tipo === "desfalta") {
    const [quem, dia] = i.tipo === "falta" ? [i.q, i.dia] : i.chave.split("|"), nome = quem === "loja" ? "Loja" : nomeDe(q, quem), chave = `${quem}|${dia}`;
    if (!nome) return "Escolha quem não vem.";
    const quandoE = nomeDia(diaDoIso(dia ?? ""), diaDe(x.agora));
    if (i.tipo === "desfalta") return { ...base, m: { faltas: { [chave]: null } }, k: null, id: null, titulo: `Desfazer a falta de ${nome}`, feito: () => `Falta de ${nome} desfeita, ${quandoE}.` };
    if (quem === "loja" && !diaTodo([i.de, i.ate])) return "Loja fechada vale para o dia todo.";
    if (diaDoIso(dia) === diaDe(x.agora) && i.ate <= x.agora - diaDe(x.agora) * DIA) return "Esse horário já passou.";
    return { ...base, m: { faltas: { [chave]: [i.de, i.ate] } }, k: null, id: null, titulo: quem === "loja" ? `Loja fechada ${quandoE}` : `${nome} ${textoFalta([i.de, i.ate])}, ${quandoE}`, livre: true, feito: () => `${quem === "loja" ? "Loja fechada" : `${nome} ${textoFalta([i.de, i.ate])}`}, ${quandoE}. O serviço foi redistribuído.` };
  }
  return { ...base, m: i.m, k: null, id: null, titulo: i.titulo, feito: () => `${i.titulo}: feito.` };
}
/** Confere o que veio da tela ou do banco. null = pedido inválido. */
export function lerIntencao(v: unknown, x: Entrada): Intencao | null {
  if (!v || typeof v !== "object") return null;
  const e = v as Record<string, unknown>, int = Number.isInteger, k = (y: unknown): y is string => typeof y === "string" && /^[omlr]\d{1,15}$/.test(y), txt = (y: unknown): y is string => typeof y === "string" && y.length <= 80;
  const vale = (m: Mudanca) => lerMudanca(m, x) !== null, hoje = diaDe(x.agora);
  switch (e.tipo) {
    case "frente": return int(e.id) && typeof e.sim === "boolean" ? { tipo: "frente", id: e.id as number, sim: e.sim } : null;
    case "lavar": return int(e.id) ? { tipo: "lavar", id: e.id as number } : null;
    case "hora": return k(e.k) && txt(e.q) && int(e.s) && Math.abs(diaDe(e.s as number) - hoje) <= 60 ? { tipo: "hora", k: e.k, q: e.q, s: e.s as number } : null;
    case "dia": return k(e.k) && txt(e.q) && int(e.d) && Math.abs((e.d as number) - hoje) <= 60 ? { tipo: "dia", k: e.k, q: e.q, d: e.d as number } : null;
    case "fixar": return k(e.k) ? { tipo: "fixar", k: e.k } : null;
    case "soltar": return Array.isArray(e.ks) && e.ks.length <= 300 && e.ks.every(k) ? { tipo: "soltar", ks: e.ks } : null;
    case "falta": return txt(e.q) && txt(e.dia) && vale({ faltas: { [`${e.q}|${e.dia}`]: [e.de as number, e.ate as number] } }) ? { tipo: "falta", q: e.q, dia: e.dia, de: e.de as number, ate: e.ate as number } : null;
    case "desfalta": return txt(e.chave) && vale({ faltas: { [e.chave]: null } }) ? { tipo: "desfalta", chave: e.chave } : null;
    case "volta": { const m = lerMudanca(e.m, x); return m && typeof e.titulo === "string" ? { tipo: "volta", m, titulo: e.titulo.slice(0, 200) } : null; }
    default: return null;
  }
}
