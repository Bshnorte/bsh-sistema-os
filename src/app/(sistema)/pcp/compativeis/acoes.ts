"use server";

import { revalidatePath } from "next/cache";
import { exigirOficina } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { chaveCodigo } from "@/lib/makita";
import { avisarEquipe } from "@/lib/oficina-servidor";
import type { R } from "../acoes";

// Peças compatíveis (gestor, 25/12/2026): primeiro o Janderson confere, depois o Marcus aprova.

export async function sugerirCompativel(m: { original: string; compativel: string; nome: string; marca: string; motivo: string }): Promise<R> {
  const eu = await exigirOficina();
  const original = m.original.trim().slice(0, 60), compativel = m.compativel.trim().slice(0, 60), motivo = m.motivo.trim().slice(0, 500);
  if (!chaveCodigo(original) || !chaveCodigo(compativel) || !motivo) return { erro: "Preencha os dois códigos e por que serve." };
  if (chaveCodigo(original) === chaveCodigo(compativel)) return { erro: "Os dois códigos são iguais." };
  const { error } = await clienteAdmin().from("pecas_compativeis").insert({
    original, original_chave: chaveCodigo(original), compativel, compativel_chave: chaveCodigo(compativel), nome: m.nome.trim().slice(0, 200), marca: m.marca.trim().slice(0, 40), motivo, sugerida_por: eu.nome.split(" ")[0],
  });
  if (error?.code === "23505") return { erro: "Esta troca já foi sugerida. Procure pelo código." };
  if (error) return { erro: "Não consegui salvar agora." };
  revalidatePath("/pcp/compativeis");
  return { ok: "Sugestão salva. Falta o Janderson conferir." };
}

export async function responderCompativel(id: number, serve: boolean): Promise<R> {
  const eu = await exigirOficina();
  const admin = clienteAdmin();
  const { data: c } = await admin.from("pecas_compativeis").select("situacao, original, compativel").eq("id", id).maybeSingle();
  if (!c || !["janderson", "marcus"].includes(c.situacao)) return { erro: "Esta sugestão já foi respondida." };
  if (c.situacao === "marcus" && eu.perfil !== "gestor") return { erro: "Agora só o Marcus pode aprovar." };
  const agora = new Date().toISOString();
  const { data, error } = await admin.from("pecas_compativeis").update({
    situacao: !serve ? "nao_serve" : c.situacao === "janderson" ? "marcus" : "aprovada",
    ...(c.situacao === "janderson" ? { tecnico_em: agora } : { decidido_em: agora, decidido_por: eu.id }),
  }).eq("id", id).eq("situacao", c.situacao).select("id");
  if (error || !data?.length) return { erro: "Não consegui salvar. Atualize a tela." };
  if (serve && c.situacao === "janderson") await avisarEquipe("gestores", `Peça compatível: ${c.compativel} serve no lugar de ${c.original}, conferido na oficina. Falta a sua aprovação.`, { tela: "/pcp/compativeis" });
  revalidatePath("/pcp/compativeis");
  return { ok: !serve ? "Guardada como não serve." : c.situacao === "janderson" ? "Conferida. Falta o Marcus aprovar." : "Aprovada. Já aparece na lista de compra." };
}
