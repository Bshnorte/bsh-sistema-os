// O sistema conduz o PCP (gestor, 26/12/2026): lista da manhã com as mais críticas primeiro, "Faça agora" com uma
// tarefa por vez e a posição de separação e compra em horário certo. Regras fixas, sem custo de IA. Só contas.
// Teste: npm run teste:conducao
import { melhor, minutosDoPrazo, pronta, type ItemCompra, type Linha, type Regra } from "./compras.ts";
import {
  aguardaNoBling, dentroDoCorte, diaDe, diaIso, fimDe, hora, limite, lojaAbre, minutoManaus, porSaida, quando, semVer, sugerir, tempoMontar, textoSaida, util, vaiEsperar, vencida,
  type AcaoSugerida, type Calendario, type Os, type Quadro,
} from "./oficina.ts";
import { cadeadosSoltos, plural, textoFalta, vencidas } from "./programacao.ts";

const DIA = 1440;
/** Posição de separação e compra: 10h30, 13h30 e fim da tarde. Só pergunta o que o sistema não consegue ver. */
export const RODADAS = [630, 810, 960];
/** Sem resposta neste tempo, o gestor é avisado. */
export const ESPERA_RESPOSTA = 60;
/** A lista do dia sai às 7h30; depois das 9h não adianta mais mandar. */
export const MANHA = 450, MANHA_ATE = 540;

export type Passo = { chave: string; resposta: string; previsto: number | null; texto: string; em: number; quem: string };
export type LoteAberto = { id: number; situacao: "cotando" | "marcus" | "comprado" | "fim"; linhas: Linha[]; itens: ItemCompra[] };
export type Compras = { lotes: LoteAberto[]; regra: Regra };

/** A rodada de agora (minuto de início) ou null fora do horário. */
export function rodadaDe(agora: number, cal: Calendario): number | null {
  const d = diaDe(agora), m = agora - d * DIA;
  if (!util(d, cal) || m >= 1080) return null;
  const r = RODADAS.filter((x) => x <= m).at(-1);
  return r == null ? null : d * DIA + r;
}
export const proximaRodada = (agora: number): string => { const m = agora - diaDe(agora) * DIA, r = RODADAS.find((x) => x > m); return r ? `às ${hora(r)}` : "no próximo dia de trabalho"; };

/** A última resposta de cada pergunta. */
export function ultimas(passos: Passo[]): Map<string, Passo> {
  const m = new Map<string, Passo>();
  for (const p of passos) if (!m.has(p.chave) || m.get(p.chave)!.em <= p.em) m.set(p.chave, p);
  return m;
}
const minus = (t: string) => t.toLowerCase();
const nomes = (l: string[], max = 4) => { const u = [...new Set(l)]; return u.length > max ? `${u.slice(0, max).join(", ")} e mais ${u.length - max}` : u.length > 1 ? `${u.slice(0, -1).join(", ")} e ${u.at(-1)}` : u[0] ?? ""; };

/** Uma compra liberada, por fornecedor, com a previsão que vale: a dita pelo fornecedor ou a do prazo dele. */
export type Caminho = { chave: string; lote: number; fornecedor: string; previsto: number | null; itens: ItemCompra[]; desde: number };
export function aCaminho(c: Compras, u: Map<string, Passo>): Caminho[] {
  const m = new Map<string, Caminho>();
  for (const l of c.lotes) for (const i of l.itens) {
    if (i.situacao !== "comprada" || !i.fornecedor || i.hunterOs) continue;
    const chave = `via:${l.id}:${i.fornecedor}`, desde = i.decididoEm ? minutoManaus(i.decididoEm) : 0, min = minutosDoPrazo(i.prazo), ate = min == null || !desde ? null : desde + min;
    const x = m.get(chave);
    if (!x) { m.set(chave, { chave, lote: l.id, fornecedor: i.fornecedor, previsto: ate, itens: [i], desde }); continue; }
    x.itens.push(i);
    x.previsto = x.previsto == null || ate == null ? null : Math.max(x.previsto, ate);
  }
  for (const x of m.values()) {
    // Caiu em dia sem loja: chega na manhã do próximo dia em que ela abre.
    let d = x.previsto == null ? 0 : diaDe(x.previsto);
    if (x.previsto != null && !lojaAbre(d, c.regra.cal)) { while (!lojaAbre(d, c.regra.cal)) d++; x.previsto = d * DIA + 540; }
    x.previsto = u.get(x.chave)?.previsto ?? x.previsto;
  }
  return [...m.values()];
}

/**
 * Põe em cada peça comprada a hora em que ela deve chegar: é o que segura a previsão da montagem.
 * Compra em partes: enquanto falta comprar o resto não há previsão; com tudo comprado, vale a parte que chega por último.
 */
export function porPrevisao(q: Quadro, c: Compras, passos: Passo[]): void {
  const os = new Map(q.x.os.map((o) => [o.id, o])), vistas = new Set<string>();
  for (const via of aCaminho(c, ultimas(passos))) for (const i of via.itens) {
    const p = i.os == null ? undefined : os.get(i.os)?.pecas.find((y) => y.chave === i.chave), k = `${i.os}|${i.chave}`;
    if (!p || p.sit !== "comprada") continue;
    p.previsto = !vistas.has(k) ? via.previsto : p.previsto == null || via.previsto == null ? null : Math.max(p.previsto, via.previsto);
    vistas.add(k);
  }
}

export type Resposta = "terminei" | "agora" | "respondeu" | "esperando" | "semfalar" | "chegou" | "confirma" | "hoje" | "amanha" | "dia";
export type Pergunta = { chave: string; tipo: "sep" | "cot" | "via"; titulo: string; texto: string; ids: number[]; lote: number | null; opcoes: [Resposta, string][] };
const daOs = (i: ItemCompra[]) => { const n = i.map((x) => x.n).filter((x): x is string => Boolean(x)); return n.length ? ` (OS ${nomes(n)})` : " (estoque)"; };

/** O que ainda não tem resposta desde o começo da rodada `desde`. */
export function perguntas(q: Quadro, c: Compras, passos: Passo[], desde: number): Pergunta[] {
  const u = ultimas(passos), { agora } = q.x, l: Pergunta[] = [], aberta = (k: string) => (u.get(k)?.em ?? -1) < desde;
  for (const o of q.x.os.filter((x) => x.st === "separar" && !x.semPecaOk && x.sacola != null && semVer(x) > 0 && semVer(x) < x.pecas.length).sort(porSaida)) {
    const k = `sep:${o.id}`;
    if (aberta(k)) l.push({ chave: k, tipo: "sep", ids: [o.id], lote: null, titulo: `Separação da ${o.n}`, texto: `Você começou e ${semVer(o) === 1 ? "falta 1 peça" : `faltam ${semVer(o)} peças`}. Como está?`, opcoes: [["terminei", "Abrir e terminar"], ["agora", "Termino agora"]] });
  }
  for (const x of c.lotes.filter((y) => y.situacao === "cotando")) {
    const por = new Map<string, { em: number; itens: ItemCompra[] }>();
    for (const li of x.linhas) for (const co of li.cotacoes) if (co.marcado && co.enviado && !co.respondido) {
      const p = por.get(co.fornecedor) ?? { em: Infinity, itens: [] };
      p.em = Math.min(p.em, co.enviadoEm ? minutoManaus(co.enviadoEm) : 0);
      p.itens.push(...li.itens);
      por.set(co.fornecedor, p);
    }
    for (const [f, p] of por) {
      const k = `cot:${x.id}:${f}`;
      if (p.em >= desde || !aberta(k)) continue;
      l.push({ chave: k, tipo: "cot", ids: p.itens.flatMap((i) => (i.os == null ? [] : [i.os])), lote: x.id, titulo: `Preço na ${f}`, texto: `Pedido ${p.em ? quando(p.em, agora) : "antes"}: ${nomes(p.itens.map((i) => minus(i.nome)), 3)}${daOs(p.itens)}. Já respondeu?`, opcoes: [["respondeu", "Respondeu, lançar preço"], ["esperando", "Ainda esperando"], ["semfalar", "Não consegui falar"]] });
    }
  }
  for (const x of aCaminho(c, u)) {
    if (x.desde >= desde || !aberta(x.chave)) continue;
    // Prometida para outro dia e já confirmada: não precisa perguntar de novo hoje.
    if (x.previsto != null && diaDe(x.previsto) > diaDe(agora) && ["confirma", "amanha", "dia"].includes(u.get(x.chave)?.resposta ?? "")) continue;
    l.push({
      chave: x.chave, tipo: "via", ids: x.itens.flatMap((i) => (i.os == null ? [] : [i.os])), lote: x.lote, titulo: `A caminho: ${x.fornecedor}`,
      texto: `${nomes(x.itens.map((i) => minus(i.nome)), 3)}${daOs(x.itens)}. ${x.previsto == null ? "Sem previsão de chegada." : x.previsto <= agora ? `Era para chegar ${quando(x.previsto, agora)}.` : `Prometida para ${quando(x.previsto, agora)}.`}`,
      opcoes: [["chegou", "Chegou"], ...(x.previsto != null && x.previsto > agora ? [["confirma", "Confirmou"]] as [Resposta, string][] : []), ["hoje", "Hoje à tarde"], ["amanha", "Amanhã cedo"], ["dia", "Outro dia"], ["semfalar", "Não consegui falar"]],
    });
  }
  return l;
}

/** OS que deixam de ficar prontas a tempo se as peças chegarem em `t`, e entre elas as que fazem o cliente esperar. */
export function efeitoDaChegada(q: Quadro, itens: ItemCompra[], t: number): { atrasa: Os[]; espera: Os[] } {
  const os = [...new Set(itens.map((i) => i.os))].flatMap((id) => q.x.os.find((o) => o.id === id) ?? []).filter((o) => !vencida(o, q.x.agora));
  const fim = (o: Os) => t + tempoMontar(o.porte, q.x.regras);
  return { atrasa: os.filter((o) => { const lim = limite(o, q.x.cal); return lim != null && fim(o) > lim; }), espera: os.filter((o) => vaiEsperar(o, fim(o), diaDe(q.x.agora))) };
}

export type Abre = { tipo: "separar"; ids: number[] } | { tipo: "ir"; href: string } | { tipo: "comprar"; ids: number[] } | { tipo: "acao"; acao: AcaoSugerida; id: number; n: string; lote: number | null };
export type Tarefa = { chave: string; titulo: string; porque: string; botao: string; /** 0 = cliente esperando, 1 = precisa ficar pronta hoje, 2 = depois. */ grupo: 0 | 1 | 2; abre: Abre; itens: { n: string; texto: string }[] };
export const GRUPOS_DO_DIA = ["Cliente esperando", "Precisa ficar pronta hoje", "Com mais folga"];

/** O que o PCP faz, na ordem. O que ele deixou para depois vai para o fim. */
export function tarefas(q: Quadro, c: Compras, passos: Passo[], avisadas: ReadonlySet<number>): Tarefa[] {
  const { agora, cal, os } = q.x, hoje = diaDe(agora), u = ultimas(passos), porId = new Map(os.map((o) => [o.id, o]));
  const l: (Tarefa & { s: number; r: number })[] = [];
  const velha = (o: Os) => vencida(o, agora);
  const grupo = (o: Os): 0 | 1 | 2 => velha(o) ? 2 : vaiEsperar(o, fimDe(q.pj, o.id) ?? fimDe(q.pl, o.id), hoje) ? 0 : (limite(o, cal) ?? Infinity) < (hoje + 1) * DIA ? 1 : 2;
  /** A tarefa vale pela OS mais apertada dela. */
  const por = (ids: Os[], r: number, t: Omit<Tarefa, "grupo" | "itens"> & { itens?: Tarefa["itens"] }) => {
    const g = ids.length ? Math.min(...ids.map(grupo)) as 0 | 1 | 2 : 2;
    l.push({ itens: [], ...t, grupo: g, r, s: Math.min(Number.MAX_SAFE_INTEGER, ...ids.map((o) => (velha(o) ? 9e15 : limite(o, cal) ?? 9e15))) });
  };
  const dasOs = (i: ItemCompra[]) => [...new Set(i.map((x) => x.os))].flatMap((id) => (id == null ? [] : porId.get(id) ?? [])).sort(porSaida);
  const vem = (o: Os) => (velha(o) ? `a data da ${o.n} já venceu` : o.saida ? `a ${o.n} ${textoSaida(o, agora)}` : `a ${o.n} está sem data`);
  const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

  // ── separação ──
  const sep = os.filter((o) => o.st === "separar" && !o.esperaLavar && semVer(o) > 0 && !aguardaNoBling(o) && o.saida).sort((a, b) => Number(velha(a)) - Number(velha(b)) || porSaida(a, b));
  const perto = sep.filter((o) => !velha(o) && dentroDoCorte(o, q.x)), leva = (perto.length ? perto : sep.filter((o) => !velha(o)).slice(0, 5)).slice(0, 30);
  if (leva.length) por(leva, 3, {
    chave: "separar", titulo: leva.length === 1 ? `Separar as peças da ${leva[0].n}` : `Separar as peças de ${leva.length} OS`, porque: `${leva.length > 1 ? `Começar pela que sai primeiro: ` : ""}${leva.length > 1 ? vem(leva[0]) : cap(vem(leva[0]))}${perto.length ? "" : ". Nenhuma tem pressa: adianta os próximos dias"}.`, botao: "Separar", abre: { tipo: "separar", ids: leva.map((o) => o.id) },
    itens: leva.map((o) => ({ n: o.n, texto: `${o.maq}, ${plural(semVer(o), "peça", "peças")}, ${textoSaida(o, agora)}` })),
  });

  // ── compra ──
  const soltas = os.filter((o) => ["separar", "oficina", "parada"].includes(o.st) && !o.semPecaOk && !velha(o) && dentroDoCorte(o, q.x) && o.pecas.some((p) => p.sit === "falta")).sort(porSaida);
  if (soltas.length) {
    const p = soltas.flatMap((o) => o.pecas.filter((x) => x.sit === "falta"));
    por(soltas, 0, { chave: "comprar", titulo: `Comprar ${p.length === 1 ? minus(p[0].nome) : plural(p.length, "peça", "peças")} para ${soltas.length === 1 ? `a ${soltas[0].n}` : `${soltas.length} OS`}`, porque: `${cap(vem(soltas[0]))}.`, botao: "Pôr na compra", abre: { tipo: "comprar", ids: soltas.map((o) => o.id) }, itens: soltas.map((o) => ({ n: o.n, texto: o.pecas.filter((x) => x.sit === "falta").map((x) => x.nome).join(", ") })) });
  }
  for (const x of c.lotes.filter((y) => y.situacao === "cotando" && y.linhas.some((z) => !z.estoque))) {
    const linhas = x.linhas.filter((z) => !z.estoque), href = `/pcp/compra?lote=${x.id}`;
    // Pode seguir: ninguém foi consultado ainda, ou todos os consultados disseram que não têm.
    const pedir = linhas.filter((z) => !pronta(z, c.regra) && !z.cotacoes.some((y) => y.marcado && y.enviado && !(y.respondido && y.naoTem)));
    if (pedir.length) {
      const d = dasOs(pedir.flatMap((z) => z.itens));
      por(d, 0, { chave: `pedir:${x.id}`, titulo: `Pedir preço: ${pedir.length === 1 ? minus(pedir[0].nome) : plural(pedir.length, "peça", "peças")}, lote ${x.id}`, porque: d.length ? `${cap(vem(d[0]))}.` : "", botao: "Abrir o lote", abre: { tipo: "ir", href }, itens: pedir.map((z) => ({ n: z.codigo, texto: `${z.nome}${daOs(z.itens)}` })) });
    } else if (linhas.every((z) => pronta(z, c.regra))) {
      const d = dasOs(linhas.flatMap((z) => z.itens));
      por(d, 1, { chave: `aprovar:${x.id}`, titulo: `Mandar o lote ${x.id} para o Marcus aprovar`, porque: `Todos os preços chegaram.${d.length ? ` ${cap(vem(d[0]))}.` : ""}`, botao: "Abrir o lote", abre: { tipo: "ir", href } });
    }
    const escolher = linhas.filter((z) => !pronta(z, c.regra) && melhor(z, c.regra)?.fornecedor === "Internet");
    if (escolher.length) por(dasOs(escolher.flatMap((z) => z.itens)), 2, { chave: `aceite:${x.id}`, titulo: `Pedir o aceite do cliente: ${nomes(escolher.map((z) => minus(z.nome)))}`, porque: "Só tem na internet e o prazo é maior.", botao: "Abrir o lote", abre: { tipo: "ir", href } });
  }
  for (const x of aCaminho(c, u).filter((y) => y.previsto != null && y.previsto <= agora)) {
    const d = dasOs(x.itens);
    por(d, 0, { chave: `receber:${x.lote}:${x.fornecedor}`, titulo: `Conferir se chegou: ${x.fornecedor}, ${plural(x.itens.length, "peça", "peças")}`, porque: `Era para chegar ${quando(x.previsto!, agora)}.${d.length ? ` ${cap(vem(d[0]))}.` : ""}`, botao: "Receber", abre: { tipo: "ir", href: `/pcp/compra?lote=${x.lote}` }, itens: x.itens.map((i) => ({ n: i.n ?? "estoque", texto: i.nome })) });
  }

  // ── o que a sugestão já sabia ──
  const TITULO: Partial<Record<AcaoSugerida, (n: string) => string>> = {
    mandar: (n) => `Mandar a ${n} para a oficina`, resolver: (n) => `Resolver o conserto parado da ${n}`, avisar: (n) => `Avisar o consultor: a ${n} não fica pronta no prazo`,
    separar: (n) => `Conferir o que chegou para a ${n}`, lembrar: (n) => `Lembrar o Marcus de aprovar a compra da ${n}`, liberar: (n) => `Liberar a ${n} para começar sem a peça`,
  };
  for (const s of sugerir(q, avisadas)) {
    const o = porId.get(s.id)!;
    if (!TITULO[s.acao] || velha(o) || (s.acao === "separar" && !aguardaNoBling(o))) continue;
    por([o], s.acao === "avisar" ? 1 : 2, { chave: `${s.acao}:${s.id}`, titulo: TITULO[s.acao]!(s.n), porque: `${o.maq}, ${o.cli}. ${cap(vem(o))}.`, botao: s.botao, abre: { tipo: "acao", acao: s.acao, id: s.id, n: s.n, lote: s.lote } });
  }

  // ── data vencida e cadeado ──
  const velhas = vencidas(q);
  if (velhas.some((v) => v.sugerida)) por([], 3, { chave: "datas", titulo: `Escolher nova data para ${velhas.length} OS`, porque: `${velhas.length === 1 ? "Venceu" : "Venceram"} há mais de 5 dias. A data que a oficina consegue já vem preenchida: o consultor combina com o cliente.`, botao: "Escolher as datas", abre: { tipo: "ir", href: "/pcp/programacao?abrir=datas" } });
  for (const c of cadeadosSoltos(q)) por([porId.get(c.id)!], 2, { chave: `cadeado:${c.k}`, titulo: `Conferir a ${c.n}: o horário fixado não cabe mais`, porque: `Era ${c.era}. Ficou ${c.ficou}.`, botao: "Ver na Programação", abre: { tipo: "ir", href: "/pcp/programacao" } });

  const adiada = (k: string) => { const p = u.get(k); return p?.resposta === "depois" && diaDe(p.em) === hoje ? p.em : 0; };
  return l.sort((a, b) => adiada(a.chave) - adiada(b.chave) || a.grupo - b.grupo || a.s - b.s || a.r - b.r)
    .map((t): Tarefa => ({ chave: t.chave, titulo: t.titulo, porque: t.porque, botao: t.botao, grupo: t.grupo, abre: t.abre, itens: t.itens }));
}

/** Na chegada, as cobranças da posição também são tarefas: vão depois das que dependem só do PCP, no mesmo grupo. */
export function listaDoDia(t: Tarefa[], p: Pergunta[], q: Quadro): Pick<Tarefa, "titulo" | "porque" | "grupo">[] {
  const g = (ids: number[]) => Math.min(2, ...ids.map((id) => { const o = q.x.os.find((x) => x.id === id); return !o || vencida(o, q.x.agora) ? 2 : vaiEsperar(o, fimDe(q.pj, id), diaDe(q.x.agora)) ? 0 : (limite(o, q.x.cal) ?? Infinity) < (diaDe(q.x.agora) + 1) * DIA ? 1 : 2; })) as 0 | 1 | 2;
  const cobrar = p.filter((x) => !t.some((y) => (x.tipo === "via" && y.chave === `receber${x.chave.slice(3)}`) || (x.tipo === "sep" && y.abre.tipo === "separar" && y.abre.ids.includes(x.ids[0]))))
    .map((x) => ({ titulo: x.tipo === "sep" ? `Terminar a separação${x.titulo.slice(9)}` : x.tipo === "cot" ? `Cobrar o preço${x.titulo.slice(5)}` : `Cobrar a entrega: ${x.titulo.slice(11)}`, porque: x.texto.replace(/ (Já respondeu|Como está)\?$/, ""), grupo: g(x.ids) }));
  return [...t.map((x) => (x.abre.tipo === "separar" && x.itens.length > 1 ? { ...x, porque: `${x.porque} São: ${nomes(x.itens.map((i) => i.n), 12)}.` } : x)), ...cobrar].map((x, i) => ({ x, i })).sort((a, b) => a.x.grupo - b.x.grupo || a.i - b.i).map(({ x }) => ({ titulo: x.titulo, porque: x.porque, grupo: x.grupo }));
}
/** Por onde cada um da oficina começa. */
export function equipeHoje(q: Quadro): string[] {
  const hoje = diaDe(q.x.agora);
  return q.x.equipe.map((p) => {
    const s = (q.pl.por[p.id] ?? [])[0], o = s && q.x.os.find((x) => x.id === s.id);
    const f = q.x.cal.ausencias.get(`${p.id}|${diaIso(hoje)}`), parte = f != null && typeof f !== "string" ? ` (${textoFalta(f)})` : "";
    return f != null && !parte ? `${p.nome} não vem hoje` : s && o && diaDe(s.s) === hoje ? `${p.nome} começa pela ${o.n}, ${o.maq}${parte}` : `${p.nome} está sem serviço para hoje`;
  });
}
export function textoManha(nome: string, l: ReturnType<typeof listaDoDia>): string {
  if (!l.length) return `Bom dia, ${nome}. Nenhuma tarefa pendente agora. A próxima aparece sozinha no Painel de OS.`;
  const linhas = [`Bom dia, ${nome}. ${l.length === 1 ? "Sua tarefa" : `Suas ${l.length} tarefas`} de hoje, a mais crítica primeiro:`];
  let g = -1;
  for (const [i, x] of l.entries()) {
    const nova = [...(x.grupo !== g ? [`${GRUPOS_DO_DIA[x.grupo]}:`] : []), `${i + 1}. ${x.titulo}`];
    if ([...linhas, ...nova].join("\n").length > 900) { linhas.push(`E mais ${l.length - i} no Painel de OS.`); break; }
    linhas.push(...nova);
    g = x.grupo;
  }
  return linhas.join("\n");
}
/** Números da posição para o gestor. */
export function resumoPosicao(q: Quadro): [string, number][] {
  const sep = q.x.os.filter((o) => o.st === "separar" && !o.semPecaOk && !o.esperaLavar), n = (s: string[]) => q.x.os.filter((o) => ["separar", "oficina", "parada"].includes(o.st)).flatMap((o) => o.pecas).filter((p) => s.includes(p.sit)).length;
  return [["OS a separar", sep.filter((o) => semVer(o) > 0).length], ["Peças a comprar", n(["falta"])], ["Em cotação ou aprovação", n(["cotando", "marcus"])], ["Peças a caminho", n(["comprada"])]];
}
