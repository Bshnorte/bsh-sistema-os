// Cotação rápida (balcão e telefone), modelo v7 aprovado por Marcus em 21/12/2026.
// Só consulta: nada aqui grava no Bling, cria OS ou manda mensagem.
//
// Preço de cada item:
//  1. Tem preço de venda no Bling → vale o Bling (selo "Bling").
//  2. Sem preço de venda → regra por MARCA e TIPO sobre o custo (selo "estimado"):
//       Makita (sobre a compra Makita):  peça × 2,24 · acessório margem 40% · máquina margem 35%
//       Bosch e outras (sobre o parceiro Manaus): peça 30% · acessório 30% · máquina 25%
//     "Margem X% sobre a venda" = custo ÷ (1 − X).
//  3. Sem custo conhecido → "sem preço" (fica fora do total).
//  Qualquer preço pode ser mudado na lista (selo "negociado"); a margem do item e
//  a do pedido aparecem na hora (só gestor e vendedor abrem esta tela).
//
// PENDENTE (Marcus): de onde vem o preço do "parceiro Manaus" da Bosch. Até lá, o
// custo Bosch é o custo do cadastro do Bling (precoCusto) e, sem ele, a conta do
// site Bosch × 0,47 × 1,16 (a mesma da lista rápida da vista explodida).

import { livre, type Reservas } from "./reservas.ts";

export type Marca = "Makita" | "Bosch" | "Skil" | "DeWalt";
export type Tipo = "Peça" | "Acessório" | "Máquina";
export type Selo = "bling" | "estimado" | "negociado" | "sem";

export const TIPOS: Tipo[] = ["Peça", "Acessório", "Máquina"];

type Regra = { conta: (custo: number) => number; texto: string; margemAlvo: number };

const REGRA_BOSCH: Record<Tipo, Regra> = {
  "Peça": { conta: (c) => c / 0.7, texto: "margem 30%", margemAlvo: 30 },
  "Acessório": { conta: (c) => c / 0.7, texto: "margem 30%", margemAlvo: 30 },
  "Máquina": { conta: (c) => c / 0.75, texto: "margem 25%", margemAlvo: 25 },
};

/** Skil e DeWalt seguem a regra da Bosch: é a conta que já valia para elas antes de terem marca própria (29/12/2026). */
export const REGRAS: Record<Marca, Record<Tipo, Regra>> = {
  Makita: {
    "Peça": { conta: (c) => c * 2.24, texto: "× 2,24", margemAlvo: 55 },
    "Acessório": { conta: (c) => c / 0.6, texto: "margem 40%", margemAlvo: 40 },
    "Máquina": { conta: (c) => c / 0.65, texto: "margem 35%", margemAlvo: 35 },
  },
  Bosch: REGRA_BOSCH,
  Skil: REGRA_BOSCH,
  DeWalt: REGRA_BOSCH,
};

/** Preço mínimo de peça estimada (mesmo da lista rápida). */
export const MINIMO_PECA: Record<Marca, number> = { Makita: 2, Bosch: 5, Skil: 5, DeWalt: 5 };
/** Custo Bosch estimado pelo preço do site: desconto da loja 53% e DIFAL 16%. */
export const custoPeloSiteBosch = (site: number) => Math.round(site * 0.47 * 1.16 * 100) / 100;

/** Para cima, ao próximo R$ 0,50. */
export function arredondarMeio(v: number): number {
  return Math.ceil(Math.round(v * 200) / 100 - 1e-9) / 2;
}

export type OrigemCusto = "makita" | "bling" | "site" | null;

/** Um item da cotação (peça da vista, produto do Bling, item da planilha Makita). */
export type ItemCotacao = {
  chave: string;
  codigo: string;
  /** Código digitado/antigo que levou a este (de-para), para mostrar "era …". */
  codigoAntigo?: string | null;
  nome: string;
  marca: Marca;
  tipo: Tipo;
  /** De onde veio: máquina da vista, "Bling", "Makita". */
  origem: string;
  posicao?: string | null;
  quantidade: number;
  precoBling: number | null;
  saldoBling: number | null;
  custo: number | null;
  origemCusto: OrigemCusto;
  saldoMakita: number | null;
  /** Id do produto no Bling (para ler a localização no estoque). */
  idBling?: number | null;
  /** Localização no estoque da loja (cadastro do Bling); undefined = ainda não lida. */
  localizacao?: string | null;
  /** Preço escrito na lista (negociado). */
  negociado?: number | null;
};

export type Preco = {
  valor: number | null;
  selo: Selo;
  /** Preço de tabela (Bling ou regra) quando o item foi negociado. */
  tabela: number | null;
  /** Como o estimado foi calculado. */
  conta: string | null;
};

export function precoTabela(i: Pick<ItemCotacao, "marca" | "tipo" | "precoBling" | "custo" | "origemCusto">): Omit<Preco, "tabela"> {
  if (i.precoBling && i.precoBling > 0) return { valor: i.precoBling, selo: "bling", conta: null };
  if (i.custo && i.custo > 0) {
    const r = REGRAS[i.marca][i.tipo];
    const minimo = i.tipo === "Peça" ? MINIMO_PECA[i.marca] : 0;
    const base = i.origemCusto === "makita" ? "compra Makita" : i.origemCusto === "site" ? "custo pelo site Bosch" : "custo do Bling";
    return { valor: Math.max(arredondarMeio(r.conta(i.custo)), minimo), selo: "estimado", conta: `${base} ${dinheiro(i.custo)} · ${r.texto}` };
  }
  return { valor: null, selo: "sem", conta: null };
}

export function precoItem(i: ItemCotacao): Preco {
  const t = precoTabela(i);
  if (i.negociado != null && i.negociado >= 0 && t.valor !== null && Math.abs(i.negociado - t.valor) > 0.004) {
    return { valor: i.negociado, selo: "negociado", tabela: t.valor, conta: t.conta };
  }
  if (i.negociado != null && i.negociado >= 0 && t.valor === null) {
    return { valor: i.negociado, selo: "negociado", tabela: null, conta: null };
  }
  return { ...t, tabela: null };
}

/** Margem sobre a venda, em %, ou null sem custo/preço. */
export function margem(custo: number | null, venda: number | null): number | null {
  if (!custo || !venda || venda <= 0) return null;
  return (1 - custo / venda) * 100;
}

export const margemAlvo = (i: Pick<ItemCotacao, "marca" | "tipo">) => REGRAS[i.marca][i.tipo].margemAlvo;

export type Totais = { total: number; itens: number; estimados: number; semPreco: number; margem: number | null; lucro: number; totalComCusto: number };

export function totais(itens: ItemCotacao[]): Totais {
  let total = 0, estimados = 0, semPreco = 0, venda = 0, custo = 0;
  for (const i of itens) {
    const p = precoItem(i);
    if (p.valor === null) { semPreco++; continue; }
    total += p.valor * i.quantidade;
    if (p.selo === "estimado") estimados++;
    if (i.custo) { venda += p.valor * i.quantidade; custo += i.custo * i.quantidade; }
  }
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return { total: r2(total), itens: itens.length, estimados, semPreco, margem: venda ? (1 - custo / venda) * 100 : null, lucro: r2(venda - custo), totalComCusto: r2(venda) };
}

/** Põe o item na cotação ou tira (mesma chave = tira). */
export function alternar(lista: ItemCotacao[], item: ItemCotacao): ItemCotacao[] {
  return lista.some((i) => i.chave === item.chave) ? lista.filter((i) => i.chave !== item.chave) : [...lista, item];
}

/** Soma quantidade se o item já está na lista; senão põe. */
export function incluir(lista: ItemCotacao[], item: ItemCotacao): ItemCotacao[] {
  const ja = lista.find((i) => i.chave === item.chave);
  if (!ja) return [...lista, item];
  return lista.map((i) => (i.chave === item.chave ? { ...i, quantidade: Math.min(999, i.quantidade + item.quantidade) } : i));
}

export function dinheiro(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
}

/** Lê o preço digitado ("1.234,50", "1234.5", "R$ 99"). null se vazio/ inválido. */
export function lerValor(texto: string): number | null {
  let t = String(texto ?? "").replace(/[^\d,.-]/g, "").trim();
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const v = Number(t);
  return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null;
}

const MAQUINA = /\b(MARTELETE|ESMERILHADEIRA|LIXADEIRA|FURADEIRA|PARAFUSADEIRA|SERRA (MARMORE|CIRCULAR|TICO|SABRE|MESA|ESQUADRIA)|TUPIA|PLAINA|SOPRADOR|LAVADORA|ROMPEDOR|MARTELO|RETIFICA|POLITRIZ|MISTURADOR|CHAVE DE IMPACTO|SERRA DE)\b/;
const ACESSORIO = /\b(DISCO|BROCA|PONTEIRA|TALHADEIRA|BITS?|PONTA|LAMINA|SERRA COPO|MALETA|BATERIA|CARREGADOR|FRESA|LIXA|ESCOVA DE ACO|REBOLO|KIT|JOGO DE BROCAS|MANDRIL|PUNHO|FLANGE|PORCA DE DISCO|PROTETOR)\b/;

/** Tipo pelo nome do produto do Bling (dá para trocar na lista com um toque). */
export function tipoPeloNome(nome: string, preco: number | null): Tipo {
  const n = nome.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (MAQUINA.test(n) && !/\b(PECA|ESCOVA|INDUZIDO|ROTOR|ESTATOR|INTERRUPTOR|ROLAMENTO|CARCACA|ENGRENAGEM)\b/.test(n) && (preco ?? 999) >= 150) return "Máquina";
  if (ACESSORIO.test(n)) return "Acessório";
  return "Peça";
}

/** Marca guardada (biblioteca, venda salva) nas quatro da cotação; o que não for conhecido fica Bosch, como sempre. */
export function marcaDaCotacao(marca: unknown): Marca {
  return (Object.keys(REGRAS) as Marca[]).find((m) => m === marca) ?? "Bosch";
}

/** Marca pelo nome/código: a escrita no nome; senão Bosch (regra do parceiro). */
export function marcaPeloNome(nome: string, codigo = ""): Marca {
  if (/\bSKIL\b/i.test(nome)) return "Skil";
  if (/\bDE ?WALT\b/i.test(nome)) return "DeWalt";
  return /MAKITA/i.test(nome) || /^\d{6}-\d$/.test(codigo.trim()) ? "Makita" : "Bosch";
}

const quando = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Texto para colar no WhatsApp. "*" = preço a confirmar (estimado). */
export function textoWhatsApp(itens: ItemCotacao[], agora: Date, cliente?: string | null, reservas: Reservas = {}): string {
  const l = ["*BSH Norte · Cotação*", quando(agora)];
  if (cliente) l.push(`Cliente: ${cliente}`);
  l.push("");
  let estimado = false;
  for (const i of itens) {
    const p = precoItem(i);
    const tem = livre(i.saldoBling ?? 0, reservas[i.codigo.toUpperCase().replace(/[^A-Z0-9]/g, "")]) > 0;
    let linha = `• ${i.quantidade}x ${i.nome} (${i.codigo})`;
    if (p.valor === null) linha += " – sob consulta";
    else {
      const marca = p.selo === "estimado" ? "*" : "";
      if (p.selo === "estimado") estimado = true;
      linha += i.quantidade > 1 ? ` – ${dinheiro(p.valor)}${marca} cada = ${dinheiro(p.valor * i.quantidade)}` : ` – ${dinheiro(p.valor)}${marca}`;
    }
    linha += tem ? " · pronta entrega" : " · sob encomenda";
    l.push(linha);
  }
  const t = totais(itens);
  l.push("", `*Total: ${dinheiro(t.total)}*`);
  if (t.semPreco) l.push(`${t.semPreco} item(ns) sob consulta, fora do total.`);
  if (estimado) l.push("* preço a confirmar");
  l.push("Cotação válida por 7 dias.");
  return l.join("\n");
}

// ---------------------------------------------------------------------------
// Pedaço 3 (Marcus, 22/12/2026 "OK, PODE FAZER"): cliente, pedido de venda no
// Bling e envio pelo Kommo. Tudo com prévia e Confirmar; nada sai sozinho.
// ---------------------------------------------------------------------------

/** Cliente da cotação: sempre um contato do Bling (achado ou cadastrado na hora). */
export type ClienteCotacao = { blingId: number; nome: string; celular: string };

/** Código da cotação: vai nas observações internas do pedido e no nome do lead do Kommo. */
export const CODIGO_COTACAO = /^COT-\d{6}-[A-Z0-9]{4}$/;

export function novoCodigoCotacao(agora: Date, sorte: () => number = Math.random): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus", year: "2-digit", month: "2-digit", day: "2-digit" }).formatToParts(agora);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let fim = "";
  for (let i = 0; i < 4; i++) fim += letras[Math.floor(sorte() * letras.length) % letras.length];
  return `COT-${v("year")}${v("month")}${v("day")}-${fim}`;
}

/** Data de hoje em Manaus (AAAA-MM-DD). */
export function hojeManaus(agora: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

/** O que impede lançar o pedido de venda (vazio = pode). */
export function bloqueiosPedido(itens: ItemCotacao[], cliente: ClienteCotacao | null, vendedor: number | null): string[] {
  const b: string[] = [];
  if (!cliente) b.push("Escolha ou cadastre o cliente.");
  if (!vendedor) b.push("Escolha o vendedor (o Bling exige).");
  if (!itens.length) b.push("A cotação está vazia.");
  const semCadastro = itens.filter((i) => !i.idBling);
  if (semCadastro.length) b.push(`Sem cadastro no Bling (cadastre antes ou tire da lista): ${semCadastro.map((i) => i.codigo).join(", ")}.`);
  const semPreco = itens.filter((i) => precoItem(i).valor === null);
  if (semPreco.length) b.push(`Sem preço (escreva o preço ou tire): ${semPreco.map((i) => i.codigo).join(", ")}.`);
  return b;
}

export type CorpoPedidoVenda = {
  data: string;
  contato: { id: number };
  vendedor: { id: number };
  itens: { produto: { id: number }; codigo: string; descricao: string; quantidade: number; valor: number; unidade: string }[];
  observacoesInternas: string;
};

/** Corpo do POST /pedidos/vendas (situação padrão do Bling: Em aberto). */
export function corpoPedidoVenda(itens: ItemCotacao[], cliente: ClienteCotacao, vendedor: number, codigo: string, agora: Date): CorpoPedidoVenda {
  return {
    data: hojeManaus(agora),
    contato: { id: cliente.blingId },
    vendedor: { id: vendedor },
    itens: itens.map((i) => ({
      produto: { id: i.idBling! },
      codigo: i.codigo,
      descricao: i.nome.slice(0, 120),
      quantidade: i.quantidade,
      valor: precoItem(i).valor!,
      unidade: "UN",
    })),
    observacoesInternas: `COTAÇÃO RÁPIDA ${codigo} (sistema de OS)`,
  };
}

/** Celular com DDD (10 ou 11 dígitos, aceita 55 na frente). null = inválido. */
export function celularValido(t: string): string | null {
  let d = String(t ?? "").replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? d : null;
}
