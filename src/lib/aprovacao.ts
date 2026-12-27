// Contas da aprovação da compra na Gerência (gestor, 26/12/2026, protótipo aprovado). Só contas: sem banco e sem tela.
// Uso nos testes: npm run teste:compras

/** Margem de 30% e estoque de 10%: só avisam, não travam (protótipo aprovado). */
export const MARGEM_MINIMA = 30;

/** Uma parte da compra: o que se marca ou desmarca na tela. */
export type ParteAvaliada = { id: number; fornecedor: string; qtd: number; preco: number; chega: string; tarde: boolean; ultima: number | null };
export type PecaAvaliada = {
  chave: string; codigo: string; nome: string; qtd: number;
  /** Unidades que a OS já tem na sacola ou compradas em outro lote. */
  tem: number;
  /** Venda e custo por unidade. Venda já com os descontos; custo do Bling, null = o Bling não tem. */
  venda: number; custo: number | null;
  partes: ParteAvaliada[];
};
export type OsAvaliada = { id: number; n: string; maq: string; saida: string; mao: number; recusada: boolean; pecas: PecaAvaliada[]; avisos: string[] };
export type EstoqueAvaliado = ParteAvaliada & { codigo: string; nome: string };

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const soma = <T,>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + f(x), 0);
export const pct = (custo: number, venda: number): number | null => (venda > 0 ? Math.round((1 - custo / venda) * 100) : null);

/** Unidades que ainda faltam desta peça com o que está marcado. */
export const faltaDaPeca = (p: PecaAvaliada, sim: ReadonlySet<number>) => Math.max(0, r3(p.qtd - p.tem - soma(p.partes.filter((x) => sim.has(x.id)), (x) => x.qtd)));
export const pecasFaltando = (o: OsAvaliada, sim: ReadonlySet<number>) => o.pecas.filter((p) => faltaDaPeca(p, sim) > 0);
export const ficaCompleta = (o: OsAvaliada, sim: ReadonlySet<number>) => !pecasFaltando(o, sim).length;
export const partesDaOs = (o: OsAvaliada) => o.pecas.flatMap((p) => p.partes);
/** Todas as partes compradas a tempo? */
export const depoisDoPrazo = (o: OsAvaliada, sim: ReadonlySet<number>) => partesDaOs(o).some((x) => sim.has(x.id) && x.tarde);

/** Margem das peças da OS inteira, com o que está marcado. null = ainda falta peça, custo ou venda. */
export function margemDaOs(o: OsAvaliada, sim: ReadonlySet<number>): { pct: number; lucro: number } | null {
  if (!ficaCompleta(o, sim)) return null;
  let custo = 0;
  for (const p of o.pecas) {
    const novas = p.partes.filter((x) => sim.has(x.id)), resto = Math.max(0, r3(p.qtd - soma(novas, (x) => x.qtd)));
    if (resto > 0 && p.custo == null) return null;
    custo += soma(novas, (x) => x.qtd * x.preco) + resto * (p.custo ?? 0);
  }
  const venda = soma(o.pecas, (p) => p.venda * p.qtd), m = pct(custo, venda);
  return m == null ? null : { pct: m, lucro: venda - custo };
}

export type Resumo = {
  total: number; estoque: number; os: number; completas: number; tarde: number;
  /** Peças e mão de obra das OS que ficam completas. */
  faturamento: number;
  /** Dinheiro em OS que continua sem todas as peças. */
  incompletas: number;
  /** Só do que vai ser comprado para as OS. null = alguma peça sem venda. */
  margem: number | null;
  passaEstoque: boolean;
};
export function resumir(os: OsAvaliada[], estoque: EstoqueAvaliado[], sim: ReadonlySet<number>): Resumo {
  const daOs = (o: OsAvaliada) => soma(partesDaOs(o).filter((x) => sim.has(x.id)), (x) => x.qtd * x.preco);
  const compra = soma(os, daOs), est = soma(estoque.filter((x) => sim.has(x.id)), (x) => x.qtd * x.preco), cheias = os.filter((o) => ficaCompleta(o, sim));
  const vendidas = os.flatMap((o) => o.pecas.map((p) => ({ venda: p.venda, qtd: soma(p.partes.filter((x) => sim.has(x.id)), (x) => x.qtd) }))).filter((p) => p.qtd > 0);
  return {
    total: compra + est, estoque: est, os: os.length, completas: cheias.length, tarde: cheias.filter((o) => depoisDoPrazo(o, sim)).length,
    faturamento: soma(cheias, (o) => o.mao + soma(o.pecas, (p) => p.venda * p.qtd)), incompletas: soma(os.filter((o) => !ficaCompleta(o, sim)), daOs),
    margem: vendidas.length && vendidas.every((p) => p.venda > 0) ? pct(compra, soma(vendidas, (p) => p.venda * p.qtd)) : null,
    passaEstoque: est > compra * 0.1 + 0.005,
  };
}
/** Como a tela abre: tudo marcado, menos a OS que não fica completa nem comprando tudo. */
export function marcacaoInicial(os: OsAvaliada[], estoque: EstoqueAvaliado[]): number[] {
  return [...os.flatMap((o) => { const l = partesDaOs(o).map((x) => x.id); return ficaCompleta(o, new Set(l)) ? l : []; }), ...estoque.map((x) => x.id)];
}
