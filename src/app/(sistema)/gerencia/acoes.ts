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

/**
 * Pista do passivo antigo (Central Gerencial G2, gestor 17/12/2026): marca ou desmarca
 * uma OS antiga como "conferida". Só o gestor; grava a lista em parametros_loja
 * ("passivo_conferidas"). Nada vai ao Bling.
 */
export async function marcarPassivoConferida(form: FormData): Promise<void> {
  const gestor = await exigirGestor();
  const id = Number(form.get("bling_id"));
  const marcar = String(form.get("marcar") ?? "") === "1";
  if (!Number.isFinite(id) || id <= 0) redirect("/gerencia?ver=passivo&erro=passivo");
  const admin = clienteAdmin();
  const { data } = await admin.from("parametros_loja").select("valor").eq("chave", "passivo_conferidas").maybeSingle();
  const atual = new Set<number>(Array.isArray(data?.valor) ? (data!.valor as unknown[]).map(Number).filter(Number.isFinite) : []);
  if (marcar) atual.add(id);
  else atual.delete(id);
  const { error } = await admin.from("parametros_loja").upsert({
    chave: "passivo_conferidas",
    valor: [...atual],
    descricao: "OS do passivo antigo (aberta no caminho aprovado há mais de 90 dias) já conferidas pelo gestor. Central Gerencial, 17/12/2026.",
    atualizado_em: new Date().toISOString(),
    atualizado_por: gestor.id,
  });
  if (error) redirect("/gerencia?ver=passivo&erro=passivo");
  revalidatePath("/gerencia");
  redirect("/gerencia?ver=passivo#lista");
}
