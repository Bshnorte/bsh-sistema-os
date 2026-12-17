"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirGestor } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { lerMetas } from "@/lib/gerencia";

/**
 * Metas do mês da página Gerência (gestor, 17/12/2026). Só o gestor; grava em
 * parametros_loja ("metas_gerencia") pelo servidor. Nada vai ao Bling.
 * Porcentagens digitadas como 90 (= 90%).
 */
export async function salvarMetas(form: FormData): Promise<void> {
  const gestor = await exigirGestor();
  const num = (k: string) => Number(String(form.get(k) ?? "").replace(/\./g, "").replace(",", "."));
  const metas = lerMetas({
    entrada: num("entrada"),
    aprovacao: num("aprovacao") / 100,
    ticket: num("ticket"),
    devolvidas: num("devolvidas") / 100,
    repositorio: num("repositorio") / 100,
  });
  const { error } = await clienteAdmin().from("parametros_loja").upsert({
    chave: "metas_gerencia",
    valor: metas,
    descricao: "Metas do mês da página Gerência (entrada, aprovação, ticket, destino das não aprovadas). Gestor, 17/12/2026.",
    atualizado_em: new Date().toISOString(),
    atualizado_por: gestor.id,
  });
  if (error) redirect("/gerencia?erro=metas");
  revalidatePath("/gerencia");
  redirect("/gerencia?ok=metas");
}
