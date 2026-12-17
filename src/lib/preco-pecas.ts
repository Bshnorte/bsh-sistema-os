// Preço das peças na vista explodida e lista rápida de preço (Marcus, 16/12/2026).
// Só consulta: nada aqui grava no Bling nem cria OS.
//
// Regra (memória "regra-preco-pecas" e doc de conferência de 16/12):
//  1. Peça cadastrada no Bling com preço → vale o preço do Bling (selo "Bling").
//     Mesmo quando o Bling é maior ou menor que a conta, fica o Bling; a conta
//     aparece ao lado, discreta, só como referência para o atendimento.
//  2. Sem preço no Bling → preço ESTIMADO (selo "estimado"):
//     Bosch  = preço do site Bosch × 0,47 (desconto 53%) × 1,16 (DIFAL 16%) × 2,24
//     Makita = custo real da planilha Makita × 2,24
//     arredondado para cima ao próximo R$ 0,50, com preço mínimo.
//  3. Sem nenhuma base → "sem preço".
//
// ASSUMIDO (padrões sugeridos no doc, Marcus ajusta depois):
//  - markup Makita 2,24 (mediana do Bling); mínimo R$ 2,00 Makita e R$ 5,00 Bosch;
//  - escovas Bosch sem regra especial (se estiverem no Bling, vale o Bling);
//  - regra do fornecedor (÷ 0,7) não entra: só se sabe o preço na hora da compra.

export const MARKUP = 2.24;
export const BOSCH_DESCONTO = 0.47; // 1 − 53%
export const BOSCH_DIFAL = 1.16;
export const MINIMO = { Bosch: 5, Makita: 2 } as const;

export type Fabricante = "Bosch" | "Makita" | string;
export type Selo = "bling" | "estimado" | "sem";

export type PrecoPeca = {
  /** Valor que vale na tela e na lista (null = sem preço). */
  valor: number | null;
  selo: Selo;
  /** Conta da regra, mostrada ao lado do preço do Bling como referência. */
  referencia: number | null;
  /** Saldo da loja no Bling (só quando a peça está cadastrada). */
  saldo: number | null;
  /** Cadastrada no Bling, mas com preço zerado. */
  blingSemPreco?: boolean;
  /**
   * O código da vista não está no Bling e o preço/saldo veio de outro código achado
   * no de/para (Marcus, 17/12/2026). "novo" = código que substituiu o da vista;
   * "equivalente" = mesma peça com outro código; "citado" = produto do Bling que traz
   * o código da vista entre parênteses no nome (a confirmar).
   */
  codigoNovo?: { codigo: string; tipo: "novo" | "equivalente" | "citado"; fonte: string };
};

/** Texto curto do código novo para a tela e a lista. */
export function textoCodigoNovo(c: NonNullable<PrecoPeca["codigoNovo"]>): string {
  return c.tipo === "novo" ? `código novo: ${c.codigo}` : c.tipo === "equivalente" ? `equivalente: ${c.codigo}` : `no Bling como ${c.codigo} (a confirmar)`;
}

/** Para cima, ao próximo R$ 0,50 (3,01 → 3,50; 3,50 → 3,50). */
export function arredondarMeio(v: number): number {
  return Math.ceil(Math.round(v * 200) / 100 - 1e-9) / 2;
}

/** Preço estimado pela regra. null quando não há base. */
export function precoEstimado(fabricante: Fabricante, base: { precoSite?: number | null; custoMakita?: number | null }): number | null {
  let bruto: number | null = null;
  if (fabricante === "Bosch" && base.precoSite && base.precoSite > 0) bruto = base.precoSite * BOSCH_DESCONTO * BOSCH_DIFAL * MARKUP;
  if (fabricante === "Makita" && base.custoMakita && base.custoMakita > 0) bruto = base.custoMakita * MARKUP;
  if (bruto === null) return null;
  const minimo = fabricante === "Makita" ? MINIMO.Makita : MINIMO.Bosch;
  return Math.max(arredondarMeio(bruto), minimo);
}

/** Decide o preço da peça: Bling > estimado > sem preço. */
export function precoDaPeca(
  fabricante: Fabricante,
  dados: { bling?: { preco: number; saldo: number } | null; precoSite?: number | null; custoMakita?: number | null },
): PrecoPeca {
  const estimado = precoEstimado(fabricante, dados);
  const b = dados.bling ?? null;
  if (b && b.preco > 0) return { valor: b.preco, selo: "bling", referencia: estimado, saldo: b.saldo };
  if (estimado !== null) return { valor: estimado, selo: "estimado", referencia: null, saldo: b ? b.saldo : null, ...(b ? { blingSemPreco: true } : {}) };
  return { valor: null, selo: "sem", referencia: null, saldo: b ? b.saldo : null, ...(b ? { blingSemPreco: true } : {}) };
}

// ---------------------------------------------------------------------------
// Lista rápida
// ---------------------------------------------------------------------------

export type ItemLista = {
  chave: string;
  codigo: string; // código mostrado (o novo, quando a Bosch trocou)
  nome: string;
  posicao: string;
  quantidade: number;
  preco: PrecoPeca | null; // null = técnico (não vê preço) ou ainda carregando
};

export type TotaisLista = { total: number; itens: number; estimados: number; semPreco: number };

export function totalLinha(i: ItemLista): number | null {
  return i.preco?.valor == null ? null : Math.round(i.preco.valor * i.quantidade * 100) / 100;
}

export function totaisLista(itens: ItemLista[]): TotaisLista {
  let total = 0, estimados = 0, semPreco = 0;
  for (const i of itens) {
    const t = totalLinha(i);
    if (t === null) semPreco++;
    else total += t;
    if (i.preco?.selo === "estimado") estimados++;
  }
  return { total: Math.round(total * 100) / 100, itens: itens.length, estimados, semPreco };
}

/** Põe a peça na lista ou tira (clicar de novo apaga). */
export function alternarItem(lista: ItemLista[], item: Omit<ItemLista, "quantidade">): ItemLista[] {
  return lista.some((i) => i.chave === item.chave) ? lista.filter((i) => i.chave !== item.chave) : [...lista, { ...item, quantidade: 1 }];
}

/** Quantidade: mínimo 1, máximo 999. */
export function mudarQuantidade(lista: ItemLista[], chave: string, delta: number): ItemLista[] {
  return lista.map((i) => (i.chave === chave ? { ...i, quantidade: Math.min(999, Math.max(1, i.quantidade + delta)) } : i));
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/ /g, " ");

/** Texto para colar no WhatsApp. */
export function textoLista(titulo: string, itens: ItemLista[], quando: Date, comPreco: boolean): string {
  const data = quando.toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const linhas = [`*Peças: ${titulo}*`, data, ""];
  for (const i of itens) {
    const novo = i.preco?.codigoNovo;
    let l = `• ${i.quantidade}x ${i.nome} (${novo ? `${novo.codigo}, antigo ${i.codigo}` : i.codigo})`;
    if (comPreco) {
      const v = i.preco?.valor;
      if (v == null) l += " – sem preço";
      else {
        const marca = i.preco?.selo === "estimado" ? "*" : "";
        l += i.quantidade > 1 ? ` – ${brl(v)}${marca} cada = ${brl(totalLinha(i)!)}` : ` – ${brl(v)}${marca}`;
      }
    }
    linhas.push(l);
  }
  if (comPreco) {
    const t = totaisLista(itens);
    linhas.push("", `*Total: ${brl(t.total)}*`);
    if (t.estimados) linhas.push("* valor estimado (a confirmar)");
    if (t.semPreco) linhas.push(`${t.semPreco} peça(s) sem preço fora do total`);
  }
  return linhas.join("\n");
}
