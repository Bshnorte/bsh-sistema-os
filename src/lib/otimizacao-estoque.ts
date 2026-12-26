import { lerLocal, ROTA } from "./rota-estoque.ts";

// Otimização de estoque (gestor, 26/12/2026): mapa de calor por pote, histórico por mês e trocas de lugar
// sugeridas. Tudo aqui é conta em cima do que foi lido; nada muda no Bling.

/** código, nome, localização no Bling, saldo */
export type PecaLida = [string, string, string, number];
export type Arrumacao = [primeiro: number, ultimo: number, porFileira: number];
export type Giro = {
  pecas: PecaLida[]; saidas: [string, string, number][]; mudancas: [string, string, string][]; arrumacao: Record<string, Arrumacao>;
  primeiraFoto: string | null; ultimaFoto: string | null; produtos: number; semLer: number;
};

/** Potes da esquerda para a direita de quem olha de frente; a fileira seguinte vai por cima. Nos escaninhos (L) o 1 fica em cima e as fileiras descem. */
export const ARRUMACAO_PADRAO: Record<string, Arrumacao> = {
  G1: [1, 48, 16], G2: [49, 91, 16], G3: [92, 138, 16], H1: [1, 30, 15], H2: [31, 60, 15], H3: [61, 90, 15], H4: [91, 120, 15], H5: [1, 30, 15],
  P1: [1, 24, 12], P2: [25, 48, 12], P3: [49, 72, 12], P4: [73, 96, 12], P5: [97, 120, 12], L: [1, 65, 10],
};
/** Prateleiras com potes numerados, na ordem em que aparecem para corrigir. */
export const PRATELEIRAS = [..."GH"].flatMap((e) => [1, 2, 3, 4, 5, 6, 7].map((p) => `${e}${p}`)).concat(["P1", "P2", "P3", "P4", "P5", "L"]);
export const nomePrateleira = (k: string) => (k === "L" ? "Escaninhos" : `${k[0] === "P" ? "PRAT" : k[0]} ${k[1]}`);

export function lerArrumacao(prateleira: string, v: number[]): Arrumacao | null {
  const [a, z, q] = v;
  return PRATELEIRAS.includes(prateleira) && v.length === 3 && v.every(Number.isInteger) && a >= 1 && a <= 999 && z >= a && z - a < 150 && q >= 1 && q <= 30 ? [a, z, q] : null;
}

/** Um lugar do estoque: pote ("48"), caixa ("x1") ou o que fica solto na prateleira ("0"). */
export type Lugar = { chave: string; prateleira: string; num: string; pecas: { codigo: string; nome: string; saldo: number; saiu: number }[]; comSaldo: number; saiu: number };

/** Prateleira e número do lugar no desenho. Null = fora do mapa. */
export function lugarNoMapa(local: string): { prateleira: string; num: string } | null {
  const l = lerLocal(local);
  if (!l) return null;
  const id = ROTA[l.parada].id;
  if (id === "LOC") return { prateleira: "L", num: String(l.numero) };
  return { prateleira: `${id === "PRAT" ? "P" : id}${l.prateleira}`, num: l.tipo === 2 || !l.numero ? "0" : `${l.tipo === 1 ? "x" : ""}${l.numero}` };
}
export function nomeLugar(prateleira: string, num: string): string {
  if (prateleira === "L") return `LOC ${num}`;
  const b = `${prateleira[0] === "P" ? "PRAT " : prateleira[0]}${prateleira[1]}`;
  return num === "0" ? (/[GH]/.test(b[0]) ? `${b} (soltas)` : b) : num[0] === "x" ? `${b} CX${num.slice(1)}` : `${b} PT${num}`;
}

export const somarMes = (mes: string, n: number) => { const [a, m] = mes.split("-").map(Number), t = a * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
export const nomeMes = (mes: string) => `${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(mes.slice(5)) - 1]}/${mes.slice(0, 4)}`;

/** Onde a peça ficava no fim do mês: desfaz as mudanças vistas depois dele. */
function localNoMes(g: Giro): (codigo: string, local: string, mes: string) => string {
  const m = new Map<string, [string, string][]>();
  for (const [c, de, mes] of g.mudancas) m.set(c, [...(m.get(c) ?? []), [de, mes]]);
  return (codigo, local, mes) => m.get(codigo)?.find(([, quando]) => quando > mes)?.[0] ?? local;
}

/** Soma por lugar nos meses pedidos. Com um mês só, usa o lugar que a peça tinha na época. */
export function montarLugares(g: Giro, meses: string[]): Map<string, Lugar> {
  const dentro = new Set(meses), saiu = new Map<string, number>(), antigo = meses.length === 1 ? localNoMes(g) : null;
  for (const [c, m, q] of g.saidas) if (dentro.has(m)) saiu.set(c, (saiu.get(c) ?? 0) + q);
  const r = new Map<string, Lugar>();
  for (const [codigo, nome, local, saldo] of g.pecas) {
    const x = lugarNoMapa(antigo ? antigo(codigo, local, meses[0]) : local);
    if (!x) continue;
    const chave = `${x.prateleira}.${x.num}`, l = r.get(chave) ?? { chave, ...x, pecas: [], comSaldo: 0, saiu: 0 }, q = saiu.get(codigo) ?? 0;
    l.pecas.push({ codigo, nome, saldo, saiu: q });
    l.saiu += q;
    if (saldo > 0) l.comSaldo++;
    r.set(chave, l);
  }
  for (const l of r.values()) l.pecas.sort((a, b) => b.saiu - a.saiu || b.saldo - a.saldo);
  return r;
}

/** Limites das cores, do que mais sai ao que menos sai, pelo tamanho do período. */
export const faixas = (meses: number): number[] => (meses >= 9 ? [100, 40, 15, 1] : meses >= 3 ? [30, 12, 5, 1] : [12, 5, 2, 1]);
export const faixa = (v: number, f: number[]) => { const i = f.findIndex((x) => v >= x); return i < 0 ? 4 : i; };

const pote = (l: Lugar) => /^[1-9]\d*$/.test(l.num);
/** O número é de outra prateleira: pode ser erro de digitação no Bling. */
export function foraDaSequencia(l: Pick<Lugar, "prateleira" | "num">, a: Record<string, Arrumacao>): boolean {
  const s = a[l.prateleira];
  return Boolean(s) && /^[1-9]\d*$/.test(l.num) && (Number(l.num) < s[0] || Number(l.num) > s[1]);
}

/** Pote que sai muito e está embaixo ou no alto, com um da mesma estante na altura da mão que quase não sai. */
export function trocasSugeridas(lugares: Map<string, Lugar>, a: Record<string, Arrumacao>, f: number[]): { de: Lugar; para: Lugar }[] {
  const l = [...lugares.values()].filter((x) => pote(x) && !foraDaSequencia(x, a)), r: { de: Lugar; para: Lugar }[] = [];
  for (const e of "GH") {
    const quentes = l.filter((x) => x.prateleira[0] === e && "1267".includes(x.prateleira[1]) && x.saiu >= f[1]).sort((x, y) => y.saiu - x.saiu);
    const frios = l.filter((x) => x.prateleira[0] === e && "345".includes(x.prateleira[1])).sort((x, y) => x.saiu - y.saiu || x.comSaldo - y.comSaldo);
    quentes.forEach((de, i) => { const para = frios[i]; if (para && para.saiu * 4 <= de.saiu) r.push({ de, para }); });
  }
  return r.sort((x, y) => y.de.saiu - x.de.saiu);
}

/** Perto da porta (G, H, E e escaninhos) e, nas estantes, na altura da mão (prateleiras 3 a 5). */
export const boaPosicao = (prateleira: string) => prateleira === "L" || /^[GHE][345]$/.test(prateleira);

/** Histórico: unidades do mês e quanto delas saiu de lugar bom. Mês sem leitura não aparece. */
export function historico(g: Giro): { mes: string; saiu: number; boas: number }[] {
  const local = new Map(g.pecas.map((p) => [p[0], p[2]])), noMes = localNoMes(g), r = new Map<string, { mes: string; saiu: number; boas: number }>();
  for (const [c, mes, q] of g.saidas) {
    const x = lugarNoMapa(noMes(c, local.get(c) ?? "", mes));
    if (!x) continue;
    const m = r.get(mes) ?? { mes, saiu: 0, boas: 0 };
    m.saiu += q;
    if (boaPosicao(x.prateleira)) m.boas += q;
    r.set(mes, m);
  }
  return [...r.values()].sort((a, b) => a.mes.localeCompare(b.mes));
}

/**
 * Tabela copiada da tela do Bling: "Saldos em Estoque" (posições) ou "Maior Circulação" só com Saídas.
 * As duas têm as colunas Código, Produto, Localização e Quantidade; a ordem vem do título.
 */
export function lerRelatorio(texto: string): { linhas: { codigo: string; local: string; quantidade: number }[]; tipo: "saldos" | "saidas" } | null {
  const l = texto.split(/\r?\n/).map((x) => x.split("\t").map((c) => c.trim()));
  const i = l.findIndex((c) => c.includes("Código") && c.some((x) => x.startsWith("Quantidade")) && c.includes("Localização"));
  if (i < 0) return null;
  const col = (n: string) => l[i].findIndex((x) => x.startsWith(n)), [cod, pro, loc, qtd] = ["Código", "Produto", "Localização", "Quantidade"].map(col);
  const vistas = new Set<string>(), linhas = [];
  for (const c of l.slice(i + 1)) {
    const quantidade = Number((c[qtd] ?? "").replace(/\./g, "").replace(",", ".")), k = `${c[cod]}\t${c[pro]}`;
    if (c.length < l[i].length || !c[cod] || c[qtd] === "" || !Number.isFinite(quantidade) || vistas.has(k)) continue;
    vistas.add(k);
    linhas.push({ codigo: c[cod], local: c[loc], quantidade });
  }
  return { linhas, tipo: l[i].some((x) => x.startsWith("Unidade")) ? "saldos" : "saidas" };
}
