// Envio das boas-vindas pelo Kommo SEM o Make (núcleo, sem servidor: recebe a função que fala com
// o Kommo, para poder ser testado contra um Kommo simulado em testes/kommo-envio.mts).
//
// Faz o mesmo que o Make faz hoje: acha ou cria o lead "OS nnnnn" no funil OS / Oficina, na etapa
// Máquina recebida, ligado ao contato; grava a 1ª mensagem no campo "Orcamento WhatsApp" (1245748)
// e o Combinado no campo "Resposta robo" (1245829); roda o Salesbot #4 (61882), que só envia.
// NUNCA move o lead para "Orçamento enviado" (essa etapa já dispara o mesmo salesbot sozinha).

import { nomeLeadOs } from "./mensagens-cliente.ts";

export const FUNIL_OS = 14781247;
export const ETAPA_MAQUINA_RECEBIDA = 114219855;
export const CAMPO_MENSAGEM = 1245748; // "Orcamento WhatsApp"
export const CAMPO_COMBINADO = 1245829; // "Resposta robo"
export const SALESBOT_BOAS_VINDAS = 61882; // Salesbot #4

export type RespostaKommo = { status: number; json: unknown; texto: string };
export type PedidoKommo = (caminho: string, init?: { method?: string; body?: string }) => Promise<RespostaKommo>;
export type Passo = { nome: string; ok: boolean; detalhe: string };

type CampoApi = { field_id?: number; values?: { value?: unknown }[] };
type LeadApi = {
  id: number; name?: string; pipeline_id?: number; status_id?: number;
  custom_fields_values?: CampoApi[] | null;
  _embedded?: { contacts?: { id: number }[] };
};

/** Resumo curto da resposta do Kommo para guardar/mostrar (sem token). */
export function resumoResposta(r: RespostaKommo): string {
  const t = r.texto.replace(/\s+/g, " ").trim().slice(0, 300);
  return `HTTP ${r.status}${t ? `: ${t}` : ""}`;
}

const ok2xx = (r: RespostaKommo) => r.status >= 200 && r.status < 300;

export function valorCampo(lead: LeadApi, campo: number): string {
  const f = (lead.custom_fields_values ?? []).find((c) => c.field_id === campo);
  return String(f?.values?.[0]?.value ?? "");
}

export type LeadsDaOs = { doContato: LeadApi[]; deOutros: LeadApi[] };

/** Leads com o nome exato "OS nnnnn" no funil OS / Oficina, separados por contato. */
export async function leadsDaOs(pedido: PedidoKommo, numero: string, contatoId: number): Promise<LeadsDaOs> {
  const nome = nomeLeadOs(numero);
  const r = await pedido(`/api/v4/leads?query=${encodeURIComponent(nome)}&with=contacts&limit=50`);
  if (r.status === 204) return { doContato: [], deOutros: [] };
  if (!ok2xx(r)) throw new Error(`Busca do lead falhou (${resumoResposta(r)})`);
  const leads = ((r.json as { _embedded?: { leads?: LeadApi[] } })._embedded?.leads ?? [])
    .filter((l) => (l.name ?? "").trim() === nome && l.pipeline_id === FUNIL_OS);
  const doContato = leads.filter((l) => (l._embedded?.contacts ?? []).some((c) => c.id === contatoId));
  return { doContato, deOutros: leads.filter((l) => !doContato.includes(l)) };
}

export async function criarLeadOs(pedido: PedidoKommo, numero: string, contatoId: number): Promise<number> {
  const r = await pedido("/api/v4/leads", {
    method: "POST",
    body: JSON.stringify([{ name: nomeLeadOs(numero), pipeline_id: FUNIL_OS, status_id: ETAPA_MAQUINA_RECEBIDA, _embedded: { contacts: [{ id: contatoId }] } }]),
  });
  const id = (r.json as { _embedded?: { leads?: { id: number }[] } } | null)?._embedded?.leads?.[0]?.id;
  if (!ok2xx(r) || !id) throw new Error(`Criar o lead falhou (${resumoResposta(r)})`);
  return id;
}

export async function gravarMensagensNoLead(pedido: PedidoKommo, leadId: number, mensagem: string, combinado: string): Promise<void> {
  const r = await pedido(`/api/v4/leads/${leadId}`, {
    method: "PATCH",
    // Sem Combinado (garantia): só o 1º campo. O salesbot só manda o 2º campo quando a 1ª
    // mensagem tem "*Problema relatado:*" (formato normal), então o antigo não sai.
    body: JSON.stringify({
      custom_fields_values: [
        { field_id: CAMPO_MENSAGEM, values: [{ value: mensagem }] },
        ...(combinado ? [{ field_id: CAMPO_COMBINADO, values: [{ value: combinado }] }] : []),
      ],
    }),
  });
  if (!ok2xx(r)) throw new Error(`Gravar o texto no lead falhou (${resumoResposta(r)})`);
}

export async function lerLead(pedido: PedidoKommo, leadId: number): Promise<LeadApi> {
  const r = await pedido(`/api/v4/leads/${leadId}`);
  if (!ok2xx(r)) throw new Error(`Ler o lead falhou (${resumoResposta(r)})`);
  return r.json as LeadApi;
}

export async function rodarSalesbot(pedido: PedidoKommo, leadId: number, botId = SALESBOT_BOAS_VINDAS): Promise<string> {
  const r = await pedido("/api/v2/salesbot/run", { method: "POST", body: JSON.stringify([{ bot_id: botId, entity_id: leadId, entity_type: 2 }]) });
  if (!ok2xx(r)) throw new Error(`Rodar o salesbot falhou (${resumoResposta(r)})`);
  return resumoResposta(r);
}

/** Mensagens que saíram pelo chat (eventos "outgoing_chat_message") do lead ou do contato desde um instante. */
export async function mensagensQueSairam(pedido: PedidoKommo, leadId: number, contatoId: number, desdeSegundos: number): Promise<number> {
  const ids = new Set<string>();
  for (const [entidade, id] of [["lead", leadId], ["contact", contatoId]] as const) {
    const r = await pedido(`/api/v4/events?filter[type][]=outgoing_chat_message&filter[entity][]=${entidade}&filter[entity_id][]=${id}&filter[created_at][from]=${desdeSegundos}&limit=50`);
    if (r.status === 204) continue;
    if (!ok2xx(r)) throw new Error(`Ler os envios falhou (${resumoResposta(r)})`);
    for (const e of (r.json as { _embedded?: { events?: { id: string | number }[] } })._embedded?.events ?? []) ids.add(String(e.id));
  }
  return ids.size;
}

export type PedidoEnvio = {
  numero: string;
  contatoKommoId: number;
  mensagem: string;
  combinado: string;
  /** Lead já tem esta mesma mensagem gravada: só envia de novo se pedido. */
  reenviar: boolean;
};
export type ResultadoEnvio = { ok: boolean; leadId: number | null; passos: Passo[]; jaEnviada?: boolean };

/** Lead + texto + salesbot, parando no 1º erro. Cada passo diz o que o Kommo respondeu. */
export async function enviarBoasVindasPeloKommo(pedido: PedidoKommo, p: PedidoEnvio): Promise<ResultadoEnvio> {
  const passos: Passo[] = [];
  let leadId: number | null = null;
  const falha = (nome: string, e: unknown): ResultadoEnvio => {
    passos.push({ nome, ok: false, detalhe: e instanceof Error ? e.message : "erro inesperado" });
    return { ok: false, leadId, passos };
  };

  try {
    const { doContato, deOutros } = await leadsDaOs(pedido, p.numero, p.contatoKommoId);
    if (doContato.length > 1) return falha("Lead da OS", new Error(`Há ${doContato.length} leads "${nomeLeadOs(p.numero)}" neste contato (${doContato.map((l) => l.id).join(", ")}). Junte no Kommo antes.`));
    if (deOutros.length > 0) return falha("Lead da OS", new Error(`Já existe lead "${nomeLeadOs(p.numero)}" em outro contato (${deOutros.map((l) => l.id).join(", ")}). Nada enviado.`));
    if (doContato[0]) {
      leadId = doContato[0].id;
      if (valorCampo(doContato[0], CAMPO_MENSAGEM).trim() === p.mensagem.trim() && !p.reenviar) {
        passos.push({ nome: "Lead da OS", ok: false, detalhe: `O lead ${leadId} já tem estas boas-vindas gravadas (provavelmente já foram enviadas). Nada enviado. Marque "Enviar de novo" para repetir.` });
        return { ok: false, leadId, passos, jaEnviada: true };
      }
      passos.push({ nome: "Lead da OS", ok: true, detalhe: `Usei o lead que já existia (${leadId}).` });
    } else {
      leadId = await criarLeadOs(pedido, p.numero, p.contatoKommoId);
      passos.push({ nome: "Lead da OS", ok: true, detalhe: `Lead ${leadId} criado em Máquina recebida.` });
    }
  } catch (e) {
    return falha("Lead da OS", e);
  }

  try {
    await gravarMensagensNoLead(pedido, leadId, p.mensagem, p.combinado);
    const lido = await lerLead(pedido, leadId);
    const iguais = valorCampo(lido, CAMPO_MENSAGEM) === p.mensagem && (!p.combinado || valorCampo(lido, CAMPO_COMBINADO) === p.combinado);
    if (!iguais) return falha("Texto no lead", new Error("O Kommo gravou o texto diferente do enviado (emoji apagado?). Salesbot não rodado."));
    passos.push({ nome: "Texto no lead", ok: true, detalhe: p.combinado ? "Boas-vindas e Combinado gravados e relidos iguais." : "Boas-vindas (sem Combinado) gravada e relida igual." });
  } catch (e) {
    return falha("Texto no lead", e);
  }

  try {
    const r = await rodarSalesbot(pedido, leadId);
    passos.push({ nome: "Salesbot #4", ok: true, detalhe: `Kommo aceitou (${r}).` });
  } catch (e) {
    return falha("Salesbot #4", e);
  }
  return { ok: true, leadId, passos };
}

// ---------------- orçamento ----------------
// Como o Make: grava o orçamento no campo "Orcamento WhatsApp" e leva o lead para "Orçamento
// enviado"; a automação do funil roda o Salesbot #4 sozinha nessa etapa. Por isso o sistema NÃO
// roda o salesbot quando move o lead (sairia em dobro). Só roda direto quando o lead JÁ está em
// "Orçamento enviado" e o gestor pediu para enviar de novo (mover não dispararia nada).

export const ETAPA_ORCAMENTO_ENVIADO = 114219859;

export async function moverLead(pedido: PedidoKommo, leadId: number, etapa: number): Promise<void> {
  const r = await pedido(`/api/v4/leads/${leadId}`, { method: "PATCH", body: JSON.stringify({ pipeline_id: FUNIL_OS, status_id: etapa }) });
  if (!ok2xx(r)) throw new Error(`Mover o lead falhou (${resumoResposta(r)})`);
}

export type PedidoOrcamento = { numero: string; contatoKommoId: number; mensagem: string; reenviar: boolean };

export async function enviarOrcamentoPeloKommo(pedido: PedidoKommo, p: PedidoOrcamento): Promise<ResultadoEnvio> {
  const passos: Passo[] = [];
  let leadId: number | null = null;
  let etapa: number | undefined;
  const falha = (nome: string, e: unknown): ResultadoEnvio => {
    passos.push({ nome, ok: false, detalhe: e instanceof Error ? e.message : "erro inesperado" });
    return { ok: false, leadId, passos };
  };

  try {
    const { doContato, deOutros } = await leadsDaOs(pedido, p.numero, p.contatoKommoId);
    if (doContato.length > 1) return falha("Lead da OS", new Error(`Há ${doContato.length} leads "${nomeLeadOs(p.numero)}" neste contato (${doContato.map((l) => l.id).join(", ")}). Junte no Kommo antes.`));
    if (deOutros.length > 0) return falha("Lead da OS", new Error(`Já existe lead "${nomeLeadOs(p.numero)}" em outro contato (${deOutros.map((l) => l.id).join(", ")}). Nada enviado.`));
    if (doContato[0]) {
      leadId = doContato[0].id;
      etapa = doContato[0].status_id;
      if (etapa === ETAPA_ORCAMENTO_ENVIADO && valorCampo(doContato[0], CAMPO_MENSAGEM).trim() === p.mensagem.trim() && !p.reenviar) {
        passos.push({ nome: "Lead da OS", ok: false, detalhe: `O lead ${leadId} já está em Orçamento enviado com este mesmo orçamento. Nada enviado. Marque "Enviar de novo" para repetir.` });
        return { ok: false, leadId, passos, jaEnviada: true };
      }
      passos.push({ nome: "Lead da OS", ok: true, detalhe: `Usei o lead que já existia (${leadId}).` });
    } else {
      leadId = await criarLeadOs(pedido, p.numero, p.contatoKommoId);
      etapa = ETAPA_MAQUINA_RECEBIDA;
      passos.push({ nome: "Lead da OS", ok: true, detalhe: `Lead ${leadId} criado em Máquina recebida.` });
    }
  } catch (e) {
    return falha("Lead da OS", e);
  }

  try {
    const r = await pedido(`/api/v4/leads/${leadId}`, {
      method: "PATCH",
      body: JSON.stringify({ custom_fields_values: [{ field_id: CAMPO_MENSAGEM, values: [{ value: p.mensagem }] }] }),
    });
    if (!ok2xx(r)) throw new Error(`Gravar o orçamento no lead falhou (${resumoResposta(r)})`);
    const lido = await lerLead(pedido, leadId);
    if (valorCampo(lido, CAMPO_MENSAGEM) !== p.mensagem) return falha("Texto no lead", new Error("O Kommo gravou o orçamento diferente do enviado (emoji apagado?). Nada enviado."));
    passos.push({ nome: "Texto no lead", ok: true, detalhe: "Orçamento gravado e relido igual." });
  } catch (e) {
    return falha("Texto no lead", e);
  }

  try {
    if (etapa !== ETAPA_ORCAMENTO_ENVIADO) {
      await moverLead(pedido, leadId, ETAPA_ORCAMENTO_ENVIADO);
      passos.push({ nome: "Envio", ok: true, detalhe: "Lead levado para Orçamento enviado: a automação do Kommo roda o Salesbot #4 e manda o orçamento." });
    } else {
      const r = await rodarSalesbot(pedido, leadId);
      passos.push({ nome: "Envio", ok: true, detalhe: `Lead já estava em Orçamento enviado: rodei o Salesbot #4 direto (${r}).` });
    }
  } catch (e) {
    return falha("Envio", e);
  }
  return { ok: true, leadId, passos };
}

// ---------------- entrega (status no WhatsApp) ----------------

export type Entrega = { lido: boolean; saidas: number; entregues: number; erros: number; detalhe: string };

/** Lê as mensagens que SAÍRAM para o contato desde um instante e o status de cada uma no WhatsApp
 *  (sent / delivered / error). Precisa do escopo "External chat history" no token; sem ele, conta
 *  só os eventos de envio (sem saber se chegou). */
export async function entregaDesde(pedido: PedidoKommo, contatoId: number, leadId: number, desdeSegundos: number): Promise<Entrega> {
  const t = await pedido(`/api/v4/talks?filter[contact_id][]=${contatoId}&limit=50`);
  const talks = t.status === 204 || !ok2xx(t) ? [] : ((t.json as { _embedded?: { talks?: { talk_id: number; updated_at?: number }[] } })._embedded?.talks ?? []);
  const recentes = talks.filter((x) => (x.updated_at ?? 0) >= desdeSegundos - 60).map((x) => x.talk_id);
  let saidas = 0, entregues = 0, erros = 0, lido = false;
  for (const id of recentes.slice(0, 3)) {
    const r = await pedido(`/api/v4/talks/${id}/messages?filter[created_at][from]=${desdeSegundos}&limit=50`);
    if (r.status === 204) { lido = true; continue; }
    if (!ok2xx(r)) continue;
    lido = true;
    const msgs = (r.json as { _embedded?: { messages?: { type?: string; delivery_status?: string }[] } })._embedded?.messages ?? [];
    for (const m of msgs.filter((x) => x.type === "outgoing")) {
      saidas++;
      if (m.delivery_status === "delivered") entregues++;
      else if (m.delivery_status === "error") erros++;
    }
  }
  if (!lido) {
    const n = await mensagensQueSairam(pedido, leadId, contatoId, desdeSegundos);
    return { lido: false, saidas: n, entregues: 0, erros: 0, detalhe: n ? `O Kommo registrou ${n} mensagem(ns) saindo; não consigo ler se chegaram (falta permissão de ler conversas).` : "Ainda não saiu nenhuma mensagem." };
  }
  const detalhe = erros ? `WhatsApp deu ERRO em ${erros} de ${saidas} mensagem(ns): o número pode não ter WhatsApp.`
    : saidas === 0 ? "Ainda não saiu nenhuma mensagem."
    : entregues === saidas ? `Entregue no WhatsApp (${entregues} de ${saidas}).`
    : `Saiu, aguardando o WhatsApp confirmar (${entregues} de ${saidas} entregues).`;
  return { lido: true, saidas, entregues, erros, detalhe };
}

/** Luz da entrega a partir do que o Kommo disse. esperadas = mensagens que deviam sair. */
export function luzEntrega(e: Entrega, esperadas: number): "amarela" | "verde" | "vermelha" {
  if (e.erros > 0) return "vermelha";
  if (e.lido && e.entregues >= esperadas) return "verde";
  return "amarela";
}
