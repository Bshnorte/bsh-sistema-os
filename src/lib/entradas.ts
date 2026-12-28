// Peça comprada que chega sem nota (gestor, 26/12/2026). O PCP cobra a nota, a Patricia dá a entrada no Bling
// e o sistema vê a entrada pelo saldo. Regras puras, sem banco (testes/entradas.mts).
import { numero, saiuSemUsar } from "./oficina.ts";

export type Estado = "nota" | "entrada" | "saida" | "feita";
/** Uma peça na aba Entradas. */
export type ItemEntrada = {
  id: number; codigo: string; nome: string; qtd: number; preco: number | null; fornecedor: string; n: string | null; onde: string;
  estado: Estado; dias: number; semCadastro: boolean; avisos: string[];
};
export type Entradas = { ve: "tudo" | "nota" | null; itens: ItemEntrada[] };
/** Aba Entradas (gestor, 26/12/2026): a Patricia e o gestor veem tudo; o PCP, só as que esperam a nota, sem valor. Mais ninguém. */
export const quemVeEntradas = (u: { perfil: string; nome: string }): Entradas["ve"] => (u.perfil === "gestor" || /^patr[ií]cia\b/i.test(u.nome.trim()) ? "tudo" : u.perfil === "pcp" ? "nota" : null);

/** Dias sem nota até o PCP receber o lembrete; depois, de novo a cada tantos dias. */
export const DIAS_SEM_NOTA = 2;
const DIA = 86400000;
export const deveCobrar = (chegou: string, cobrada: string | null, agora: number): boolean => agora - Date.parse(cobrada ?? chegou) >= DIAS_SEM_NOTA * DIA;
export const diasDesde = (iso: string, agora: number): number => Math.max(0, Math.floor((agora - Date.parse(iso)) / DIA));

export type Aberta = { id: number; chave: string; qtd: number; base: number | null; visto: number | null; conta: boolean };
export type Leitura = { id: number; feita: boolean; base: number; visto: number; caiu: boolean };
/**
 * Compara o saldo de agora com o de cada peça que espera a entrada. O saldo que subiu serve uma peça por vez, na
 * ordem recebida. Se o saldo cai (venda, baixa de OS), a conta recomeça dali: a entrada seguinte ainda é vista.
 * `conta` = false: só acompanha (a peça ainda não chegou). O que já serviu a uma peça sai da conta de todas as
 * outras do mesmo código: duas compras da mesma peça não se confundem.
 */
export function lerSaldos(abertas: Aberta[], saldo: ReadonlyMap<string, number>): Leitura[] {
  const usado = new Map<string, number>(), feitas = new Set<number>();
  const agoraDe = (a: Aberta) => saldo.get(a.chave) ?? 0, baseDe = (a: Aberta) => Math.min((a.base ?? agoraDe(a)) + (usado.get(a.chave) ?? 0), agoraDe(a));
  for (const a of abertas) {
    if (!a.conta || agoraDe(a) - baseDe(a) < a.qtd - 1e-6) continue;
    feitas.add(a.id);
    usado.set(a.chave, (usado.get(a.chave) ?? 0) + a.qtd);
  }
  return abertas.map((a) => {
    const agora = agoraDe(a), feita = feitas.has(a.id);
    return { id: a.id, feita, base: feita ? Math.min(a.base ?? agora, agora) : baseDe(a), visto: agora, caiu: a.visto != null && a.visto - agora >= a.qtd - 1e-6 };
  });
}

/** Do conserto em diante a peça já saiu da sacola para a máquina. */
export const emConserto = (situacao: string): boolean => !saiuSemUsar(situacao) && /consertar|andamento|conclu|finaliz|entreg|faturad/i.test(situacao);
/**
 * O Bling já baixou esta peça? Sinais: o sistema lançou a saída, o saldo ficou negativo, ou caiu a quantidade
 * da peça perto da ida para a oficina. Na dúvida, não: a Patricia confere.
 */
export function jaBaixou(d: { lancada: boolean; visto: number | null; caiu: string | null; oficina: string | null }): boolean {
  if (d.lancada || (d.visto ?? 0) < 0) return true;
  if (!d.caiu || !d.oficina) return false;
  const depois = Date.parse(d.caiu) - Date.parse(d.oficina);
  return depois >= -DIA / 48 && depois <= DIA;
}

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
type P = Pick<ItemEntrada, "codigo" | "nome" | "qtd" | "preco" | "n">;
/** Corta a lista para caber numa mensagem da Chavinha; o resto está na aba. */
function lista(pecas: P[], linha: (p: P) => string): string {
  const l = pecas.slice(0, 8).map(linha);
  if (pecas.length > 8) l.push(`e mais ${pecas.length - 8}`);
  return l.join("\n");
}
const nomeDe = (p: P) => `${p.codigo} ${p.nome.slice(0, 50)}, ${numero(p.qtd)} un.`;
export const totalDe = (pecas: Pick<P, "preco" | "qtd">[]): string => reais(pecas.reduce((s, p) => s + (p.preco ?? 0) * p.qtd, 0));
export const textoEntrada = (fornecedor: string, pecas: P[]): string =>
  `A nota da compra em ${fornecedor} está na loja. Dê entrada no Bling:\n${lista(pecas, (p) => `${nomeDe(p)}, ${p.n ? `OS ${p.n}` : "estoque"}`)}\nTotal ${totalDe(pecas)}. Quando o saldo subir, este aviso se encerra sozinho.`;
export const textoCobrar = (fornecedor: string, pecas: P[], dias: number): string =>
  `Cobre a nota da compra em ${fornecedor}. Há ${dias} dias sem nota:\n${lista(pecas, (p) => `${nomeDe(p)}, ${p.n ? `OS ${p.n}` : "estoque"}`)}`;
export const textoSaidaBling = (p: P): string =>
  `Confira a saída de ${nomeDe(p)}. A OS ${p.n} entrou em conserto antes da nota, e não vi o Bling baixar esta peça. Se não baixou, lance a saída.`;
