"use server";

import { revalidatePath } from "next/cache";
import { exigirGestor, usuarioAtual } from "@/lib/usuario";
import { devolverOs, inviavelOs, justificarOs, ligarRevisao, liberarOs, revisarOs, salvarEnsinamento, salvarEstadoAcao } from "@/lib/revisao-ia-servidor";
import type { EstadoAcao } from "@/lib/riscos-revisao";

// Fila do consultor e relatório da revisão da IA (gestor, 17/12/2026).
// Liberar e Devolver mudam a situação da OS no Bling (nunca apagam). Liberar põe a OS em
// "Liberado para negociação": é aí que o robô do Make manda o orçamento ao cliente.

export type Retorno = { ok?: string; erro?: string };

async function quemPode() {
  const u = await usuarioAtual();
  if (u.perfil === "pcp") throw new Error("Sem acesso.");
  return u;
}

const idDe = (form: FormData) => {
  const id = Number(form.get("bling_id"));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

function atualizar(id: number) {
  revalidatePath("/consultor");
  revalidatePath(`/revisao-ia/${id}`);
}

export async function liberar(_: Retorno, form: FormData): Promise<Retorno> {
  const u = await quemPode();
  const id = idDe(form);
  if (!id) return { erro: "OS inválida." };
  const r = await liberarOs(id, u, String(form.get("motivo_gestor") ?? ""));
  atualizar(id);
  return r.ok ? { ok: r.msg } : { erro: r.erro };
}

/** Trava do REPROVADO: uma justificativa por ponto bloqueado (campos resposta_0, resposta_1...). */
export async function justificar(_: Retorno, form: FormData): Promise<Retorno> {
  const u = await quemPode();
  const id = idDe(form);
  if (!id) return { erro: "OS inválida." };
  const n = Math.min(Number(form.get("pontos")) || 0, 12);
  const respostas = Array.from({ length: n }, (_, i) => String(form.get(`resposta_${i}`) ?? ""));
  const r = await justificarOs(id, respostas, u);
  atualizar(id);
  return r.ok ? { ok: r.msg } : { erro: r.erro };
}

export async function devolver(_: Retorno, form: FormData): Promise<Retorno> {
  const u = await quemPode();
  const id = idDe(form);
  if (!id) return { erro: "OS inválida." };
  const r = await devolverOs(id, String(form.get("motivo") ?? ""), u);
  atualizar(id);
  return r.ok ? { ok: r.msg } : { erro: r.erro };
}

export async function inviavel(_: Retorno, form: FormData): Promise<Retorno> {
  const u = await quemPode();
  const id = idDe(form);
  if (!id) return { erro: "OS inválida." };
  const outro = String(form.get("outro") ?? "").trim();
  const r = await inviavelOs(id, outro || String(form.get("motivo") ?? ""), u);
  atualizar(id);
  return r.ok ? { ok: r.msg } : { erro: r.erro };
}

export async function revisarAgora(_: Retorno, form: FormData): Promise<Retorno> {
  const u = await quemPode();
  const id = idDe(form);
  if (!id) return { erro: "OS inválida." };
  const r = await revisarOs(id, { origem: "manual", usuarioId: u.id });
  atualizar(id);
  if (!r.ok) return { erro: `A revisão não saiu: ${r.erro}` };
  return { ok: `Revisão ${r.versao} pronta (${r.cor}).${r.movida ? " A OS foi para Aguardando consultor." : ""}${r.avisos.length ? ` Atenção: ${r.avisos.join(" ")}` : ""}` };
}

export async function ligarDesligar(form: FormData): Promise<void> {
  const u = await exigirGestor();
  await ligarRevisao(form.get("ligar") === "1", u.id);
  revalidatePath("/consultor");
}

/** Plano de ação do relatório (BSH Flow): só registra o estado no sistema; nada vai ao Bling nem ao cliente. */
export async function mudarEstadoAcao(d: { blingId: number; revisaoId: number | null; chave: string; texto: string; responsavel: string; estado: EstadoAcao; nota?: string }): Promise<Retorno> {
  const u = await quemPode();
  if (!Number.isSafeInteger(d.blingId) || d.blingId <= 0) return { erro: "OS inválida." };
  const r = await salvarEstadoAcao({ ...d, revisaoId: d.revisaoId ?? null, nota: d.nota?.trim() || null }, u.id);
  if ("erro" in r) return { erro: `Não consegui salvar: ${r.erro}` };
  revalidatePath(`/revisao-ia/${d.blingId}`);
  return { ok: "Salvo." };
}

/** Ensinar à IA (BSH Flow): registra decisão humana e motivo. Só entra nas revisões depois de validado pelo gestor. */
export async function ensinarIA(d: { blingId: number; revisaoId: number | null; equipamento: string; tipo: string; escopo: string; recomendacao: string; decisao: string; motivo: string }): Promise<Retorno> {
  const u = await quemPode();
  if (!Number.isSafeInteger(d.blingId) || d.blingId <= 0) return { erro: "OS inválida." };
  const r = await salvarEnsinamento(d, { id: u.id, perfil: u.perfil });
  if ("erro" in r) return { erro: r.erro };
  revalidatePath("/ia");
  return { ok: r.ok };
}
