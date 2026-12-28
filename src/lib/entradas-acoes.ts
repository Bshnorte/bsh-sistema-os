"use server";

import type { Entradas } from "@/lib/entradas";
import { escolherContas } from "@/lib/compras-contas-servidor";
import { listarEntradas, marcar } from "@/lib/entradas-servidor";
import { podeVerFinanceiro } from "@/lib/financeiro-acesso";
import { quemVeEntradas as quemVe } from "@/lib/entradas";
import { usuarioAtual } from "@/lib/usuario";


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

/** "É esta" e "Não é esta" na conta a pagar de uma compra. Só guarda a ligação; o Bling não muda. */
export async function marcarConta(lote: number, fornecedor: string, contas: number[], sim: boolean): Promise<{ erro?: string }> {
  const eu = await usuarioAtual();
  if (quemVe(eu) !== "tudo" || !(await podeVerFinanceiro(eu))) return { erro: "Você não pode marcar esta conta." };
  if (!Array.isArray(contas) || !contas.length || contas.length > 20 || ![lote, ...contas].every((i) => Number.isSafeInteger(i) && i > 0) || typeof fornecedor !== "string" || !fornecedor || fornecedor.length > 80) return { erro: "Conta inválida. Atualize a lista." };
  try {
    return await escolherContas(lote, fornecedor, contas, Boolean(sim), eu.id);
  } catch (e) {
    console.error("contas das compras marcar", e instanceof Error ? e.message : e);
    return { erro: "Não consegui salvar agora. Tente de novo." };
  }
}
