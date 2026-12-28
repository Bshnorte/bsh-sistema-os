import "server-only";
import { blingGet } from "@/lib/bling";
import type { Intervalo } from "@/lib/chavinha-financeiro";

// Financeiro do Bling, SOMENTE LEITURA e na hora: nada é copiado para o banco. Quem chama já conferiu
// a permissão da pessoa (podeVerFinanceiro).

type Lista<T> = { data?: T[] };
const POR_PAGINA = 100, MAX_PAGINAS = 10;
export class MuitasLinhas extends Error {}

async function todas<T>(caminho: string, params: Record<string, string | number | string[] | undefined>): Promise<T[]> {
  const l: T[] = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const p = (await blingGet<Lista<T>>(caminho, { ...params, pagina, limite: POR_PAGINA })).data ?? [];
    l.push(...p);
    if (p.length < POR_PAGINA) return l;
  }
  // Soma pela metade seria um valor errado.
  throw new MuitasLinhas();
}

/**
 * Caixas e bancos não aceita `limite` e devolve páginas menores que 100 (visto em 25/12/2026: parar na
 * primeira página curta somava só uma parte do mês). Lê até a página vazia, de 3 em 3.
 */
const MAX_PAGINAS_CAIXA = 45;
async function ateEsvaziar<T>(caminho: string, params: Record<string, string>): Promise<T[]> {
  const l: T[] = [];
  for (let p = 1; p <= MAX_PAGINAS_CAIXA; p += 3) {
    const tres = await Promise.all([p, p + 1, p + 2].map(async (pagina) => (await blingGet<Lista<T>>(caminho, { ...params, pagina })).data ?? []));
    l.push(...tres.flat());
    if (tres.some((x) => !x.length)) return l;
  }
  throw new MuitasLinhas();
}

/** Situações do Bling nas contas: 1 em aberto, 2 quitada, 3 quitada em parte. */
const QUITADA = 2, PARCIAL = 3;
type ContaApi = { id: number; situacao: number; vencimento: string; valor: number; contato?: { id?: number; nome?: string } };
type DetalheApi = { saldo?: number; historico?: string; numeroDocumento?: string };
export type ContaBling = { id: number; vencimento: string; valor: number; parcial: boolean; contatoId: number; nome: string };

/** Contas do período. Em aberto = vencimento; quitada = data do pagamento. */
export async function lerContas(tipo: "pagar" | "receber", quitadas: boolean, i: Intervalo): Promise<ContaBling[]> {
  let l: ContaApi[];
  if (tipo === "pagar") {
    const datas = quitadas ? { dataPagamentoInicial: i.de, dataPagamentoFinal: i.ate } : { dataVencimentoInicial: i.de, dataVencimentoFinal: i.ate };
    l = [];
    for (const situacao of quitadas ? [QUITADA] : [1, PARCIAL]) l.push(...await todas<ContaApi>("/contas/pagar", { ...datas, situacao }));
  } else {
    l = await todas<ContaApi>("/contas/receber", { dataInicial: i.de, dataFinal: i.ate, tipoFiltroData: quitadas ? "R" : "V", "situacoes[]": quitadas ? [String(QUITADA)] : ["1", String(PARCIAL)] });
  }
  // Confere a situação de novo aqui: filtro que o Bling ignorar não vira valor errado.
  const aceitas = quitadas ? [QUITADA] : [1, PARCIAL];
  const unicas = [...new Map(l.filter((c) => aceitas.includes(Number(c.situacao))).map((c) => [c.id, c])).values()];
  return unicas.map((c) => ({ id: c.id, vencimento: String(c.vencimento).slice(0, 10), valor: Number(c.valor) || 0, parcial: Number(c.situacao) === PARCIAL, contatoId: Number(c.contato?.id) || 0, nome: c.contato?.nome?.trim() ?? "" }))
    .filter((c) => quitadas || (c.vencimento >= i.de && c.vencimento <= i.ate));
}

/** A lista de contas a pagar vem sem o nome do fornecedor: busca pelos códigos. */
export async function darNomes(contas: ContaBling[]): Promise<void> {
  const ids = [...new Set(contas.filter((c) => !c.nome && c.contatoId).map((c) => c.contatoId))];
  const nomes = new Map<number, string>();
  for (let k = 0; k < ids.length; k += 50) {
    const l = (await blingGet<Lista<{ id: number; nome: string }>>("/contatos", { "idsContatos[]": ids.slice(k, k + 50).map(String), pagina: 1, limite: POR_PAGINA })).data ?? [];
    for (const c of l) nomes.set(Number(c.id), c.nome);
  }
  for (const c of contas) c.nome ||= nomes.get(c.contatoId) ?? "";
}

/** Empresas (CNPJ) cujo nome começa por um dos textos. Pessoa física fica fora: a busca por "Santos" acharia funcionário. */
export async function fornecedorNoBling(buscas: string[]): Promise<{ id: number; nome: string }[]> {
  const m = new Map<number, string>();
  for (const pesquisa of buscas) {
    const l = (await blingGet<Lista<{ id: number; nome: string; numeroDocumento?: string; situacao?: string }>>("/contatos", { pesquisa, pagina: 1, limite: POR_PAGINA })).data ?? [];
    for (const c of l) if (c.situacao !== "E" && String(c.numeroDocumento ?? "").replace(/\D/g, "").length === 14) m.set(Number(c.id), c.nome);
  }
  return [...m].map(([id, nome]) => ({ id, nome }));
}

/** Contas a pagar de um fornecedor lançadas no período, pagas e em aberto. */
export async function contasDoFornecedor(contatoId: number, i: Intervalo): Promise<{ id: number; contatoId: number; vencimento: string; valor: number; paga: boolean; parcial: boolean }[]> {
  const l: ContaApi[] = [];
  for (const situacao of [1, QUITADA, PARCIAL]) l.push(...(await todas<ContaApi>("/contas/pagar", { idContato: contatoId, dataEmissaoInicial: i.de, dataEmissaoFinal: i.ate, situacao })).filter((c) => Number(c.situacao) === situacao));
  // Confere o fornecedor de novo aqui: filtro que o Bling ignorar não traz conta de outro.
  return [...new Map(l.filter((c) => Number(c.contato?.id) === contatoId).map((c) => [c.id, c])).values()]
    .map((c) => ({ id: c.id, contatoId, vencimento: String(c.vencimento).slice(0, 10), valor: Number(c.valor) || 0, paga: Number(c.situacao) === QUITADA, parcial: Number(c.situacao) === PARCIAL }));
}

/** Saldo e histórico só existem no detalhe. De 3 em 3, o limite do Bling por segundo. */
export async function lerDetalhes(tipo: "pagar" | "receber", ids: number[]): Promise<Map<number, DetalheApi>> {
  const m = new Map<number, DetalheApi>();
  for (let k = 0; k < ids.length; k += 3) {
    await Promise.all(ids.slice(k, k + 3).map(async (id) => {
      const d = (await blingGet<{ data?: DetalheApi }>(`/contas/${tipo}/${id}`)).data;
      if (d) m.set(id, d);
    }));
  }
  return m;
}

export type Venda = { id: number; numero: string; data: string; cliente: string; total: number };
/** Pedidos de venda do período, sem os cancelados (situação padrão 12 do Bling). */
export async function lerVendas(i: Intervalo): Promise<Venda[]> {
  type P = { id: number; numero?: number; data: string; total?: number; contato?: { nome?: string }; situacao?: { id?: number; valor?: number } };
  const l = await todas<P>("/pedidos/vendas", { dataInicial: i.de, dataFinal: i.ate });
  return l.filter((p) => p.situacao?.id !== 12 && p.situacao?.valor !== 2)
    .map((p) => ({ id: p.id, numero: String(p.numero ?? ""), data: String(p.data).slice(0, 10), cliente: p.contato?.nome?.trim() ?? "", total: Number(p.total) || 0 }));
}

export type Lancamento = { data: string; entrada: boolean; valor: number; descricao: string; nome: string; conta: string };
export async function lerCaixa(i: Intervalo): Promise<Lancamento[]> {
  type L = { id?: string | number; debCred?: string; valor?: number; data?: string; descricao?: string; observacoes?: string; contato?: { nome?: string }; contaFinanceira?: { descricao?: string } };
  const lidos = await ateEsvaziar<L>("/caixas", { dataInicial: i.de, dataFinal: i.ate, situacao: "R" });
  // O mesmo lançamento em duas páginas (alguém lançou no meio da leitura) conta uma vez só.
  const l = [...new Map(lidos.map((x, n) => [x.id ?? `sem-${n}`, x])).values()];
  return l.map((x) => {
    if (x.debCred !== "C" && x.debCred !== "D") throw new Error("Lançamento do caixa sem dizer se é entrada ou saída.");
    return { data: String(x.data).slice(0, 10), entrada: x.debCred === "C", valor: Math.abs(Number(x.valor) || 0), descricao: (x.descricao || x.observacoes || "").trim(), nome: x.contato?.nome?.trim() ?? "", conta: x.contaFinanceira?.descricao?.trim() ?? "" };
  });
}
