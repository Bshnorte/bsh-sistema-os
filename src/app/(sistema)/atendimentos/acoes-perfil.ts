"use server";

import { revalidatePath } from "next/cache";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { SITUACOES_OPORTUNIDADE, TIPOS_NOTA } from "@/lib/formatos";

export type EstadoPerfil = { erro?: string; ok?: string; vez?: number };

/** Anota no perfil do cliente (nota, preferência, reclamação, elogio, atenção ou oportunidade). */
export async function anotarCliente(_: EstadoPerfil, form: FormData): Promise<EstadoPerfil> {
  await usuarioAtual();
  const cliente = String(form.get("cliente_id") ?? "");
  const tipo = String(form.get("tipo_nota") ?? "nota");
  const texto = String(form.get("texto_nota") ?? "").trim();
  const produto = String(form.get("produto") ?? "").trim();
  if (!(TIPOS_NOTA as readonly string[]).includes(tipo)) return { erro: "Escolha o tipo da anotação." };
  if (tipo === "oportunidade" && produto.length < 2) return { erro: "Diga o produto que o cliente quer comprar." };
  if (tipo !== "oportunidade" && texto.length < 2) return { erro: "Escreva a anotação." };
  if (texto.length > 1000 || produto.length > 200) return { erro: "Texto muito longo." };
  const supabase = await clienteDaSessao();
  const { error } = await supabase.rpc("anotar_cliente", {
    p_cliente: cliente,
    p_tipo: tipo,
    p_texto: texto,
    p_produto: tipo === "oportunidade" ? produto : null,
  });
  if (error) return { erro: "Não foi possível salvar a anotação." };
  revalidatePath("/");
  revalidatePath("/clientes/[id]", "page");
  return { ok: tipo === "oportunidade" ? "Oportunidade anotada." : "Anotado no perfil.", vez: Date.now() };
}

/** Muda a situação de uma oportunidade (oferecida, aceitou, não quis agora). */
export async function mudarOportunidade(form: FormData): Promise<void> {
  await usuarioAtual();
  const nota = String(form.get("nota_id") ?? "");
  const situacao = String(form.get("situacao") ?? "");
  if (!(situacao in SITUACOES_OPORTUNIDADE)) return;
  const supabase = await clienteDaSessao();
  await supabase.rpc("mudar_status_oportunidade", { p_nota: nota, p_status: situacao });
  revalidatePath("/");
  revalidatePath("/clientes/[id]", "page");
}
