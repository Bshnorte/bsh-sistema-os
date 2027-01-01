"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirGestor, type Perfil } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { liberarFinanceiro } from "@/lib/financeiro-acesso";
import { liberarHunter } from "@/lib/hunter-acesso";
import { ETAPAS, type Etapa } from "@/lib/lista-comercial";
import { gravarEtapa } from "@/lib/lista-comercial-servidor";

export type EstadoForm = {
  erro?: string;
  ok?: string;
  /** O que foi digitado, para não sumir num erro. */
  valores?: { nome: string; email: string; perfil: string; senha: string };
  /** Dados para passar ao novo usuário (só na tela do gestor). */
  criado?: { nome: string; email: string; senha: string };
};

const SENHA_MINIMA = 8;
const BLOQUEIO = "876000h"; // ~100 anos: desativado até o gestor reativar

function perfilValido(valor: unknown): valor is Perfil {
  return valor === "gestor" || valor === "vendedor" || valor === "pcp";
}

function emailValido(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function voltar(tipo: "ok" | "erro", texto: string): never {
  revalidatePath("/usuarios");
  redirect(`/usuarios?${tipo}=${encodeURIComponent(texto)}`);
}

export async function criarUsuario(_a: EstadoForm, form: FormData): Promise<EstadoForm> {
  const gestor = await exigirGestor();

  const nome = String(form.get("nome") ?? "").trim().replace(/\s+/g, " ");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const perfil = form.get("perfil");
  const senha = String(form.get("senha") ?? "");

  const valores = { nome, email, perfil: String(perfil ?? ""), senha };
  if (nome.length < 2 || nome.length > 120) return { erro: "Escreva o nome da pessoa (pelo menos 2 letras).", valores };
  if (!emailValido(email)) return { erro: "Confira o e-mail: precisa ser completo, por exemplo joao@bshnorte.com.", valores };
  if (!perfilValido(perfil)) return { erro: "Toque em Vendedor, PCP ou Gestor.", valores };
  if (senha.length < SENHA_MINIMA) return { erro: `A senha provisória precisa de pelo menos ${SENHA_MINIMA} letras ou números.`, valores };

  const admin = clienteAdmin();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: senha,
    email_confirm: true,
    user_metadata: { nome },
    app_metadata: { perfil },
  });
  if (error || !data.user) {
    const jaExiste = /already|registered|exists/i.test(error?.message ?? "");
    return {
      erro: jaExiste
        ? "Esse e-mail já tem acesso (veja na lista abaixo). Use outro e-mail, ou na lista clique em \"Senha nova\" ou \"Reativar\"."
        : "Não foi possível criar o acesso agora. Tente de novo em instantes.",
      valores,
    };
  }

  // O cadastro em public.usuarios nasce pelo gatilho do banco; aqui
  // registramos quem criou e garantimos nome e perfil escolhidos.
  const { error: erroCadastro } = await admin
    .from("usuarios")
    .update({ nome, perfil, criado_por: gestor.id, atualizado_por: gestor.id })
    .eq("id", data.user.id);
  if (erroCadastro) {
    return { erro: "O login foi criado, mas o cadastro não foi completado. Confira a lista abaixo." };
  }

  revalidatePath("/usuarios");
  return { ok: `Acesso criado para ${nome}.`, criado: { nome, email, senha } };
}

export async function mudarPerfil(form: FormData) {
  const gestor = await exigirGestor();
  const id = String(form.get("id") ?? "");
  const perfil = form.get("perfil");
  if (!id || !perfilValido(perfil)) voltar("erro", "Pedido inválido.");
  if (id === gestor.id) voltar("erro", "Você não pode mudar o seu próprio perfil (evita ficar sem gestor).");

  const admin = clienteAdmin();
  const { error } = await admin
    .from("usuarios")
    .update({ perfil, atualizado_por: gestor.id })
    .eq("id", id);
  if (error) voltar("erro", "Não foi possível mudar o perfil.");
  await admin.auth.admin.updateUserById(id, { app_metadata: { perfil } });
  voltar("ok", "Perfil alterado.");
}

export async function alternarAtivo(form: FormData) {
  const gestor = await exigirGestor();
  const id = String(form.get("id") ?? "");
  const ativar = form.get("ativar") === "sim";
  if (!id) voltar("erro", "Pedido inválido.");
  if (id === gestor.id) voltar("erro", "Você não pode desativar o seu próprio acesso.");

  const admin = clienteAdmin();
  const { error } = await admin
    .from("usuarios")
    .update({ ativo: ativar, atualizado_por: gestor.id })
    .eq("id", id);
  if (error) voltar("erro", "Não foi possível alterar o acesso.");

  // Bloqueia (ou libera) também o login no Supabase.
  const { error: erroLogin } = await admin.auth.admin.updateUserById(id, {
    ban_duration: ativar ? "none" : BLOQUEIO,
  });
  if (erroLogin) voltar("erro", "O cadastro mudou, mas o login não foi atualizado. Tente de novo.");
  voltar("ok", ativar ? "Acesso reativado." : "Acesso desativado.");
}

/** Financeiro na Chavinha: liberado pessoa a pessoa (gestor, 25/12/2026). */
export async function alternarFinanceiro(form: FormData) {
  const gestor = await exigirGestor();
  const id = String(form.get("id") ?? "");
  const liberar = form.get("liberar") === "sim";
  if (!/^[0-9a-f-]{36}$/i.test(id)) voltar("erro", "Pedido inválido.");
  try { await liberarFinanceiro(id, liberar, gestor.id); } catch { voltar("erro", "Não foi possível mudar quem vê o financeiro. Tente de novo."); }
  voltar("ok", liberar ? "Financeiro liberado." : "Financeiro fechado para esta pessoa.");
}

/** Hunter para um vendedor: liberado pessoa a pessoa (gestor, 29/12/2026). */
export async function alternarHunter(form: FormData) {
  const gestor = await exigirGestor();
  const id = String(form.get("id") ?? "");
  const liberar = form.get("liberar") === "sim";
  if (!/^[0-9a-f-]{36}$/i.test(id)) voltar("erro", "Pedido inválido.");
  try { await liberarHunter(id, liberar, gestor.id); } catch { voltar("erro", "Não foi possível mudar quem usa o Hunter. Tente de novo."); }
  voltar("ok", liberar ? "Hunter liberado. A pessoa já vê \"Hunter\" no menu quando abrir ou atualizar a tela." : "Hunter fechado para esta pessoa.");
}

/** Como a lista diária do Neto é enviada (gestor, 27/12/2026). */
export async function mudarListaDiaria(form: FormData) {
  const gestor = await exigirGestor();
  const etapa = String(form.get("etapa") ?? "");
  if (!Object.hasOwn(ETAPAS, etapa)) voltar("erro", "Pedido inválido.");
  try { await gravarEtapa(Number(etapa) as Etapa, gestor.id); } catch { voltar("erro", "Não foi possível mudar a lista diária. Tente de novo."); }
  voltar("ok", `Lista diária do Neto: ${ETAPAS[Number(etapa) as Etapa]}.`);
}

export async function definirSenhaNova(_a: EstadoForm, form: FormData): Promise<EstadoForm> {
  await exigirGestor();
  const id = String(form.get("id") ?? "");
  const senha = String(form.get("senha") ?? "");
  if (!id) return { erro: "Pedido inválido." };
  if (senha.length < SENHA_MINIMA) return { erro: `Pelo menos ${SENHA_MINIMA} caracteres.` };

  const admin = clienteAdmin();
  const { error } = await admin.auth.admin.updateUserById(id, { password: senha });
  if (error) return { erro: "Não foi possível trocar a senha." };
  return { ok: "Senha provisória definida. Passe pessoalmente." };
}
