// O que as telas da Oficina e do PCP mostram de cada OS, já em texto. Só contas, sem banco.
import { porqueDaOrdem } from "./programacao.ts";
import { podeCongelar, riscoDoGelo, textoAte } from "./congelamento.ts";
import {
  aguardaNoBling, completa, critica, diaDe, diaDoIso, dentroDoCorte, faltam, fugiuDoPrazo, minutoManaus, naSacola, nivel, paraSeparar, podeLiberarSacola, prontaParaOficina, quando, semVer, situacao, situacaoDaPeca, textoParcial, textoSaida, travas,
  type Nivel, type Os, type Quadro, type Tom,
} from "./oficina.ts";

export type PecaVista = { chave: string; codigo: string; nome: string; qtd: number; texto: string; tom: "ok" | "falta" | "caminho" | "" };
export type OsVista = {
  id: number; n: string; bling: string; maq: string; cli: string; marca: string; saida: string; dia: number | null; hora: string; st: Os["st"]; critica: string; nivel: Nivel;
  lavagem: string; trabalho: { rotulo: "Montagem" | "Remontagem"; texto: string; prevista: boolean };
  obs: number; sacola: number | null; sacolaVazia: boolean; naSacola: number; total: number; limpa: boolean; completa: boolean; sit: { texto: string; tom: Tom; detalhe?: string };
  acao: "mandar" | "resolver" | "separar" | "continuar" | "conferir" | null; aSeparar: boolean; semData: boolean; corte: boolean; temCompra: boolean; travas: string[];
  prioridade: boolean; semPecaOk: boolean; esperaLavar: boolean; pecas: PecaVista[]; parou: Os["parou"]; grupos: Grupo[];
  /** Orçamento: o cliente espera na loja, e o porquê da ordem. */
  naLoja: boolean; porque: string;
  /** Dá para ligar a chave "Congelada". */
  congela: boolean; gelo: { ate: string | null; volta: string; motivo: string; por: string; em: string; risco: string } | null;
};
export const GRUPOS = [
  ["todas", "Todas"], ["separar", "A separar"], ["peca", "Esperando peça"], ["lavar", "Falta lavar"], ["prontas", "Prontas para a oficina"],
  ["montagem", "Montagem programada"], ["paradas", "Pausada"], ["remontar", "Remontar"], ["impedidas", "Impedida"], ["congeladas", "Congeladas"], ["criticas", "Críticas"],
] as const;
export type Grupo = (typeof GRUPOS)[number][0];

export function verOs(o: Os, q: Quadro): OsVista {
  const { agora } = q.x, pl = q.pl.os.get(o.id), pj = q.pj.os.get(o.id);
  const nome = (id: string) => q.x.equipe.find((p) => p.id === id)?.nome ?? "";
  const cr = critica(o, q), aberta = o.st === "separar" && !o.esperaLavar, aSeparar = aberta && semVer(o) > 0;
  const comQuem = (s: { s: number; q: string }) => `${quando(s.s, agora)}, ${nome(s.q)}`;
  const montagem = pl?.m ? comQuem(pl.m) : o.st === "parada" ? "parada" : pj?.m ? `prevista ${quando(pj.m.s, agora)}` : "–";
  // Congelada sai de todas as listas de trabalho e fica só na dela.
  const grupos: Grupo[] = [o.st === "congelada" ? "congeladas" : "todas"];
  // Pode estar nas duas listas: a separar (o que ninguém conferiu) e esperando peça.
  // Sacola gerada e não completa, ou "Aguardando componentes" no Bling (mesmo sem sacola) = esperando peça.
  const aprovada = aberta && /^aprovad/i.test(o.bling.trim()), semSacola = aSeparar && o.sacola == null && !aguardaNoBling(o);
  if (paraSeparar(o)) grupos.push("separar");
  if (aberta && !completa(o) && !semSacola) grupos.push("peca");
  if (o.st === "separar" && !o.limpa) grupos.push("lavar");
  if (prontaParaOficina(o)) grupos.push("prontas");
  if (o.st === "oficina") grupos.push("montagem");
  if (o.st === "parada") grupos.push("paradas");
  if (o.st === "remontar") grupos.push("remontar");
  if (o.st === "impedida") grupos.push("impedidas");
  if (fugiuDoPrazo(o, q)) grupos.push("criticas");
  return {
    id: o.id, n: o.n, bling: o.bling, maq: o.maq, cli: o.cli, marca: o.marca, saida: textoSaida(o, agora), dia: o.saida ? diaDoIso(o.saida) : null,
    hora: o.minuto == null ? "" : `${Math.floor(o.minuto / 60)}:${String(o.minuto % 60).padStart(2, "0")}`,
    st: o.st, critica: cr, nivel: nivel(o, q),
    lavagem: o.st === "remontar" ? "não precisa" : o.limpa ? "feita ✓" : pl?.l ? (pl.l.fazendo ? "lavando agora" : quando(pl.l.s, agora)) : "–",
    trabalho: o.st === "remontar" ? { rotulo: "Remontagem", texto: pl?.r ? comQuem(pl.r) : "–", prevista: false } : { rotulo: "Montagem", texto: montagem, prevista: !pl?.m },
    obs: o.obs, sacola: o.sacola, sacolaVazia: podeLiberarSacola(o), naSacola: naSacola(o), total: o.pecas.length, limpa: o.limpa, completa: completa(o), sit: situacao(o, q),
    acao: aSeparar ? (aguardaNoBling(o) ? "conferir" : o.sacola == null ? "separar" : "continuar") : prontaParaOficina(o) ? "mandar" : o.st === "parada" ? "resolver" : null,
    aSeparar, semData: aprovada && !o.saida, corte: dentroDoCorte(o, q.x), temCompra: aberta && faltam(o).some((p) => p.sit === "falta"), travas: o.st === "separar" ? travas(o, q) : [],
    prioridade: o.prioridade, semPecaOk: o.semPecaOk, esperaLavar: o.esperaLavar, parou: o.parou, grupos,
    naLoja: o.orc?.nivel === 0, porque: porqueDaOrdem(o, agora), congela: podeCongelar(o.st), gelo: o.gelo && o.st === "congelada" ? { ate: o.gelo.ate, volta: textoAte(o.gelo.ate, agora), motivo: o.gelo.motivo, por: o.gelo.por, em: quando(minutoManaus(o.gelo.em), agora), risco: riscoDoGelo(o, o.gelo, q.x) } : null,
    pecas: o.pecas.map((p) => ({
      chave: p.chave, codigo: p.usado || p.codigo, nome: p.nome, qtd: p.qtd,
      texto: p.sit === "ok" ? (p.origem ?? "Estoque") : `${textoParcial(p)}${situacaoDaPeca(p, agora)}`,
      tom: p.sit === "ok" ? "ok" : p.sit === "comprada" ? "caminho" : p.sit ? "falta" : "",
    })),
  };
}
// Filtro pela situação do Bling (gestor, 26/12/2026: só as situações que já estão no painel), junto com os botões.
const ORDEM_BLING = [/^aprovad/, /picking/, /^aguardando componente/, /^aguardando/, /^consertar/, /andamento/, /^montar/, /^impedid/];
/** "Aprovada " e "aprovada" são a mesma situação. */
export const chaveBling = (nome: string) => nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
/** As situações que existem nas OS do painel, na ordem do trabalho. */
export function situacoesDoBling(linhas: Pick<OsVista, "bling">[]): { chave: string; nome: string }[] {
  const m = new Map<string, string>();
  for (const l of linhas) { const k = chaveBling(l.bling); if (k && !m.has(k)) m.set(k, l.bling.trim().replace(/^./, (c) => c.toUpperCase())); }
  const pos = (k: string) => { const i = ORDEM_BLING.findIndex((re) => re.test(k)); return i < 0 ? ORDEM_BLING.length : i; };
  return [...m].map(([chave, nome]) => ({ chave, nome })).sort((a, b) => pos(a.chave) - pos(b.chave) || a.nome.localeCompare(b.nome, "pt-BR"));
}
/** Orçamento e o que já terminou não entram no painel do PCP. */
export const noPainel = (o: Os) => o.st !== "orcar" && o.st !== "pronta";
/** Dá para abrir a sacola e imprimir o picking: OS aprovada, com peça lançada e ainda não mandada (gestor, 25/12: toda aprovada gera picking). */
export const temPicking = (o: Pick<OsVista, "st" | "esperaLavar" | "total">) => o.st === "separar" && !o.esperaLavar && o.total > 0;
export const hojeDe = (q: Quadro) => diaDe(q.x.agora);
