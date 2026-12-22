// Envio da cotação pelo Kommo (Marcus, 22/12/2026). Núcleo sem servidor (recebe a função que fala
// com o Kommo), testado contra um Kommo simulado em testes/cotacao-kommo.mts.
//
// Igual às boas-vindas: lead "COTAÇÃO <código>" no funil OS / Oficina (etapa Máquina recebida),
// ligado ao contato; texto no campo "Orcamento WhatsApp"; Salesbot #4 (61882), que só envia.
// O texto NUNCA leva "*Problema relatado:*" (senão o robô mandaria também o campo do Combinado).

import {
  CAMPO_MENSAGEM, ETAPA_MAQUINA_RECEBIDA, FUNIL_OS, lerLead, resumoResposta, rodarSalesbot, valorCampo,
  type Passo, type PedidoKommo, type ResultadoEnvio,
} from "./kommo-envio-nucleo.ts";

export const nomeLeadCotacao = (codigo: string) => `COTAÇÃO ${codigo}`;

type LeadApi = { id: number; name?: string; pipeline_id?: number; custom_fields_values?: { field_id?: number; values?: { value?: unknown }[] }[] | null; _embedded?: { contacts?: { id: number }[] } };
const ok2xx = (s: number) => s >= 200 && s < 300;

export type PedidoCotacaoKommo = { codigo: string; contatoKommoId: number; mensagem: string; reenviar: boolean };

export async function enviarCotacaoPeloKommo(pedido: PedidoKommo, p: PedidoCotacaoKommo): Promise<ResultadoEnvio> {
  const passos: Passo[] = [];
  let leadId: number | null = null;
  const falha = (nome: string, e: unknown): ResultadoEnvio => {
    passos.push({ nome, ok: false, detalhe: e instanceof Error ? e.message : "erro inesperado" });
    return { ok: false, leadId, passos };
  };
  if (p.mensagem.includes("*Problema relatado:*")) return falha("Texto", new Error("O texto não pode ter \"*Problema relatado:*\". Nada enviado."));
  const nome = nomeLeadCotacao(p.codigo);

  try {
    const r = await pedido(`/api/v4/leads?query=${encodeURIComponent(nome)}&with=contacts&limit=50`);
    if (r.status !== 204 && !ok2xx(r.status)) throw new Error(`Busca do lead falhou (${resumoResposta(r)})`);
    const leads = r.status === 204 ? [] : ((r.json as { _embedded?: { leads?: LeadApi[] } })._embedded?.leads ?? [])
      .filter((l) => (l.name ?? "").trim() === nome && l.pipeline_id === FUNIL_OS);
    const doContato = leads.filter((l) => (l._embedded?.contacts ?? []).some((c) => c.id === p.contatoKommoId));
    if (leads.length > doContato.length) return falha("Lead da cotação", new Error(`Já existe lead "${nome}" em outro contato. Nada enviado.`));
    if (doContato.length > 1) return falha("Lead da cotação", new Error(`Há ${doContato.length} leads "${nome}" neste contato. Junte no Kommo antes.`));
    if (doContato[0]) {
      leadId = doContato[0].id;
      if (valorCampo(doContato[0], CAMPO_MENSAGEM).trim() === p.mensagem.trim() && !p.reenviar) {
        passos.push({ nome: "Lead da cotação", ok: false, detalhe: `O lead ${leadId} já tem esta mesma cotação (provavelmente já foi enviada). Nada enviado. Use "Enviar de novo" para repetir.` });
        return { ok: false, leadId, passos, jaEnviada: true };
      }
      passos.push({ nome: "Lead da cotação", ok: true, detalhe: `Usei o lead que já existia (${leadId}).` });
    } else {
      const c = await pedido("/api/v4/leads", {
        method: "POST",
        body: JSON.stringify([{ name: nome, pipeline_id: FUNIL_OS, status_id: ETAPA_MAQUINA_RECEBIDA, _embedded: { contacts: [{ id: p.contatoKommoId }] } }]),
      });
      const id = (c.json as { _embedded?: { leads?: { id: number }[] } } | null)?._embedded?.leads?.[0]?.id;
      if (!ok2xx(c.status) || !id) throw new Error(`Criar o lead falhou (${resumoResposta(c)})`);
      leadId = id;
      passos.push({ nome: "Lead da cotação", ok: true, detalhe: `Lead ${leadId} criado.` });
    }
  } catch (e) {
    return falha("Lead da cotação", e);
  }

  try {
    const r = await pedido(`/api/v4/leads/${leadId}`, { method: "PATCH", body: JSON.stringify({ custom_fields_values: [{ field_id: CAMPO_MENSAGEM, values: [{ value: p.mensagem }] }] }) });
    if (!ok2xx(r.status)) throw new Error(`Gravar o texto no lead falhou (${resumoResposta(r)})`);
    const lido = await lerLead(pedido, leadId);
    if (valorCampo(lido, CAMPO_MENSAGEM) !== p.mensagem) return falha("Texto no lead", new Error("O Kommo gravou o texto diferente do enviado (emoji apagado?). Nada enviado."));
    passos.push({ nome: "Texto no lead", ok: true, detalhe: "Cotação gravada e relida igual." });
  } catch (e) {
    return falha("Texto no lead", e);
  }

  try {
    const r = await rodarSalesbot(pedido, leadId);
    passos.push({ nome: "Envio", ok: true, detalhe: `Salesbot #4 rodado (${r}).` });
  } catch (e) {
    return falha("Envio", e);
  }
  return { ok: true, leadId, passos };
}
