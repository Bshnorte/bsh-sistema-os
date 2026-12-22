"use server";

import { revalidatePath } from "next/cache";
import { exigirGestor } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { buscarOs, buscarPeca, detalharMaquina, type BuscaOs, type BuscaPeca, type DetalheMaquina } from "./dados";

/** "Usei esta peça" (ou desfazer). Só no nosso banco: não dá baixa e nada vai ao Bling. */
export async function marcarPecaUsada(os: number, codigo: string, usada: boolean, destino: number | null = null): Promise<{ erro?: string }> {
  await exigirGestor();
  if (!Number.isSafeInteger(os) || !String(codigo ?? "").trim()) return { erro: "Peça inválida." };
  const supabase = await clienteDaSessao();
  const { error } = await supabase.rpc("marcar_peca_usada", {
    p_os: os, p_codigo: String(codigo).trim().slice(0, 60), p_usada: Boolean(usada),
    p_destino: Number.isSafeInteger(destino) ? destino : null,
  });
  if (error) return { erro: `Não consegui marcar: ${error.message}` };
  revalidatePath("/hunter");
  return {};
}

/** Máquinas da loja que usam a peça (só leitura). */
export async function procurarPeca(codigo: string): Promise<BuscaPeca> {
  await exigirGestor();
  return buscarPeca(String(codigo ?? ""));
}

/** A máquina de uma OS, as peças que ela pede e as doadoras (só leitura). */
export async function procurarOs(numero: string): Promise<BuscaOs | null> {
  await exigirGestor();
  return buscarOs(String(numero ?? ""));
}

/** Peças pedidas e boas prováveis de uma máquina (só leitura). */
export async function verMaquina(os: number, modelo: string, tensao: string): Promise<DetalheMaquina | null> {
  await exigirGestor();
  return Number.isSafeInteger(os) ? detalharMaquina(os, String(modelo ?? "").slice(0, 80), String(tensao ?? "").slice(0, 20)) : null;
}
