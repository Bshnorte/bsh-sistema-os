// Venda nova e prazo mudado (gestor, 26/12/2026: "a IA tem que ficar muito atenta para ir reprogramando tudo e
// informando o que está havendo"). O que cabe entra sozinho na programação. O que faria um cliente esperar não
// mexe nas outras OS: espera a decisão do gestor. Só contas, sem banco.
// Teste: node --experimental-strip-types testes/chegadas.mts
import {
  dataNaFila, ddmm, diaDe, diaDoIso, filaDaSituacao, primeiraSaida, programar, quando, semana, textoSaida,
  type Entrada, type Os, type Plano, type Quadro,
} from "./oficina.ts";

/** A máquina precisa estar pronta 2 horas antes de o cliente chegar (gestor, 26/12). */
export const FOLGA_MIN = 120;
/** Sem hora marcada, conta como se o cliente viesse na abertura da loja; se é hoje, ele pode vir até ela fechar. */
const ABRE = 480, FECHA = 1020, DIA = 1440;
/** Depois disto, sem decisão, a OS entra na fila comum com a data do Bling. */
export const DIAS_DECIDIR = 3;
const MAX_CHEGADAS = 8;

export function clienteVem(o: Pick<Os, "saida" | "dataFila" | "minuto">, hoje?: number): number | null {
  const d = dataNaFila(o);
  return d ? diaDoIso(d) * DIA + (o.minuto ?? (diaDoIso(d) === hoje ? FECHA : ABRE)) : null;
}
export const vaiEsperar = (o: Pick<Os, "saida" | "dataFila" | "minuto">, fim: number | null | undefined, hoje?: number): boolean => {
  const vem = clienteVem(o, hoje);
  return vem != null && fim != null && fim > vem - FOLGA_MIN;
};
/** Quando a máquina fica pronta (montagem ou remontagem). */
export const fimDe = (p: Plano, id: number): number | null => { const s = p.os.get(id); return s?.m?.e ?? s?.r?.e ?? null; };

export type Chegada = {
  /** Quando ficaria pronta se passasse a valer agora. */
  fim: number | null;
  /** O próprio cliente dela esperaria. */
  propria: boolean;
  /** Clientes de outras OS que passariam a esperar. */
  esperam: { id: number; n: string }[];
  /** Primeiro dia em que ela sai sem ninguém esperar. */
  dia: number;
};
const recente = (o: Os, agoraMs: number) => Boolean(o.mudou) && agoraMs - Date.parse(o.mudou!.em) < DIAS_DECIDIR * 86400_000;
const esperando = (x: Entrada, p: Plano) => new Set(x.os.filter((o) => vaiEsperar(o, fimDe(p, o.id), diaDe(x.agora))).map((o) => o.id));

/** Olha uma a uma, por ordem de chegada, as vendas e datas novas ainda sem decisão. Devolve as OS já com a data que vale na conta. */
export function receberChegadas(x: Entrada, agoraMs: number): { os: Os[]; chegadas: Map<number, Chegada> } {
  const chegadas = new Map<number, Chegada>(), ocupadas = new Set(x.emCurso.map((c) => c.id));
  const novas = x.os.filter((o) => o.dataFila === undefined && o.saida && !o.prazoDecidido && !ocupadas.has(o.id) && (o.st === "separar" || o.st === "oficina") && recente(o, agoraMs))
    .sort((a, b) => a.mudou!.em.localeCompare(b.mudou!.em) || a.id - b.id).slice(-MAX_CHEGADAS);
  if (!novas.length) return { os: x.os, chegadas };
  const hoje = diaDe(x.agora), alvo = new Set(novas.map((o) => o.id));
  let atual: Entrada = { ...x, prever: true, os: x.os.map((o) => (alvo.has(o.id) ? { ...o, dataFila: null } : o)) };
  let plano = programar(atual), antes = esperando(atual, plano);
  for (const o of novas) {
    const com: Entrada = { ...atual, os: atual.os.map((y) => (y.id === o.id ? o : y)) }, p = programar(com), depois = esperando(com, p), fim = fimDe(p, o.id);
    const propria = vaiEsperar(o, fim, hoje), esperam = [...depois].filter((id) => id !== o.id && !antes.has(id)).map((id) => ({ id, n: x.os.find((y) => y.id === id)!.n }));
    if (!propria && !esperam.length) { atual = com; plano = p; antes = depois; continue; }
    chegadas.set(o.id, { fim, propria, esperam, dia: primeiraSaida(fimDe(plano, o.id) ?? x.agora, x.cal) });
  }
  const espera = new Set(chegadas.keys());
  return { os: x.os.map((o) => (espera.has(o.id) ? { ...o, dataFila: null } : o)), chegadas };
}

// ───────────── o que mudou ─────────────

export type Evento = { id: number; tipo: "venda" | "data" | "pecas" | "saiu"; em: string; antes: string | null; depois: string | null };

/** Situação do Bling que vira novidade: venda aprovada, ou OS que saiu da programação sem ser concluída. */
export function eventoDaSituacao(antes: string | null, depois: string | null): "venda" | "saiu" | null {
  const a = filaDaSituacao(antes), d = filaDaSituacao(depois);
  if (d === "aprovada") return a === "aprovada" || a === "oficina" ? null : "venda";
  if (a !== "aprovada" && a !== "oficina") return null;
  if (d === "oficina") return null;
  return d === "impedida" || d === "remontar" || d === "orcar" || /n[ãa]o aprovad|recus|sucata|cancel|or[çc]ad|aguardando (aprov|consultor)|negocia/i.test(depois ?? "") ? "saiu" : null;
}

/** O livro de mudanças guarda "código xQtd R$valor; ...". Aqui o valor nunca aparece. */
export function lerPecasDoLivro(t: string | null): Map<string, number> {
  const m = new Map<string, number>();
  for (const i of (t ?? "").split("; ")) {
    const r = i.match(/^(.*) x([\d.]+) R\$/);
    if (r) { const k = r[1].trim() || "peça sem código"; m.set(k, (m.get(k) ?? 0) + Number(r[2])); }
  }
  return m;
}
/** "" = só o valor mudou. */
export function pecasQueMudaram(antes: string | null, depois: string | null): string {
  const a = lerPecasDoLivro(antes), d = lerPecasDoLivro(depois), n = (q: number) => String(q).replace(".", ",");
  const entrou = [...d].filter(([k]) => !a.has(k)).map(([k, q]) => `${k} (${n(q)})`), saiu = [...a.keys()].filter((k) => !d.has(k));
  const outra = [...d].filter(([k, q]) => a.has(k) && a.get(k) !== q).map(([k, q]) => `${k} de ${n(a.get(k)!)} para ${n(q)}`);
  const corta = (l: string[]) => (l.length > 4 ? `${l.slice(0, 4).join(", ")} e mais ${l.length - 4}` : l.join(", "));
  return [entrou.length ? `entrou ${corta(entrou)}` : "", saiu.length ? `saiu ${corta(saiu)}` : "", outra.length ? `mudou ${corta(outra)}` : ""].filter(Boolean).join("; ");
}

const SEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const dataCurta = (iso: string | null) => (iso && !iso.startsWith("0000") ? `${SEM[semana(diaDoIso(iso))]} ${ddmm(diaDoIso(iso))}` : "sem data");
export type Novidade = { chave: string; id: number; n: string; em: string; texto: string; efeito: string; tom: "" | "o" | "a" | "r" };

/** Quantas outras OS mudaram de horário por causa desta. */
function ajustadas(q: Quadro, o: Os): number {
  const antes = programar({ ...q.x, prever: true, os: o.mudou?.tipo === "venda" ? q.x.os.filter((y) => y.id !== o.id) : q.x.os.map((y) => (y.id === o.id ? { ...y, dataFila: o.mudou?.de ?? null } : y)) });
  const era = new Map(Object.values(antes.por).flat().map((s) => [s.k, `${s.q}${s.s}`]));
  return new Set(Object.values(q.pj.por).flat().filter((s) => s.id !== o.id && era.has(s.k) && era.get(s.k) !== `${s.q}${s.s}`).map((s) => s.id)).size;
}

/** As novidades em frase, a mais nova primeiro. Só a última de cada tipo por OS. */
export function escreverNovidades(eventos: Evento[], q: Quadro, chegadas: ReadonlyMap<number, Chegada>, info: ReadonlyMap<number, { n: string; maq: string; cli: string; quem: string }>): Novidade[] {
  const { agora } = q.x, mapa = new Map(q.x.os.map((o) => [o.id, o])), vistas = new Set<string>(), l: Novidade[] = [];
  let contas = 0;
  // Várias mudanças de data seguidas viram uma: da primeira para a última.
  const primeira = new Map<string, Evento>();
  const ordem = [...eventos].sort((a, b) => b.em.localeCompare(a.em));
  for (const e of ordem) primeira.set(`${e.tipo}${e.id}`, e);
  for (const e of ordem) {
    const k = `${e.tipo}${e.id}`, i = info.get(e.id), o = mapa.get(e.id);
    if (vistas.has(k) || !i) continue;
    vistas.add(k);
    if (e.tipo !== "saiu" && !o) continue; // já saiu da programação
    const maq = `OS ${i.n}, ${i.maq}`, por = (texto: string, efeito: string, tom: Novidade["tom"]) => l.push({ chave: k, id: e.id, n: i.n, em: e.em, texto, efeito, tom });
    if (e.tipo === "saiu") {
      if (o && (o.st === "separar" || o.st === "oficina" || o.st === "parada")) continue; // já voltou
      por(`${maq}: saiu da programação. No Bling está em "${(e.depois ?? "").trim()}".`, "O horário dela ficou livre para as outras.", "");
      continue;
    }
    if (e.tipo === "pecas") {
      const m = pecasQueMudaram(primeira.get(k)!.antes, e.depois);
      if (m && o!.st !== "orcar") por(`${maq}: mudaram as peças. ${m[0].toUpperCase()}${m.slice(1)}.`, o!.sacola != null ? `Confira a sacola S${o!.sacola}.` : "A separação já usa a lista nova.", o!.sacola != null ? "a" : "");
      continue;
    }
    if (e.tipo === "data") {
      const de = primeira.get(k)!.antes;
      if (vistas.has(`venda${e.id}`) || dataCurta(de) === dataCurta(o!.saida)) continue;
      if (o!.st !== "separar" && o!.st !== "oficina" && o!.st !== "remontar" && o!.st !== "parada") continue;
    }
    const abre = e.tipo === "venda" ? `${i.quem ? `${i.quem} aprovou uma venda` : "Venda nova"}: ${maq}, ${i.cli}, ${o!.saida ? textoSaida(o!, agora).replace("sai ", "para ") : "sem data"}.`
      : `${maq}: a data mudou de ${dataCurta(primeira.get(k)!.antes)} para ${dataCurta(o!.saida)}.`;
    const c = chegadas.get(e.id), fim = fimDe(q.pj, e.id) ?? fimDe(q.pl, e.id);
    if (c) { por(abre, `${motivoChegada(c, agora)} Não mexi nas outras. O Marcus decide.`, "r"); continue; }
    if (!o!.saida) { por(abre, "Sem data ela fica no fim da fila. O consultor já foi avisado.", "a"); continue; }
    if (o!.dataFila) { por(abre, `O consultor combina ${dataCurta(o!.dataFila)} com o cliente.`, "a"); continue; }
    const n = contas++ < 4 && o!.mudou ? ajustadas(q, o!) : 0;
    const espera = vaiEsperar(o!, fim, diaDe(agora));
    por(abre, `${fim != null ? `Fica pronta ${quando(fim, agora)}.` : ""}${espera ? " O cliente vai esperar." : ""}${n ? ` ${n === 1 ? "Outra OS mudou" : `Outras ${n} OS mudaram`} de horário, sem cliente esperando a mais.` : ""}`.trim(), espera ? "r" : "o");
  }
  return l;
}
/** Por que a chegada precisa de decisão. */
export function motivoChegada(c: Chegada, agora: number): string {
  const outros = c.esperam.length ? `${c.esperam.length === 1 ? "o cliente da OS" : "os clientes das OS"} ${c.esperam.map((e) => e.n).join(", ")} ${c.esperam.length === 1 ? "passa" : "passam"} a esperar` : "";
  const dela = c.propria ? `Nesse prazo ela só fica pronta ${c.fim != null ? quando(c.fim, agora) : "depois"}` : "";
  return dela ? `${dela}${outros ? `, e ${outros}` : ""}.` : `Para cumprir, ${outros}.`;
}
