"use server";

import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { lerEstimativa, type RespostaEstimativa } from "@/lib/estimativa-servidor";
import { CAPACIDADE_MAX, CAPACIDADE_MIN } from "@/lib/agenda-orcamento";

// Estimativa do modelo e capacidade de orçamentos (gestor, 16/12/2026). Nada vai ao Bling.

/** Estimativa de gasto do modelo escrito/escolhido na entrada. */
export async function estimativaDoModelo(modelo: string): Promise<RespostaEstimativa> {
  await usuarioAtual();
  const texto = String(modelo ?? "").slice(0, 120);
  if (texto.replace(/[^0-9A-Za-z]/g, "").length < 3) return { tipo: "nada" };
  return lerEstimativa(texto);
}

/** Orçamentos por dia: só o gestor muda. */
export async function salvarCapacidade(porDia: number): Promise<{ ok: boolean; erro?: string }> {
  const eu = await usuarioAtual();
  if (eu.perfil !== "gestor") return { ok: false, erro: "Só o gestor muda a capacidade." };
  const n = Math.round(Number(porDia));
  if (!Number.isInteger(n) || n < CAPACIDADE_MIN || n > CAPACIDADE_MAX) return { ok: false, erro: "Valor fora do limite." };
  const { error } = await clienteAdmin()
    .from("parametros_loja")
    .update({ valor: { por_dia: n }, atualizado_em: new Date().toISOString(), atualizado_por: eu.id })
    .eq("chave", "orcamento_capacidade");
  return error ? { ok: false, erro: "Não consegui gravar (a atualização do banco de 16/12 foi aplicada?)." } : { ok: true };
}
