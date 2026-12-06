"use server";

import { revalidatePath } from "next/cache";
import { clienteAdmin } from "@/lib/supabase/admin";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";

export type EstadoSenha = { erro?: string; ok?: string };

export async function trocarMinhaSenha(_a: EstadoSenha, form: FormData): Promise<EstadoSenha> {
  const eu = await usuarioAtual();
  const atual = String(form.get("atual") ?? "");
  const nova = String(form.get("nova") ?? "");
  const repetir = String(form.get("repetir") ?? "");

  if (nova.length < 8) return { erro: "A senha nova precisa de pelo menos 8 caracteres." };
  if (nova !== repetir) return { erro: "As duas senhas novas não são iguais." };
  if (nova === atual) return { erro: "A senha nova precisa ser diferente da atual." };

  const supabase = await clienteDaSessao();
  // Confere a senha atual antes de trocar.
  const { error: erroAtual } = await supabase.auth.signInWithPassword({ email: eu.email, password: atual });
  if (erroAtual) return { erro: "A senha atual está incorreta." };

  const { error } = await supabase.auth.updateUser({ password: nova });
  if (error) return { erro: "Não foi possível trocar a senha. Tente outra senha." };
  return { ok: "Senha trocada." };
}

export async function trocarMeuNome(_a: EstadoSenha, form: FormData): Promise<EstadoSenha> {
  const eu = await usuarioAtual();
  const nome = String(form.get("nome") ?? "").trim().replace(/\s+/g, " ");
  if (nome.length < 2 || nome.length > 120) return { erro: "Informe o nome (2 a 120 letras)." };
  // Só a própria linha, pelo servidor (a chave pública não altera nada).
  const { error } = await clienteAdmin()
    .from("usuarios")
    .update({ nome, atualizado_por: eu.id })
    .eq("id", eu.id);
  if (error) return { erro: "Não foi possível salvar o nome." };
  revalidatePath("/", "layout");
  return { ok: "Nome salvo." };
}
