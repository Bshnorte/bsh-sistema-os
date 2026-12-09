"use server";

import { revalidatePath } from "next/cache";
import { exigirGestor } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";

export type ItemPadrao = { os: number; funcao: string; modelo: string; tensao: string; marca: string; servico: number | null; origem: string };

/** Aplica de uma vez os nomes padrão conferidos pelo gestor. Só no nosso banco; nada vai ao Bling. */
export async function aplicarPadroes(itens: ItemPadrao[]): Promise<{ ok?: string; erro?: string }> {
  await exigirGestor();
  const validos = (Array.isArray(itens) ? itens : [])
    .filter((i) => Number.isSafeInteger(i?.os) && String(i.funcao ?? "").trim() && String(i.modelo ?? "").trim())
    .map((i) => ({
      os: i.os,
      funcao: String(i.funcao).trim().slice(0, 80),
      modelo: String(i.modelo).trim().slice(0, 80),
      tensao: ["127V", "220V", "bivolt", "bateria"].includes(i.tensao) ? i.tensao : null,
      marca: String(i.marca ?? "").trim().slice(0, 40) || null,
      servico: Number.isSafeInteger(i.servico) ? i.servico : null,
      origem: String(i.origem ?? "").slice(0, 80),
    }));
  if (validos.length === 0) return { erro: "Nenhuma máquina com função e modelo para aplicar." };
  const supabase = await clienteDaSessao();
  const { data, error } = await supabase.rpc("aplicar_padrao_os_bling", { p_itens: validos });
  if (error) return { erro: `Não consegui aplicar: ${error.message}` };
  revalidatePath("/hunter/padronizar");
  return { ok: `${data} máquina(s) com nome padrão aplicado.` };
}
