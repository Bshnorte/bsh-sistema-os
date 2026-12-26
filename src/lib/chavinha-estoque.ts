// "Tem escova da 4100?", "643563-9 no estoque?" (gestor, 26/12/2026): a Chavinha diz quanto tem, quanto está
// livre e em qual sacola. Puro, sem banco (testes/reservas.mts).
import { semAcento as tirarAcento } from "./painel.ts";

const semAcento = (t: string): string => tirarAcento(t).toLowerCase();

export type PecaEstoque = { codigo: string; nome: string; saldo: number | null; local: string };
export type RespostaEstoque = { texto: string; pecas: PecaEstoque[] };
export const MAX_PECAS = 8;

const CODIGO = /\b(?:\d{6}-\d|[0-9][0-9a-z]{9})\b/i;
const SOBRA = new Set("a o as os e de da do das dos em no na nos nas um uma uns umas algum alguma tem temos ha existe quanto quanta quantos quantas quais qual que esta estao ta livre livres estoque saldo sacola sacolas loja aqui ainda me mostra mostre ver veja procura procure busca busque onde cade ai la peca pecas unidade unidades codigo para pra por favor com sem".split(" "));

/** Palavras para procurar no cadastro. O plural some: "escovas" acha "ESCOVA". */
export const palavrasDaPeca = (texto: string): string[] =>
  semAcento(texto).split(/[^a-z0-9.-]+/).map((p) => p.replace(/^[.-]+|[.-]+$/g, "")).filter((p) => p.length >= 2 && !SOBRA.has(p)).map((p) => (/[a-z]{4,}s$/.test(p) ? p.slice(0, -1) : p)).slice(0, 6);

/** Só o que é claramente estoque; o resto fica para as outras consultas e para a IA. "OS sem peça no estoque" não é daqui. */
export function pecaNoTexto(texto: string): string | null {
  const t = semAcento(texto), codigo = CODIGO.exec(texto)?.[0];
  if (codigo) return codigo;
  if (!/\b(estoque|sacolas?)\b/.test(t) || /\b(os|maquinas?|clientes?|ordens?)\b/.test(t.replace(/\bos (rolamentos|parafusos|\w+s) (no|do|em) estoque/, ""))) return null;
  const p = palavrasDaPeca(texto);
  return p.some((x) => /[a-z]{3}/.test(x)) ? p.join(" ") : null;
}

/** Filtro para o banco, que diferencia acento: vogal e C viram "qualquer letra"; quem confere é `servePeca`. */
export const filtroSemAcento = (palavra: string): string => `%${palavra.replace(/[%_\\,()]/g, "").replace(/[aeiouc]/g, "_")}%`;
export const servePeca = (p: { codigo: string; nome: string }, palavras: string[]): boolean => {
  const nome = semAcento(`${p.nome} ${p.codigo}`);
  return palavras.every((x) => nome.includes(x));
};
