"use server";

import type { Entradas } from "@/lib/entradas";
import { listarEntradas, marcar } from "@/lib/entradas-servidor";
import { usuarioAtual, type UsuarioAtual } from "@/lib/usuario";

// Aba Entradas da Chavinha (gestor, 26/12/2026): a Patricia e o gestor veem tudo; o PCP vê só as que esperam
// a nota, sem valor. Mais ninguém.
const quemVe = (u: UsuarioAtual): Entradas["ve"] => (u.perfil === "gestor" || /^patr[ií]cia\b/i.test(u.nome.trim()) ? "tudo" : u.perfil === "pcp" ? "nota" : null);

export async function lerEntradas(conferir = false): Promise<Entradas> {
  const eu = await usuarioAtual(), ve = quemVe(eu);
  if (!ve) return { ve, itens: [] };
  const itens = await listarEntradas(ve === "tudo", conferir && ve === "tudo");
  return { ve, itens: ve === "tudo" ? itens : itens.filter((i) => i.estado === "nota") };
}

export async function marcarEntrada(ids: number[], o: "nota" | "entrada" | "saida" | "voltar"): Promise<{ erro?: string }> {
  const eu = await usuarioAtual(), ve = quemVe(eu);
  if (!ve || (ve === "nota" && o !== "nota") || !["nota", "entrada", "saida", "voltar"].includes(o)) return { erro: "Você não pode marcar esta peça." };
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every((i) => Number.isSafeInteger(i) && i > 0)) return { erro: "Peça inválida. Atualize a tela." };
  try {
    await marcar(ids, o, { id: eu.id, nome: eu.nome });
    return {};
  } catch (e) {
    console.error("entradas marcar", e instanceof Error ? e.message : e);
    return { erro: "Não consegui salvar agora. Tente de novo." };
  }
}
