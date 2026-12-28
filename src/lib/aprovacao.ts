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
export type OsAvaliada = { id: number; n: string; maq: string; saida: string; mao: number;
  /** Valor da OS no Bling e o que o cliente já pagou ("PG R$" nas observações). `conferir` = o texto cita pagamento sem valor claro. */
  total: number | null; recebido: number; conferir: boolean; recusada: boolean; pecas: PecaAvaliada[]; avisos: string[] };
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

export const faltaReceber = (o: Pick<OsAvaliada, "total" | "recebido">) => Math.max(0, r3((o.total ?? 0) - o.recebido));

export type Resumo = {
  total: number; estoque: number; os: number; completas: number; tarde: number;
  /** Peças e mão de obra das OS que ficam completas. */
  faturamento: number;
  /** O que os clientes das OS que ficam completas ainda devem. */
  aReceber: number;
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
    aReceber: soma(cheias, faltaReceber),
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

/** Como cada fornecedor cobra. `dias` null = condição ainda não informada. */
export type Condicao = { fornecedor: string; condicao: string | null; dias: number | null; busca: number };
export type CompraDoFornecedor = Condicao & { itens: { codigo: string; nome: string; qtd: number; valor: number; os: string[] }[]; pecas: number; chega: string[]; tarde: boolean };
export type Caixa = { fornecedores: CompraDoFornecedor[]; pecas: number; buscas: number; hoje: number; depois: number; semCondicao: number };

/** A compra marcada vista por fornecedor e pelo caixa. A busca (moto) sai hoje; a peça segue a condição de cada um. Hunter não custa. */
export function porFornecedor(os: OsAvaliada[], estoque: EstoqueAvaliado[], sim: ReadonlySet<number>, condicoes: Condicao[]): Caixa {
  const partes = [...os.flatMap((o) => o.pecas.flatMap((p) => p.partes.map((x) => ({ x, codigo: p.codigo, nome: p.nome, os: `OS ${o.n}` })))), ...estoque.map((x) => ({ x, codigo: x.codigo, nome: x.nome, os: "Estoque" }))]
    .filter(({ x }) => sim.has(x.id) && !x.fornecedor.startsWith("Hunter"));
  const fornecedores = [...new Set(partes.map((p) => p.x.fornecedor))].map((f): CompraDoFornecedor => {
    const dele = partes.filter((p) => p.x.fornecedor === f), itens: CompraDoFornecedor["itens"] = [];
    for (const p of dele) {
      const ja = itens.find((i) => i.codigo === p.codigo);
      if (!ja) itens.push({ codigo: p.codigo, nome: p.nome, qtd: p.x.qtd, valor: p.x.qtd * p.x.preco, os: [p.os] });
      else { ja.qtd = r3(ja.qtd + p.x.qtd); ja.valor += p.x.qtd * p.x.preco; if (!ja.os.includes(p.os)) ja.os.push(p.os); }
    }
    return { ...(condicoes.find((c) => c.fornecedor === f) ?? { fornecedor: f, condicao: null, dias: null, busca: 0 }), itens, pecas: soma(itens, (i) => i.valor), chega: [...new Set(dele.map((p) => p.x.chega))], tarde: dele.some((p) => p.x.tarde) };
  }).sort((a, b) => b.pecas - a.pecas);
  const buscas = soma(fornecedores, (f) => f.busca), so = (t: (d: number | null) => boolean) => soma(fornecedores.filter((f) => t(f.dias)), (f) => f.pecas);
  return { fornecedores, pecas: soma(fornecedores, (f) => f.pecas), buscas, hoje: so((d) => d === 0) + buscas, depois: so((d) => d != null && d > 0), semCondicao: so((d) => d == null) };
}
/** Dia do vencimento, comprando hoje (Manaus): "27/01". */
export const vencimento = (dias: number, agora: number): string => new Date(agora - 4 * 3600000 + dias * 86400000).toISOString().slice(5, 10).split("-").reverse().join("/");
