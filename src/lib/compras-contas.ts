// Qual conta a pagar do Bling é de cada compra aprovada (gestor, 28/12/2026, entrega 7). A conta nasce da nota de
// entrada, com o fornecedor e o valor. Regras puras, sem banco (testes/compras-contas.mts).

/** Compra = o que foi aprovado de um fornecedor num lote. `total` null = há peça sem preço. */
export type Compra = { lote: number; fornecedor: string; dia: string; total: number | null; /** Só o que já chegou. */ chegou: number | null; pecas: number; recebidas: number; os: string[] };
export type Conta = { id: number; contatoId: number; vencimento: string; valor: number; paga: boolean; parcial: boolean; numero?: string };
export type Vinculo = { lote: number; fornecedor: string; conta: number };
/** sem = nenhuma conta ainda; duvida = a pessoa escolhe; `amao` = foi ela que escolheu. */
export type Estado = "sem" | "duvida" | "aberta" | "paga";
export type CompraConta = Compra & { estado: Estado; amao: boolean; contas: Conta[]; outras: Conta[] };

const CENTAVOS = 0.05;
/** Quantas contas oferecer quando nenhuma bate sozinha. */
export const MAX_OUTRAS = 6;
const igual = (a: number | null, b: number) => a != null && a > 0 && Math.abs(a - b) <= CENTAVOS;
export const somaDe = (l: Pick<Conta, "valor">[]): number => Math.round(l.reduce((s, c) => s + c.valor, 0) * 100) / 100;
/** Quanto as contas passam (+) ou faltam (-) do valor aprovado; 0 = bate. */
export const diferenca = (c: Pick<CompraConta, "contas" | "total">): number => {
  const d = !c.contas.length || c.total == null ? 0 : Math.round((somaDe(c.contas) - c.total) * 100) / 100;
  return Math.abs(d) <= CENTAVOS ? 0 : d;
};

const palavras = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
/** "TV Lar" é "TVLAR AGRO", mas "ABA" não é "ABACAXI LTDA": o nome do Bling tem de começar por palavras inteiras. */
export function mesmoFornecedor(fornecedor: string, nomeBling: string): boolean {
  const alvo = palavras(fornecedor).join("");
  let junto = "";
  for (const p of palavras(nomeBling)) {
    junto += p;
    if (junto === alvo) return true;
    if (junto.length >= alvo.length) return false;
  }
  return false;
}
/** O Bling pesquisa pelo começo do nome: "TV Lar" precisa ser procurado também como "TVLAR". */
export const buscasDe = (fornecedor: string): string[] => [...new Set([fornecedor.trim(), palavras(fornecedor).join("")])].filter(Boolean);

const chave = (c: { lote: number; fornecedor: string }) => `${c.lote}|${c.fornecedor}`;
const DIA = 86400000;
/** A nota pode ter a data da véspera da aprovação. */
const depois = (c: Compra, k: Conta) => Date.parse(k.vencimento) >= Date.parse(c.dia) - DIA;

/**
 * Liga cada compra à conta dela. A escolha da pessoa vale primeiro. Depois, só o que não deixa dúvida: uma única
 * conta com o valor exato (do aprovado ou do que já chegou), que não serve a nenhuma outra compra. O resto a
 * pessoa escolhe. `contas` = as contas de cada fornecedor.
 */
export function ligar(compras: Compra[], contas: ReadonlyMap<string, Conta[]>, vinculos: Vinculo[]): CompraConta[] {
  const usadas = new Set(vinculos.map((v) => v.conta));
  const delas = new Map(compras.map((c) => {
    const ids = new Set(vinculos.filter((v) => chave(v) === chave(c)).map((v) => v.conta));
    return [chave(c), (contas.get(c.fornecedor) ?? []).filter((k) => ids.has(k.id))];
  }));
  // Conta escolhida e depois apagada no Bling não prende a compra.
  const amao = new Set(compras.map(chave).filter((k) => delas.get(k)!.length));
  const livres = (c: Compra) => (contas.get(c.fornecedor) ?? []).filter((k) => !usadas.has(k.id) && depois(c, k));
  const serve = (c: Compra, k: Conta) => igual(c.total, k.valor) || igual(c.chegou, k.valor);
  const pares = compras.filter((c) => !amao.has(chave(c))).map((c) => ({ c, l: livres(c).filter((k) => serve(c, k)) }));
  const certas = pares.filter(({ c, l }) => l.length === 1 && !pares.some((p) => p.c !== c && p.l.some((k) => k.id === l[0].id)));
  for (const { c, l } of certas) { delas.set(chave(c), l); usadas.add(l[0].id); }

  return compras.map((c) => {
    const minhas = delas.get(chave(c)) ?? [], falta = c.total == null || somaDe(minhas) < c.total - CENTAVOS;
    const perto = (k: Conta) => Math.abs(k.valor - (c.total ?? 0));
    const outras = minhas.length && !falta ? [] : livres(c).sort((a, b) => perto(a) - perto(b)).slice(0, MAX_OUTRAS);
    const estado: Estado = minhas.length ? (minhas.every((k) => k.paga) ? "paga" : "aberta") : outras.length ? "duvida" : "sem";
    return { ...c, estado, amao: amao.has(chave(c)), contas: minhas, outras };
  });
}
