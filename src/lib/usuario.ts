import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { supabaseConfigurado } from "@/lib/config";

export type Perfil = "gestor" | "vendedor" | "pcp";

export type UsuarioAtual = {
  id: string;
  nome: string;
  email: string;
  perfil: Perfil;
};

/**
 * Quem está logado agora. Confere o login no Supabase (getClaims valida
 * o token) e lê o cadastro em public.usuarios (pelo RLS, a pessoa só
 * enxerga o próprio). Sem login, cadastro ou com cadastro desativado,
 * manda para a tela de login.
 */
export const usuarioAtual = cache(async (): Promise<UsuarioAtual> => {
  if (!supabaseConfigurado()) redirect("/login");
  const supabase = await clienteDaSessao();
  const { data, error } = await supabase.auth.getClaims();
  const id = data?.claims?.sub;
  if (error || !id) {
    redirect("/login");
  }

  const { data: linha } = await supabase
    .from("usuarios")
    .select("id, nome, email, perfil, ativo")
    .eq("id", id)
    .maybeSingle();

  if (!linha || !linha.ativo) {
    await supabase.auth.signOut();
    redirect(`/login?aviso=${linha ? "inativo" : "sem-cadastro"}`);
  }

  return {
    id: linha.id,
    nome: linha.nome,
    email: linha.email,
    perfil: linha.perfil as Perfil,
  };
});

/** Para telas e ações só do gestor. Vendedor vai para o início. */
export async function exigirGestor(): Promise<UsuarioAtual> {
  const usuario = await usuarioAtual();
  if (usuario.perfil !== "gestor") {
    redirect("/?aviso=so-gestor");
  }
  return usuario;
}

/** Painel de OS e seus documentos têm valores: só gestor e vendedor. O PCP volta para a tela dele. */
export async function exigirComercial(): Promise<UsuarioAtual> {
  const usuario = await usuarioAtual();
  if (usuario.perfil === "pcp") redirect("/pcp");
  return usuario;
}

export const NOME_PERFIL: Record<Perfil, string> = {
  gestor: "Gestor",
  vendedor: "Vendedor",
  pcp: "PCP",
};

/** Telas da Oficina e do PCP (25/12/2026): gestor e PCP. */
export async function exigirOficina(): Promise<UsuarioAtual> {
  const usuario = await usuarioAtual();
  if (usuario.perfil !== "gestor" && usuario.perfil !== "pcp") redirect("/");
  return usuario;
}

/** PCP: Chavinha, Minha conta e, desde 25/12/2026, as telas do PCP e da Oficina. O Inventário confere a própria lista. */
export const TELAS_PCP = ["/conta", "/pcp", "/oficina", "/agenda-oficina", "/inventario"];
