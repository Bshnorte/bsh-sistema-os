// Pedido de preço ao fornecedor contra um Kommo SIMULADO (nada sai de verdade).
// Uso: node --experimental-strip-types testes/pedido-kommo.mts
import { CONTATO_FORNECEDOR, enviarPedidoPeloKommo } from "../src/lib/pedido-kommo.ts";
import { textoPedido } from "../src/lib/compras.ts";
import { CAMPO_MENSAGEM, SALESBOT_BOAS_VINDAS, type PedidoKommo } from "../src/lib/kommo-envio-nucleo.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "OK    " : "FALHA "}${nome}${ok ? "" : ` => ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}
type Fala = { id: string; type: string; text: string; created_at: number; delivery_status?: string };
type Op = { conversas?: object[]; bot?: number | "caiu"; muda?: boolean; falas?: Record<number, Fala[]>; direto?: number | "caiu"; entrega?: string; botEm?: number };
function kommo({ conversas = [{ talk_id: 1, contact_id: 1, entity_type: "lead", entity_id: 5, updated_at: 10 }, { talk_id: 2, contact_id: 1, entity_type: "lead", entity_id: 9, updated_at: 30 }, { talk_id: 3, contact_id: 1, entity_id: null, updated_at: 99 }], bot = 202, muda = false, falas = {}, direto = 200, entrega = "sent", botEm }: Op = {}) {
  const chamadas: string[] = [], bots: { bot_id: number; entity_id: number }[] = [];
  const diretos: [number, string][] = [], conversa = structuredClone(falas);
  const sai = (talk: number, text: string) => { (conversa[talk] ??= []).push({ id: `novo${talk}`, type: "outgoing", text, created_at: 999, delivery_status: entrega }); };
  let campos: { field_id: number; values: { value: string }[] }[] = [];
  const pedido: PedidoKommo = async (caminho, init) => {
    chamadas.push(`${init?.method ?? "GET"} ${caminho.split("?")[0]}`);
    const ok = (json: unknown, status = 200) => ({ status, json, texto: JSON.stringify(json) });
    if (caminho.startsWith("/api/v4/talks?")) return conversas.length ? ok({ _embedded: { talks: conversas } }) : { status: 204, json: null, texto: "" };
    const talk = Number(/talks\/(\d+)\//.exec(caminho)?.[1]);
    if (caminho.endsWith("/send_message")) {
      if (direto === "caiu") throw new Error("timeout");
      if (direto >= 300) return ok({}, direto);
      const { text } = JSON.parse(init!.body!); diretos.push([talk, text]); sai(talk, text); return ok({ id: `novo${talk}` });
    }
    if (talk) return ok({ _embedded: { messages: conversa[talk] ?? [] } });
    if (caminho === "/api/v2/salesbot/run") {
      if (bot === "caiu") throw new Error("The operation was aborted due to timeout");
      bots.push(...JSON.parse(init!.body!));
      if (bot < 300 && botEm) sai(botEm, campos[0].values[0].value);
      return ok({}, bot);
    }
    if (init?.method === "PATCH") { campos = JSON.parse(init.body!).custom_fields_values; return ok({}); }
    return ok({ id: 9, custom_fields_values: muda ? [] : campos });
  };
  return { pedido, chamadas, bots, diretos, campos: () => campos };
}
const JA = [0, 0];
const texto = textoPedido("TV Lar", [{ codigo: "1610202024", qtd: 1 }], { contato: "Jairo", primeiro: true, hora: 9 });
{
  const k = kommo();
  igual("sem conversa aberta: manda pelo robô", await enviarPedidoPeloKommo(k.pedido, 1, texto, JA), { ok: true });
  igual("na conversa mais recente que tem lead, com o salesbot que só envia", k.bots.map((b) => [b.bot_id, b.entity_id]), [[SALESBOT_BOAS_VINDAS, 9]]);
  igual("texto no campo certo", [k.campos()[0].field_id, k.campos()[0].values[0].value], [CAMPO_MENSAGEM, texto]);
  igual("não cria lead", k.chamadas.includes("POST /api/v4/leads"), false);
}
// A Gama de 28/12/2026: duas conversas abertas, e a mais recente tem o número errado.
const aberta = (talk_id: number, updated_at: number) => ({ talk_id, contact_id: 1, entity_type: "lead", entity_id: 9, updated_at, status: "in_work" });
const duas: Op = { conversas: [aberta(7, 99), aberta(6, 50)], falas: { 7: [{ id: "x", type: "outgoing", text: "oi", created_at: 90, delivery_status: "error" }], 6: [{ id: "y", type: "incoming", text: "temos", created_at: 50 }] } };
{
  const k = kommo(duas);
  igual("duas conversas: manda na que o fornecedor responde", [await enviarPedidoPeloKommo(k.pedido, 1, texto, JA), k.diretos, k.bots.length], [{ ok: true }, [[6, texto]], 0]);
}
for (const [nome, op, r, robo] of [
  ["não entregue: avisa e não é incerto", { ...duas, entrega: "error" }, [false, false], 0], ["conversa sem resposta do Kommo: incerto, sem robô", { ...duas, direto: "caiu" }, [false, true], 0],
  ["Kommo recusou: não saiu, sem robô", { ...duas, direto: 422 }, [false, false], 0], ["cota do mês acabou: vai pelo robô", { ...duas, direto: 402, botEm: 6 }, [true, false], 1],
  ["pelo robô, no número errado: avisa", { ...duas, direto: 402, botEm: 7, entrega: "error" }, [false, false], 1],
] as [string, Op, boolean[], number][]) {
  const k = kommo(op), x = await enviarPedidoPeloKommo(k.pedido, 1, texto, JA);
  igual(nome, [[x.ok, !x.ok && x.incerto], k.bots.length], [r, robo]);
}
{
  const velha = kommo({ ...duas, falas: { ...duas.falas, 7: [{ id: "v", type: "outgoing", text: texto, created_at: 90, delivery_status: "error" }] } });
  igual("o erro antigo do mesmo texto não conta para o novo", await enviarPedidoPeloKommo(velha.pedido, 1, texto, JA), { ok: true });
}
for (const [nome, op, incerto] of [["sem conversa não manda", { conversas: [] }, false], ["texto gravado diferente não manda", { muda: true }, false], ["Kommo recusou: não saiu", { bot: 400 }, false], ["Kommo com erro: incerto", { bot: 502 }, true], ["Kommo não respondeu: incerto", { bot: "caiu" }, true]] as [string, Op, boolean][]) {
  const k = kommo(op), r = await enviarPedidoPeloKommo(k.pedido, 1, texto, JA);
  igual(nome, [r.ok, !r.ok && r.incerto], [false, incerto]);
  if (op.bot === undefined) igual(`${nome}: robô parado`, k.bots.length, 0);
}
igual("frase do cliente é recusada antes de tudo", await (async () => { const k = kommo(); const r = await enviarPedidoPeloKommo(k.pedido, 1, "*Problema relatado:* x"); return [r.ok, k.chamadas.length]; })(), [false, 0]);
igual("saudação pela hora", [9, 12, 18].map((hora) => textoPedido("Xavier", [], { primeiro: true, hora }).split("!")[0]), ["Bom dia", "Boa tarde", "Boa noite"]);
igual("primeiro do dia", texto, "Bom dia! Jairo, preciso das peças abaixo:\n1610202024, 1 un.");
igual("do segundo em diante, sem saudação", textoPedido("TV Lar", [{ codigo: "A", qtd: 2 }], { contato: "Jairo", primeiro: false }), "Jairo, preciso das peças abaixo:\nA, 2 un.");
igual("portal e internet ficam fora", [CONTATO_FORNECEDOR.Makita, CONTATO_FORNECEDOR.Internet], [undefined, undefined]);
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
