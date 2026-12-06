"use server";

import { redirect } from "next/navigation";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { supabaseConfigurado } from "@/lib/config";

export type EstadoLogin = { erro?: string; email?: string };

export async function entrar(_anterior: EstadoLogin, form: FormData): Promise<EstadoLogin> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const senha = String(form.get("senha") ?? "");

  if (!supabaseConfigurado()) {
    return { erro: "O sistema ainda não está ligado ao banco de dados.", email };
  }
  if (!email || !senha) {
    return { erro: "Preencha e-mail e senha.", email };
  }

  const supabase = await clienteDaSessao();
  const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
  if (error) {
    // Mensagem única: não revela se o e-mail existe.
    return { erro: "E-mail ou senha incorretos, ou acesso desativado.", email };
  }
  redirect("/");
}

export async function sair() {
  if (supabaseConfigurado()) {
    const supabase = await clienteDaSessao();
    await supabase.auth.signOut();
  }
  redirect("/login");
}
