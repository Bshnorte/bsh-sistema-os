// Visão do setor da oficina (gestor, 25/12/2026, protótipo V3): horas por processo, calendário,
// críticas e indicadores. Só contas: sem banco e sem tela, para testar.
import {
  completa, critica, daTempo, ddmm, diaDe, diaDoIso, diaIso, duracao, esperaRemontar, janelas, limite, MOTIVO_COM_PECA, NOME_TIPO, salvaNoSabado, semana, tempoDe, textoSaida, util,
  type Calendario, type Os, type Pessoa, type Plano, type Quadro, type Slot, type Tipo,
} from "./oficina.ts";

export const PROCESSOS: readonly Tipo[] = ["l", "o", "m", "r"];
export const NOME_PROCESSO: Record<Tipo, { nome: string; feitas: string }> = {
  l: { nome: "Lavagem", feitas: "Lavadas" }, o: { nome: "Orçamento", feitas: "Orçamentos" }, m: { nome: "Montagem", feitas: "Consertadas" }, r: { nome: "Remontagem", feitas: "Remontadas" },
};
const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const mesDe = (d: number): string => MESES[Number(diaIso(d).slice(5, 7)) - 1];
/** "Terça, 9 de março". */
export const diaPorExtenso = (d: number): string => `${DIAS[semana(d)]}, ${Number(diaIso(d).slice(8, 10))} de ${mesDe(d)}`;
/** Segunda-feira da semana do dia. */
export const segundaDe = (d: number): number => d - ((semana(d) + 6) % 7);

const minutos = (p: Pessoa, d: number, cal: Calendario, t?: Tipo) => janelas(p, d, cal, t).reduce((s, [a, b]) => s + b - a, 0);
/**
 * Horas de cada processo no dia (gestor, 25/12): orçamento 4h, montagem 12h40 (dois técnicos), lavagem 5h e
 * remontagem 3h20. Sábado, só o Gabriel: montagem 3h10, lavagem 2h30 e remontagem 1h30. Quem falta sai da conta.
 */
export function horasDoProcesso(t: Tipo, d: number, equipe: Pessoa[], cal: Calendario): number {
  const tec = equipe.filter((p) => p.papel === "tecnico").reduce((s, p) => s + minutos(p, d, cal), 0), aux = equipe.filter((p) => p.papel === "auxiliar");
  if (t === "o") return Math.min(240, tec);
  if (t === "m") return Math.max(0, tec - 240) + aux.reduce((s, p) => s + minutos(p, d, cal, "m"), 0);
  const total = aux.reduce((s, p) => s + minutos(p, d, cal, "l"), 0), lavagem = Math.round(total * (semana(d) === 6 ? 0.625 : 0.6));
  return t === "l" ? lavagem : total - lavagem;
}
export type Ocupacao = { min: number; cap: number; pct: number };
export const ocupacao = (min: number, cap: number): Ocupacao => ({ min, cap, pct: cap ? Math.round((min / cap) * 100) : min ? 100 : 0 });

/** Trabalho terminado, pelo registro do sistema ou pela troca de situação no Bling. */
export type Feito = { t: Tipo; id: number; n: string; maq: string; fim: number; quem: string | null; min: number };
/** O que tinha hora para ficar pronto. `porPeca`: a máquina não chegou à montagem a tempo, é do PCP. */
export type Prometido = { t: Tipo; id: number; lim: number; fim: number | null; saida: string | null; porPeca: boolean };

// ───────────── calendário ─────────────

export type Bloco = { k: string; t: Tipo; id: number; n: string; maq: string; q: string; s: number; e: number; min: number; fazendo: boolean; critica: string; excecao: boolean };
export type Quadradinho = Ocupacao & { qtd: number; criticas: number };
export type DiaSetor = { dia: number; iso: string; titulo: string; proc: Record<Tipo, Quadradinho>; blocos: Bloco[]; feitos: Feito[]; avisos: string[]; trabalha: string[] };

/** Orçamento terminado aqui, mas ainda Em aberto no Bling, não volta para a agenda. */
const chaveFeito = (f: Pick<Feito, "t" | "id">) => `${f.t}${f.id}`;

export function diasDoSetor(q: Quadro, plano: Plano, feitos: Feito[], de: number, ate: number): DiaSetor[] {
  const { x } = q, hoje = diaDe(x.agora), mapa = new Map(x.os.map((o) => [o.id, o]));
  const orcados = new Set(feitos.filter((f) => f.t === "o" && diaDe(f.fim) >= hoje - 7).map(chaveFeito));
  const slots = Object.values(plano.por).flat().filter((s) => !orcados.has(s.k));
  const l: DiaSetor[] = [];
  for (let d = de; d <= ate; d++) {
    if (semana(d) === 0) continue;
    const doDia = slots.filter((s) => (s.fazendo ? hoje : diaDe(s.s)) === d), prontos = feitos.filter((f) => diaDe(f.fim) === d).sort((a, b) => a.fim - b.fim);
    const blocos = doDia.map((s): Bloco => {
      const o = mapa.get(s.id)!, cr = s.t === "o" ? "" : critica(o, q);
      return { k: s.k, t: s.t, id: s.id, n: o.n, maq: o.maq, q: s.q, s: s.s, e: s.e, min: tempoDe(s.t, o, x.regras), fazendo: s.fazendo, critica: cr, excecao: s.t === "m" && salvaNoSabado(o.saida, s.e) && s.e > (limite(o, x.cal) ?? Infinity) };
    });
    const proc = Object.fromEntries(PROCESSOS.map((t) => {
      const b = blocos.filter((y) => y.t === t), f = prontos.filter((y) => y.t === t);
      return [t, { ...ocupacao([...b, ...f].reduce((s, y) => s + y.min, 0), horasDoProcesso(t, d, x.equipe, x.cal)), qtd: b.length + f.length, criticas: b.filter((y) => y.critica).length }];
    })) as DiaSetor["proc"];
    const avisos = d < hoje ? [] : PROCESSOS.filter((t) => proc[t].min > proc[t].cap).map((t) => `${NOME_PROCESSO[t].nome} passa ${duracao(proc[t].min - proc[t].cap)} das horas do dia.`);
    // Tinha de ficar pronta neste dia e a programação só termina depois.
    const naoCabe = d < hoje ? [] : slots.filter((s) => (s.t === "m" || s.t === "r") && diaDe(limite(mapa.get(s.id)!, x.cal) ?? -1) === d && !daTempo(mapa.get(s.id)!, s.e, x.cal));
    if (naoCabe.length) avisos.push(`Não cabe: ${naoCabe.map((s) => `OS ${mapa.get(s.id)!.n} (${NOME_TIPO[s.t]})`).join(", ")}. Precisa mudar de dia ou de pessoa.`);
    l.push({ dia: d, iso: diaIso(d), titulo: diaPorExtenso(d), proc, blocos, feitos: prontos, avisos, trabalha: x.equipe.filter((p) => janelas(p, d, x.cal).length).map((p) => p.id) });
  }
  return l;
}

// ───────────── críticas ─────────────

/** Dias úteis inteiros desde a entrada: entrou segunda, na terça é 1. */
export function uteisDesde(entrada: string | null, agora: number, cal: Calendario): number {
  if (!entrada) return 0;
  let n = 0;
  for (let d = diaDoIso(entrada) + 1; d <= diaDe(agora) && n < 400; d++) if (util(d, cal)) n++;
  return n;
}
export type ItemCritico = { k: string; t: Tipo; id: number; n: string; maq: string; nivel: "critica" | "atencao"; motivo: string; quem: string; s: number };
const plural = (n: number) => `${n} ${n === 1 ? "dia útil" : "dias úteis"}`;

/**
 * O que precisa do coordenador agora. Falta de peça é do PCP e não entra: OS esperando peça, montagem com
 * peça a caminho e conserto pausado por causa de peça.
 */
export function criticasDoSetor(q: Quadro, feitos: Feito[] = []): ItemCritico[] {
  const { agora, cal, equipe } = q.x, nome = (id?: string) => equipe.find((p) => p.id === id)?.nome ?? "";
  const orcados = new Set(feitos.filter((f) => f.t === "o" && diaDe(f.fim) >= diaDe(agora) - 7).map((f) => f.id));
  const l: ItemCritico[] = [];
  for (const o of q.x.os) {
    const pl = q.pl.os.get(o.id);
    const por = (t: Tipo, nivel: ItemCritico["nivel"], motivo: string, s?: Slot) => l.push({ k: `${t}${o.id}`, t, id: o.id, n: o.n, maq: o.maq, nivel, motivo, quem: nome(s?.q), s: s?.s ?? 0 });
    if (o.st === "orcar") {
      const n = uteisDesde(o.entrada, agora, cal);
      if (pl?.o?.fazendo || orcados.has(o.id) || n < 1) continue;
      if (n >= 2) por("o", "critica", `Orçamento parado há ${plural(n)}`, pl?.o); else por("o", "atencao", "Parado há 1 dia útil, vira crítico no próximo", pl?.o);
      continue;
    }
    const cr = critica(o, q), saida = textoSaida(o, agora);
    if (o.st === "parada") {
      if (o.parou && MOTIVO_COM_PECA.has(o.parou.motivo)) continue;
      const passou = (limite(o, cal) ?? Infinity) <= agora;
      por("m", passou ? "critica" : "atencao", `Pausada${o.parou ? ` por ${o.parou.quem || "técnico"}: ${o.parou.texto || o.parou.motivo.toLowerCase()}` : ""}${passou ? `. ${saida[0].toUpperCase()}${saida.slice(1)}` : ""}`);
      continue;
    }
    if (o.st === "separar") {
      // Só é da oficina quando a peça já está resolvida e falta lavar.
      if (o.limpa || !(o.esperaLavar || completa(o) || o.semPecaOk)) continue;
      if (cr) por("l", "critica", `Ainda suja: ${cr}, ${saida}`, pl?.l);
      continue;
    }
    if (o.st === "oficina") {
      if (o.pecas.some((p) => p.sit !== "ok" && p.sit !== "")) continue;
      if (cr) por("m", "critica", `${cr[0].toUpperCase()}${cr.slice(1)}, ${saida}`, pl?.m);
      else if (pl?.m && salvaNoSabado(o.saida, pl.m.e) && pl.m.e > (limite(o, cal) ?? Infinity)) por("m", "atencao", `Exceção: não coube até sexta e ficou para o sábado, ${saida}`, pl.m);
      continue;
    }
    if (o.st === "remontar" && !esperaRemontar(o, agora) && cr) por("r", "critica", `${cr[0].toUpperCase()}${cr.slice(1)}, ${saida}`, pl?.r);
  }
  const antigas = new Map(q.x.os.map((o) => [o.id, o.entrada ?? ""]));
  return l.sort((a, b) => Number(a.nivel === "atencao") - Number(b.nivel === "atencao") || Number(a.t === "o") - Number(b.t === "o") || a.s - b.s || antigas.get(a.id)!.localeCompare(antigas.get(b.id)!));
}

// ───────────── indicadores ─────────────

export type MudancaData = { antes: string | null; depois: string | null; em: number };
/**
 * A data combinada no começo, mesmo que alguém remarque depois. Vale a que estava na OS um dia depois de
 * ela entrar na fase (tempo de o comercial acertar a data posta pelo robô); sem data ainda, a primeira posta.
 */
export function dataOriginal(atual: string | null, mudancas: MudancaData[], desde: number | null): string | null {
  const boa = (v: string | null) => (v && !v.startsWith("0000") ? v.slice(0, 10) : null), l = [...mudancas].sort((a, b) => a.em - b.em);
  if (!l.length) return boa(atual);
  const corte = desde == null ? -Infinity : desde + 1440, antes = l.filter((m) => m.em <= corte), depois = l.filter((m) => m.em > corte);
  const valia = antes.length ? boa(antes.at(-1)!.depois) : boa(l[0].antes);
  return valia ?? depois.map((m) => boa(m.depois)).find(Boolean) ?? boa(atual);
}
/** Orçamento: 2 dias úteis depois da entrada, até 17h. */
export function limiteOrcamento(entrada: string | null, cal: Calendario): number | null {
  if (!entrada) return null;
  let d = diaDoIso(entrada);
  for (let n = 0, i = 0; n < 2 && i < 60; i++) if (util(++d, cal)) n++;
  return d * 1440 + 1020;
}

export type Indicador = { t: Tipo; n: number; devidas: number; noPrazo: number; porPeca: number; ocup: Ocupacao };
/**
 * Indicadores do período. Agenda: do que tinha de ficar pronto, quanto ficou no prazo; atraso por peça fica
 * fora da conta. Ocupação: tempo previsto dividido pelas horas, só dos dias com registro (`desde`).
 */
export function indicadores(q: Quadro, feitos: Feito[], prometidos: Prometido[], dias: DiaSetor[], de: number, ate: number, desde: Record<Tipo, number | null>): Indicador[] {
  const { agora } = q.x, hoje = diaDe(agora), soHoje = de === hoje && ate === hoje, dentro = (m: number) => diaDe(m) >= de && diaDe(m) <= ate;
  return PROCESSOS.map((t) => {
    const devia = prometidos.filter((p) => p.t === t && dentro(p.lim) && (soHoje || p.lim <= agora || p.fim != null));
    const certo = (p: Prometido) => p.fim != null && (p.fim <= p.lim || (t !== "o" && t !== "l" && salvaNoSabado(p.saida, p.fim)));
    const porPeca = devia.filter((p) => !certo(p) && p.porPeca).length;
    const l = dias.filter((d) => d.dia >= de && d.dia <= ate && desde[t] != null && d.dia >= desde[t]!);
    return { t, n: feitos.filter((f) => f.t === t && dentro(f.fim)).length, devidas: devia.length - porPeca, noPrazo: devia.filter(certo).length, porPeca, ocup: ocupacao(l.reduce((s, d) => s + d.proc[t].min, 0), l.reduce((s, d) => s + d.proc[t].cap, 0)) };
  });
}

export type Periodo = { tipo: "dia" | "semana" | "mes" | "ano" | "escolhido"; de: number; ate: number; texto: string };
/** Lê o período do endereço da tela. Data errada ou futura volta para o dia de hoje. */
export function lerPeriodo(p: { p?: string; de?: string; ate?: string }, hoje: number): Periodo {
  const iso = diaIso(hoje), dma = (d: number) => `${ddmm(d)}/${diaIso(d).slice(0, 4)}`, ok = (v?: string): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "") && !Number.isNaN(Date.parse(v!));
  if (p.p === "semana") { const s = segundaDe(hoje); return { tipo: "semana", de: s, ate: s + 5, texto: `Semana, ${ddmm(s)} a ${ddmm(s + 5)}` }; }
  if (p.p === "mes") return { tipo: "mes", de: diaDoIso(`${iso.slice(0, 7)}-01`), ate: hoje, texto: `Mês, ${mesDe(hoje)} até agora` };
  if (p.p === "ano") return { tipo: "ano", de: diaDoIso(`${iso.slice(0, 4)}-01-01`), ate: hoje, texto: `Ano, ${iso.slice(0, 4)} até agora` };
  if (ok(p.de) && ok(p.ate)) {
    const de = Math.max(diaDoIso(p.de), hoje - 730), ate = Math.min(diaDoIso(p.ate), hoje);
    if (de <= ate) return { tipo: "escolhido", de, ate, texto: `${dma(de)} a ${dma(ate)}` };
  }
  return { tipo: "dia", de: hoje, ate: hoje, texto: `Hoje, ${diaPorExtenso(hoje).toLowerCase()}` };
}

// ───────────── remontagem: a data do cliente ─────────────

/** Dia em que a oficina remonta para o cliente buscar em `dia`: o último com horas de remontagem até o limite. Segunda = sexta. */
export function diaDeRemontar(dia: number, equipe: Pessoa[], cal: Calendario): number | null {
  const lim = diaDe(limite({ saida: diaIso(dia) }, cal)!);
  for (let d = lim; d > lim - 15; d--) if (horasDoProcesso("r", d, equipe, cal) > 0) return d;
  return null;
}
export type OpcaoDia = { iso: string; titulo: string; remonta: string; antes: number; depois: number; cheio: boolean };
/** Dias em que o cliente pode buscar, com a ocupação da remontagem antes e depois desta máquina. */
export function opcoesDeBusca(q: Quadro, o: Pick<Os, "id" | "porte" | "demolidor">, quantos = 12): OpcaoDia[] {
  const { x } = q, hoje = diaDe(x.agora), l: OpcaoDia[] = [];
  const carga = new Map<number, number>();
  for (const y of x.os) {
    if (y.id === o.id || y.st !== "remontar" || esperaRemontar(y, x.agora) || !y.saida) continue;
    const d = Math.max(diaDeRemontar(diaDoIso(y.saida), x.equipe, x.cal) ?? hoje, hoje);
    carga.set(d, (carga.get(d) ?? 0) + tempoDe("r", y, x.regras));
  }
  const min = tempoDe("r", o, x.regras);
  for (let d = hoje + 1; l.length < quantos && d < hoje + 45; d++) {
    if (semana(d) === 0 || x.cal.feriados.has(diaIso(d)) || x.cal.ausencias.has(`loja|${diaIso(d)}`)) continue;
    const r = diaDeRemontar(d, x.equipe, x.cal);
    // No próprio dia, só se ainda dá tempo antes das 17h.
    if (r == null || r < hoje || (r === hoje && x.agora + min > hoje * 1440 + 1020)) continue;
    const cap = horasDoProcesso("r", r, x.equipe, x.cal), ja = carga.get(r) ?? 0;
    l.push({ iso: diaIso(d), titulo: diaPorExtenso(d), remonta: diaPorExtenso(r), antes: ocupacao(ja, cap).pct, depois: ocupacao(ja + min, cap).pct, cheio: ja + min > cap });
  }
  return l;
}
