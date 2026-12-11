"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirGestor } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";

/**
 * Nome de um código de vendedor do Bling (valor inicial 9) e, se quiser, o usuário
 * do sistema que é esse vendedor (para o chip "Minhas"). Só o gestor; nada vai ao Bling.
 * Nome vazio apaga o nome (volta a mostrar o código).
 */
export async function salvarVendedor(form: FormData): Promise<void> {
  const gestor = await exigirGestor();
  const codigo = Number(form.get("codigo"));
  const nome = String(form.get("nome") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const usuario = String(form.get("usuario_id") ?? "").trim();
  if (!Number.isSafeInteger(codigo) || codigo <= 0) redirect("/painel?erro=vendedor");
  const admin = clienteAdmin();
  if (!nome) {
    const { error } = await admin.from("vendedores_bling").delete().eq("codigo", codigo);
    if (error) redirect("/painel?erro=vendedor");
  } else {
    const usuario_id = /^[0-9a-f-]{36}$/i.test(usuario) ? usuario : null;
    // Um usuário só pode ser um vendedor: tira de outro código antes.
    if (usuario_id) await admin.from("vendedores_bling").update({ usuario_id: null }).eq("usuario_id", usuario_id).neq("codigo", codigo);
    const { error } = await admin
      .from("vendedores_bling")
      .upsert({ codigo, nome, usuario_id, atualizado_em: new Date().toISOString(), atualizado_por: gestor.id });
    if (error) redirect("/painel?erro=vendedor");
  }
  revalidatePath("/painel");
  redirect("/painel?ok=vendedor#vendedores");
}
