// Peça guardada em sacola de OS (gestor, 26/12/2026): toda tela que mostra estoque diz quanto está livre e em
// qual sacola está o resto. Livre = saldo do Bling menos o que está separado e ainda não teve baixa.

import { numero, saiuSemUsar } from "./oficina.ts";

export type Reserva = {
  /** null = a peça já foi entregue na oficina. */
  sacola: number | null;
  n: string; maq: string; saida: string | null; qtd: number; origem: string;
  /** A peça ainda está dentro do saldo do Bling: desconta do livre. */
  conta: boolean;
  /** Peça comprada: o que falta para ela entrar no saldo. undefined = compra de antes deste controle. */
  entrada?: "nota" | "falta" | "feita";
};
export type Reservas = Record<string, Reserva[]>;

/** Do conserto em diante o Bling já deu baixa. Quem saiu sem usar volta a contar, até o PCP desfazer a sacola. */
export const noSaldo = (situacao: string, origem: string): boolean =>
  !origem.startsWith("Hunter") && (saiuSemUsar(situacao) || !/consertar|andamento|conclu|finaliz|entreg|faturad/i.test(situacao));

const redondo = (v: number) => Math.round(v * 1000) / 1000;
/** Sem as da própria OS: para ela, a peça da sacola dela está garantida. */
export const deOutras = (l: Reserva[] | undefined, n?: string): Reserva[] => (l ?? []).filter((r) => r.n !== n);
/** Quanto dá para vender ou separar. Nunca abaixo de zero; saldo já negativo no Bling fica como está. */
export function livre(saldo: number, l: Reserva[] | undefined, n?: string): number {
  const presas = deOutras(l, n).reduce((s, r) => s + (r.conta ? r.qtd : 0), 0);
  return presas ? Math.max(Math.min(saldo, 0), redondo(saldo - presas)) : saldo;
}
/** A entrega mais distante primeiro: tirar dela dá mais tempo para repor (gestor, 26/12/2026). Sem data vai depois; na oficina, por último. */
export const maisPrazoAntes = (a: Reserva, b: Reserva): number =>
  Number(a.sacola == null) - Number(b.sacola == null) || (b.saida ?? "").localeCompare(a.saida ?? "") || (a.sacola ?? 0) - (b.sacola ?? 0);
/** "S4/1": sacola 4, uma unidade (formato do gestor). */
export const nomeReserva = (r: Pick<Reserva, "sacola" | "qtd" | "entrada">): string =>
  `${r.sacola == null ? "oficina" : `S${r.sacola}`}/${numero(r.qtd)}${r.entrada === "nota" ? " sem nota" : r.entrada === "falta" ? " sem entrada" : ""}`;
export const textoReservas = (l: Reserva[]): string => l.map(nomeReserva).join(l.some((r) => r.entrada === "nota" || r.entrada === "falta") ? ", " : " ");
export const textoLivre = (q: number): string => (q <= 0 ? "nenhuma livre" : `${numero(q)} ${q === 1 ? "livre" : "livres"}`);
/** "1, nenhuma livre, S4/1". Sem sacola, só o saldo. */
export function textoEstoqueLivre(saldo: number | null, l: Reserva[] | undefined, n?: string): string {
  if (saldo == null) return "–";
  const o = deOutras(l, n);
  return o.length ? `${numero(saldo)}, ${textoLivre(livre(saldo, o))}, ${textoReservas(o)}` : numero(saldo);
}
// ───────────── lista de separação ─────────────
// Na tela de separar, no picking e no supermercado, sempre os três números (gestor, 28/12/2026).

/** As que não descontam do livre dizem por quê. */
const nomeNaLista = (r: Reserva): string =>
  `${nomeReserva(r)}${r.origem.startsWith("Hunter") ? " Hunter" : !r.conta && r.entrada !== "nota" && r.entrada !== "falta" ? " já baixada" : ""}`;
export const textoSacolas = (l: Reserva[] | null): string => {
  if (!l) return "sacolas não lidas";
  const nomes = l.map(nomeNaLista);
  return l.length ? `sacolas ${nomes.join(nomes.some((x) => x.includes(" ")) ? ", " : " ")}` : "sem sacola";
};
/** Vazio quando falta o saldo ou a leitura das sacolas: sem um dos dois a conta não existe. */
export const textoLivres = (saldo: number | null, l: Reserva[] | null): string => (saldo == null || !l ? "" : `livres ${numero(Math.max(0, livre(saldo, l)))}`);
/** "estoque 4, livres 3, sacolas S3/1". A sacola da própria OS também entra. `l` null = não consegui ler as sacolas. */
export const textoTresNumeros = (saldo: number | null, l: Reserva[] | null): string =>
  [`estoque ${saldo == null ? "?" : numero(saldo)}`, textoLivres(saldo, l), textoSacolas(l)].filter(Boolean).join(", ");
export const sacolasDaPeca = (s: Reservas | null | undefined, chave: string): Reserva[] | null => (s ? s[chave] ?? [] : null);

type Dona = Pick<Reserva, "n" | "maq" | "sacola" | "saida">;
/** O PCP marcou a peça com a lista aberta: `qtd` do estoque nesta sacola; zero = saiu dela. */
export const porNaSacola = (l: Reserva[], os: Dona, qtd: number): Reserva[] =>
  [...deOutras(l, os.n), ...(qtd > 0 ? [{ ...os, qtd, origem: "Estoque", conta: true }] : [])].sort(maisPrazoAntes);
/** A peça saiu da sacola da OS `de` para esta: continua contando, ou não, como antes. */
export function passarDeSacola(l: Reserva[], de: string, os: Dona, qtd: number): Reserva[] {
  let resto = qtd;
  const r: Reserva[] = [];
  for (const x of l) {
    const q = x.n === de ? Math.min(resto, x.qtd) : 0;
    resto = redondo(resto - q);
    if (x.qtd > q) r.push({ ...x, qtd: redondo(x.qtd - q) });
    if (q > 0) r.push({ ...x, ...os, qtd: q });
  }
  return r.sort(maisPrazoAntes);
}

/** Aviso da venda que passa do livre; não impede. Vazio = pode vender. */
export function avisoReserva(nome: string, qtd: number, saldo: number | null, l: Reserva[] | undefined): string {
  const presas = (l ?? []).filter((r) => r.conta);
  if (saldo == null || !presas.length || qtd <= livre(saldo, presas)) return "";
  return `${nome}: ${textoLivre(livre(saldo, presas))}. Separada para ${presas.map((r) => `OS ${r.n} (${nomeReserva(r)})`).join(", ")}.`;
}
