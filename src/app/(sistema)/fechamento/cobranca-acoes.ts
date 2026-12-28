"use server";

import { CHAVE_PIX, pixDaOs, type PixDaOs } from "@/lib/cobranca-servidor";
import { conferirChavePix } from "@/lib/pix";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirComercial, exigirGestor } from "@/lib/usuario";

/** Prévia do Pix: nada é mandado aqui. */
export async function prepararPix(blingId: number): Promise<PixDaOs> {
  await exigirComercial();
  return Number.isSafeInteger(blingId) && blingId > 0 ? pixDaOs(blingId) : { ok: false, erro: "OS inválida." };
}
/** Para onde vai o dinheiro: só o gestor muda, e fica anotado quem mudou. */
export async function salvarChavePix(p: { chave: string; nome: string; cidade: string }): Promise<{ ok: true } | { ok: false; erro: string }> {
  const eu = await exigirGestor(), c = conferirChavePix(p);
  if (!c.ok) return c;
  const { error } = await clienteAdmin().from("parametros_loja").upsert({ chave: CHAVE_PIX, valor: c.pix, descricao: "Chave Pix que recebe os pagamentos das OS (Central de Fechamento). Só o gestor muda.", atualizado_em: new Date().toISOString(), atualizado_por: eu.id });
  if (error) { console.error("[pix] salvar chave:", error.message); return { ok: false, erro: "Não consegui salvar. Tente de novo." }; }
  return { ok: true };
}
