// Pedido de preço ao fornecedor pelo Kommo (Marcus, 26/12/2026: "Sim, testando antes no meu celular").
// Núcleo sem servidor, testado contra um Kommo simulado em testes/pedido-kommo.mts.
//
// Responde na conversa aberta do fornecedor. Não cria lead. Na reserva, usa o lead em que a conversa já acontece, para o pedido
// não virar "máquina recebida" no funil das OS: grava o texto no campo "Orcamento WhatsApp" e roda o Salesbot #4, que só envia.

import { lerTalks, responder, type TalkLida } from "./conversa-kommo.ts";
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

/** Quanto esperar, em ms, antes de cada conferência da entrega. */
const ESPERAS = [1500, 3500];

/**
 * Um contato pode ter mais de uma conversa aberta, e uma delas com número errado (Gama, 28/12/2026: o pedido foi para o número
 * errado e a tela disse que saiu). Por isso manda na conversa aberta em que o fornecedor escreveu por último, e confere a entrega.
 * O salesbot, que escolhe a conversa sozinho, fica só para quando não há conversa assim ou a cota do mês acabou.
 */
export async function enviarPedidoPeloKommo(pedido: PedidoKommo, contatoId: number, mensagem: string, esperas = ESPERAS): Promise<ResultadoPedidoKommo> {
  const nao = (motivo: string, incerto = false): ResultadoPedidoKommo => ({ ok: false, incerto, motivo });
  // Com esta frase o salesbot mandaria também o Combinado do cliente.
  if (mensagem.includes("*Problema relatado:*")) return nao("O texto não pode ter \"*Problema relatado:*\".");
  const antes = await lerTalks(pedido, [contatoId]);
  if (!antes.ok) return nao(antes.motivo);
  const ouviu = (t: TalkLida) => Math.max(0, ...(t.mensagens ?? []).filter((m) => m.doCliente).map((m) => m.quando));
  const viva = antes.talks.filter((t) => t.aberta && ouviu(t)).sort((a, b) => ouviu(b) - ouviu(a))[0];
  const direto = viva ? await responder(pedido, viva.talk, mensagem, null) : null;
  if (direto && !direto.ok && !direto.semCota) return nao(direto.motivo, direto.incerto);
  if (!direto?.ok) {
    const r = await peloRobo(pedido, antes.talks.find((t) => t.lead)?.lead ?? null, mensagem);
    if (!r.ok) return r;
  }
  // Aceitar não é entregar: o erro de "número sem WhatsApp" aparece na mensagem, segundos depois.
  const velhas = new Set(antes.talks.flatMap((t) => (t.mensagens ?? []).map((m) => m.id)));
  for (const ms of esperas) {
    await new Promise((r) => setTimeout(r, ms));
    const depois = await lerTalks(pedido, [contatoId]);
    const minha = depois.ok ? depois.talks.flatMap((t) => t.mensagens ?? []).find((m) => !m.doCliente && !velhas.has(m.id) && ((direto?.ok && m.id === direto.id) || m.texto === mensagem.trim())) : undefined;
    if (minha?.entrega === "erro") return nao("a mensagem não chegou ao WhatsApp do fornecedor. Confira o número dele no Kommo.");
    if (minha?.entrega === "entregue" || minha?.entrega === "lida") break;
  }
  return { ok: true };
}

async function peloRobo(pedido: PedidoKommo, leadId: number | null, mensagem: string): Promise<ResultadoPedidoKommo> {
  const nao = (motivo: string, incerto = false): ResultadoPedidoKommo => ({ ok: false, incerto, motivo });
  if (!leadId) return nao("Este contato não tem conversa no Kommo.");
  try {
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
