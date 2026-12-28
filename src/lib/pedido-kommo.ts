// Pedido de preço ao fornecedor pelo Kommo (Marcus, 26/12/2026: "Sim, testando antes no meu celular").
// Núcleo sem servidor, testado contra um Kommo simulado em testes/pedido-kommo.mts.
//
// Não cria lead: usa o lead em que a conversa com o fornecedor já acontece, para o pedido não virar
// "máquina recebida" no funil das OS. Grava o texto no campo "Orcamento WhatsApp" e roda o
// Salesbot #4, que só envia.

import { CAMPO_MENSAGEM, lerLead, resumoResposta, rodarSalesbot, valorCampo, type PedidoKommo } from "./kommo-envio-nucleo.ts";

/** false desde 28/12/2026 (gestor: "ok ligar"): o pedido sai para o fornecedor, sempre com prévia e toque de uma pessoa.
 *  true volta ao ensaio: só o gestor manda, só para o celular dele, sem marcar nada como enviado. */
export const PEDIDO_EM_TESTE: boolean = false;

/** Contatos dos fornecedores no Kommo (conta olympio), conferidos em 26/12/2026: todos têm conversa de WhatsApp. */
export const CONTATO_FORNECEDOR: Record<string, number> = {
  "TV Lar": 13708192, Xavier: 10997524, ABA: 12936966, Gama: 12943396, ATD: 21538746, Santos: 14050574,
};

/** incerto = o Kommo não respondeu ao mandar: pode ter saído, então não dá para só repetir. */
export type ResultadoPedidoKommo = { ok: true } | { ok: false; incerto: boolean; motivo: string };

type Conversa = { entity_id?: number | null; entity_type?: string | null; updated_at?: number };

export async function enviarPedidoPeloKommo(pedido: PedidoKommo, contatoId: number, mensagem: string): Promise<ResultadoPedidoKommo> {
  const nao = (motivo: string, incerto = false): ResultadoPedidoKommo => ({ ok: false, incerto, motivo });
  // Com esta frase o salesbot mandaria também o Combinado do cliente.
  if (mensagem.includes("*Problema relatado:*")) return nao("O texto não pode ter \"*Problema relatado:*\".");
  let leadId: number;
  try {
    const t = await pedido(`/api/v4/talks?filter[contact_id][]=${contatoId}&limit=250`);
    if (t.status !== 200 && t.status !== 204) return nao(`Não consegui achar a conversa (${resumoResposta(t)}).`);
    const conversas = (t.json as { _embedded?: { talks?: Conversa[] } } | null)?._embedded?.talks ?? [];
    const ultima = conversas.filter((c) => c.entity_type === "lead" && c.entity_id).sort((a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0))[0];
    if (!ultima) return nao("Este contato não tem conversa no Kommo.");
    leadId = ultima.entity_id!;
    const r = await pedido(`/api/v4/leads/${leadId}`, { method: "PATCH", body: JSON.stringify({ custom_fields_values: [{ field_id: CAMPO_MENSAGEM, values: [{ value: mensagem }] }] }) });
    if (r.status < 200 || r.status >= 300) return nao(`Não consegui gravar o texto (${resumoResposta(r)}).`);
    if (valorCampo(await lerLead(pedido, leadId), CAMPO_MENSAGEM) !== mensagem) return nao("O Kommo gravou o texto diferente.");
  } catch (e) {
    return nao(e instanceof Error ? e.message : "erro inesperado");
  }
  try {
    await rodarSalesbot(pedido, leadId);
    return { ok: true };
  } catch (e) {
    const motivo = e instanceof Error ? e.message : "erro inesperado";
    // Recusa do Kommo (4xx) = não saiu. Demora ou erro do lado dele = não dá para saber.
    return nao(motivo, !/HTTP 4\d\d/.test(motivo));
  }
}
