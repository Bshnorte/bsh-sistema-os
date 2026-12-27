"use server";

import { revalidatePath } from "next/cache";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirGestor } from "@/lib/usuario";

/** Quanto custa cada busca de peça. Pesa na escolha dos fornecedores da Lista de compra. */
export async function salvarFrete(valor: number): Promise<{ ok?: string; erro?: string }> {
  const eu = await exigirGestor(), frete = Math.round(Number(valor) * 100) / 100;
  if (!Number.isFinite(frete) || frete < 0 || frete > 1000) return { erro: "Diga um valor entre R$ 0 e R$ 1.000." };
  const { error } = await clienteAdmin().from("parametros_loja").upsert({
    chave: "compras", valor: { frete }, descricao: "Compra de peças: custo médio de cada busca no fornecedor", atualizado_em: new Date().toISOString(), atualizado_por: eu.id,
  });
  if (error) { console.error("frete da compra", error.message); return { erro: "Não consegui salvar agora. Tente de novo." }; }
  revalidatePath("/pcp", "layout");
  revalidatePath("/gerencia", "layout");
  return { ok: "Salvo. A escolha dos fornecedores já usa este valor." };
}
