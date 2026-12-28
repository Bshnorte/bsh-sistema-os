// Conversa do cliente dentro da Central de Fechamento (gestor, 27/12/2026). Núcleo sem servidor: recebe a função que
// fala com o Kommo, e é testado contra um Kommo simulado em testes/conversa-kommo.mts.
//
// Lê com GET /talks e /talks/{id}/messages (escopo "External chat history", não gasta cota) e responde com
// POST /talks/{id}/send_message (escopo "Sending to external chats", 500 por mês no plano Pro). Só responde conversa
// ABERTA: não cria contato, não cria lead, não mexe no funil e não roda salesbot.
import { resumoResposta, type PedidoKommo } from "./kommo-envio-nucleo.ts";

/** Envios por mês que vêm no plano Pro do Kommo. Pacote extra se compra na cobrança do Kommo. */
export const COTA_KOMMO = 500;
/** Os 8 finais já batem. Com DDD nos dois lados, ele também tem de bater: 92 e 95 com o mesmo final são pessoas diferentes. */
export function mesmoDdd(a: string | null, b: string): boolean {
  const ddd = (x: string | null) => { const d = (x ?? "").replace(/\D/g, ""), n = d.length >= 12 && d.startsWith("55") ? d.slice(2) : d; return n.length >= 10 ? n.replace(/^0/, "").slice(0, 2) : null; };
  const x = ddd(a), y = ddd(b);
  return !x || !y || x === y;
}
/** O dia 1 do mês, 0h em Manaus. O Kommo pode virar o mês dele em outro dia: a conta é só um aviso. */
export const inicioDoMes = (agora: number): string => `${new Date(agora - 4 * 3_600_000).toISOString().slice(0, 7)}-01T00:00:00-04:00`;
export const MAX_TEXTO = 4000;

export type Mensagem = { id: string; doCliente: boolean; quem: string; texto: string; quando: number; tipo: string; anexo: { link: string; nome: string } | null; entrega: "enviada" | "entregue" | "lida" | "erro" };
export type Conversa = { mensagens: Mensagem[]; /** Onde dá para responder. */ aberta: { talk: number; contato: number } | null; /** Lead da conversa mais recente. */ lead: number | null };
export type Leitura = { ok: true; conversa: Conversa } | { ok: false; motivo: string };

type TalkApi = { talk_id: number; contact_id?: number | null; entity_id?: number | null; entity_type?: string | null; updated_at?: number; is_in_work?: boolean; status?: string };
type MensagemApi = {
  id: string; type?: string; message_type?: string; text?: string | null; created_at?: number; sec_created_at?: number; delivery_status?: string;
  author?: { type?: string; name?: string | null } | null; attachment?: { link?: string | null; file_name?: string | null } | null;
};
const TALKS = 4, POR_TALK = 60;
const ENTREGA: Record<string, Mensagem["entrega"]> = { delivered: "entregue", seen: "lida", read: "lida", error: "erro" };

export function converter(m: MensagemApi): Mensagem {
  const doCliente = m.type === "incoming", link = m.attachment?.link ?? "";
  return {
    id: String(m.id), doCliente, quem: doCliente ? "" : m.author?.type === "internal" ? (m.author.name ?? "").trim() || "Loja" : "Robô ou celular da loja",
    texto: (m.text ?? "").trim(), quando: m.sec_created_at ?? (m.created_at ?? 0) * 1000, tipo: m.message_type ?? "text",
    // Só endereço https: o resto não vira link na tela.
    anexo: /^https:\/\//.test(link) ? { link, nome: (m.attachment?.file_name ?? "").trim() } : null,
    entrega: ENTREGA[m.delivery_status ?? ""] ?? "enviada",
  };
}

export type TalkLida = { talk: number; contato: number; aberta: boolean; lead: number | null; /** null = conversa antiga, não lida. */ mensagens: Mensagem[] | null };
/** Todas as conversas destes contatos, da mais recente para a mais antiga, com as mensagens das últimas. */
export async function lerTalks(pedido: PedidoKommo, contatos: number[]): Promise<{ ok: true; talks: TalkLida[] } | { ok: false; motivo: string }> {
  try {
    const t = await pedido(`/api/v4/talks?${contatos.map((c) => `filter[contact_id][]=${c}`).join("&")}&limit=250`);
    if (t.status !== 200 && t.status !== 204) return { ok: false, motivo: semAcesso(t.status, "ler") ?? `O Kommo não abriu a conversa (${resumoResposta(t)}).` };
    // O filtro é do Kommo; conferir aqui evita mostrar conversa de outra pessoa se ele for ignorado.
    const talks = ((t.json as { _embedded?: { talks?: TalkApi[] } } | null)?._embedded?.talks ?? []).filter((x) => contatos.includes(Number(x.contact_id))).sort((a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0));
    const lidas = await Promise.all(talks.slice(0, TALKS).map((x) => pedido(`/api/v4/talks/${x.talk_id}/messages?limit=${POR_TALK}`)));
    const ruim = lidas.find((r) => r.status !== 200 && r.status !== 204);
    if (ruim) return { ok: false, motivo: semAcesso(ruim.status, "ler") ?? `O Kommo não abriu as mensagens (${resumoResposta(ruim)}).` };
    return { ok: true, talks: talks.map((x, i) => ({
      talk: x.talk_id, contato: Number(x.contact_id), aberta: x.is_in_work === true || x.status === "in_work", lead: x.entity_type === "lead" && x.entity_id ? x.entity_id : null,
      mensagens: lidas[i] ? ((lidas[i].json as { _embedded?: { messages?: MensagemApi[] } } | null)?._embedded?.messages ?? []).map(converter) : null,
    })) };
  } catch { return { ok: false, motivo: "O Kommo não respondeu agora. Tente de novo." }; }
}

/** Últimas conversas dos contatos com este celular, numa linha do tempo só (o Kommo quebra a conversa em várias). */
export async function lerConversa(pedido: PedidoKommo, contatos: number[]): Promise<Leitura> {
  if (!contatos.length) return { ok: true, conversa: { mensagens: [], aberta: null, lead: null } };
  const r = await lerTalks(pedido, contatos);
  if (!r.ok) return r;
  const todas = new Map(r.talks.flatMap((x) => (x.mensagens ?? []).map((m) => [m.id, m] as const))), aberta = r.talks.find((x) => x.aberta);
  return { ok: true, conversa: {
    mensagens: [...todas.values()].sort((a, b) => a.quando - b.quando).slice(-120),
    aberta: aberta ? { talk: aberta.talk, contato: aberta.contato } : null, lead: r.talks.find((x) => x.lead)?.lead ?? null,
  } };
}
const semAcesso = (status: number, o: "ler" | "mandar"): string | null =>
  status === 403 || status === 401 ? `A chave do Kommo não tem permissão para ${o === "ler" ? "ler conversas (External chat history)" : "mandar mensagens (Sending to external chats)"}. O gestor libera na integração do Kommo.` : null;

export type AnexoKommo = { type: "picture" | "video" | "file"; drive_uuid: string; drive_version_uuid: string };
/** incerto = não dá para saber se saiu: a tela pede para olhar a conversa antes de repetir. */
export type Envio = { ok: true; id: string } | { ok: false; incerto: boolean; motivo: string; semCota?: true };
export async function responder(pedido: PedidoKommo, talk: number, texto: string, anexo: AnexoKommo | null): Promise<Envio> {
  let r;
  try { r = await pedido(`/api/v4/talks/${talk}/send_message`, { method: "POST", body: JSON.stringify({ ...(texto ? { text: texto } : {}), ...(anexo ? { attachment: anexo } : {}) }) }); }
  catch { return { ok: false, incerto: true, motivo: "O Kommo não respondeu: não sei se saiu. Olhe a conversa antes de mandar de novo." }; }
  if (r.status >= 200 && r.status < 300) return { ok: true, id: String((r.json as { id?: string } | null)?.id ?? "") };
  if (r.status >= 500) return { ok: false, incerto: true, motivo: "O Kommo deu erro: não sei se saiu. Olhe a conversa antes de mandar de novo." };
  const motivo = semAcesso(r.status, "mandar")
    ?? (r.status === 402 ? "Acabaram os envios do mês no Kommo (500 no plano Pro). O gestor compra mais na área de cobrança do Kommo."
      : r.status === 422 || r.status === 404 ? "A conversa está fechada no Kommo. Abra por lá para continuar."
      : `O Kommo recusou (${resumoResposta(r)}).`);
  return { ok: false, incerto: false, motivo: `${motivo} Nada foi enviado.`, ...(r.status === 402 ? { semCota: true as const } : {}) };
}

/** Por que não dá para mandar por aqui, ou null se dá. */
export function porqueNaoManda(p: { celular: string | null; semWhats: boolean; aberta: boolean; temContato: boolean; liberado: boolean; temSql: boolean }): string | null {
  if (p.semWhats) return "Empresa da lista de exceção: fale por e-mail.";
  if (!p.celular) return "Sem celular no cadastro.";
  if (!p.temContato) return "Este celular ainda não tem conversa no Kommo.";
  if (!p.liberado) return "O envio a clientes está desligado: a tela só manda para o celular do gestor e o da loja. Para este cliente, responda pelo Kommo.";
  if (!p.aberta) return "A conversa está fechada no Kommo. Abra por lá para continuar.";
  if (!p.temSql) return "Falta rodar no banco o SQL das mensagens (fechamento_mensagens).";
  return null;
}
