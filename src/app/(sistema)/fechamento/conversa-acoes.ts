"use server";

import { CHAVE_ENVIO } from "@/lib/conversa-kommo-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirGestor } from "@/lib/usuario";

/** Liga ou desliga o envio a clientes por esta tela, para a loja toda. Só o gestor; vale já na próxima mensagem. */
export async function mudarEnvioAClientes(ligado: boolean): Promise<{ ok: true } | { ok: false; erro: string }> {
  const eu = await exigirGestor();
  const { error } = await clienteAdmin().from("parametros_loja").upsert({
    chave: CHAVE_ENVIO, valor: { clientes: ligado === true }, descricao: "Envio de mensagens a clientes pela Central de Fechamento (liga e desliga). Só o gestor muda.",
    atualizado_em: new Date().toISOString(), atualizado_por: eu.id,
  });
  if (error) { console.error("[conversa] mudar o envio:", error.message); return { ok: false, erro: "Não consegui salvar. Tente de novo." }; }
  return { ok: true };
}
