// Conversa do Kommo na Central de Fechamento: leitura, resposta e motivos. Dados FICTÍCIOS, sem rede.
// Uso: node --experimental-strip-types testes/conversa-kommo.mts
import { inicioDoMes, lerConversa, mesmoDdd, porqueNaoManda, responder } from "../src/lib/conversa-kommo.ts";
import type { PedidoKommo } from "../src/lib/kommo-envio-nucleo.ts";
let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const r = (status: number, json: unknown = null) => ({ status, json, texto: json ? JSON.stringify(json) : "" });
const m = (id: string, s: number, x = {}) => ({ id, type: "incoming", message_type: "text", text: id, created_at: s, delivery_status: "delivered", ...x });
const talks = [
  { talk_id: 1, contact_id: 10, entity_type: "lead", entity_id: 100, updated_at: 5, is_in_work: true }, { talk_id: 2, contact_id: 11, entity_type: "lead", entity_id: 200, updated_at: 9, is_in_work: false },
  { talk_id: 3, contact_id: 99, entity_type: "lead", entity_id: 300, updated_at: 99, is_in_work: true },
];
const pedidos: string[] = [];
const kommo = (msgs: Record<string, unknown[]>, status = 200): PedidoKommo => async (c) => {
  pedidos.push(c);
  if (c.startsWith("/api/v4/talks?")) return r(200, { _embedded: { talks } });
  return r(status, { _embedded: { messages: msgs[/talks\/(\d+)/.exec(c)![1]] ?? [] } });
};
const l = await lerConversa(kommo({ 1: [m("b", 20), m("a", 10)], 2: [m("c", 30, { type: "outgoing", author: { type: "internal", name: " Neto " }, delivery_status: "seen" }), m("a", 10), m("d", 40, { type: "outgoing", author: { type: "bot" }, message_type: "picture", attachment: { link: "javascript:alert(1)" } })] }), [10, 11]);
ok(l.ok && l.conversa.mensagens.map((x) => x.id).join() === "a,b,c,d", "junta as conversas em ordem, sem repetir");
ok(l.ok && l.conversa.aberta?.talk === 1 && l.conversa.aberta.contato === 10 && l.conversa.lead === 200, "responde na conversa aberta, e o link vai para a mais recente");
ok(!pedidos.some((c) => c.includes("/talks/3/")), "conversa de outro contato nunca é aberta");
ok(l.ok && l.conversa.mensagens[2].quem === "Neto" && l.conversa.mensagens[2].entrega === "lida" && l.conversa.mensagens[3].quem === "Robô ou celular da loja" && l.conversa.mensagens[3].anexo === null, "quem mandou, lida, e endereço estranho não vira link");
const vazio = await lerConversa(kommo({}), []);
ok(vazio.ok && vazio.conversa.aberta === null, "sem contato: vazia, sem perguntar ao Kommo");
const semLer = await lerConversa(kommo({}, 403), [10]);
ok(!semLer.ok && semLer.motivo.includes("External chat history"), "403: diz qual permissão falta");
const caiu = await lerConversa(async () => { throw new Error("rede"); }, [10]);
ok(!caiu.ok && caiu.motivo.includes("não respondeu"), "sem rede: avisa");

let corpo = "";
const env = (status: number, json: unknown = null): PedidoKommo => async (_c, i) => { corpo = i?.body ?? ""; return r(status, json); };
const foi = await responder(env(202, { id: "x1" }), 1, "", { type: "picture", drive_uuid: "u", drive_version_uuid: "v" });
ok(foi.ok && foi.id === "x1" && corpo === '{"attachment":{"type":"picture","drive_uuid":"u","drive_version_uuid":"v"}}', "manda só a foto, sem texto vazio");
for (const [s, trecho] of [[402, "envios do mês"], [403, "Sending to external chats"], [422, "fechada"], [400, "recusou"]] as const) {
  const n = await responder(env(s), 1, "oi", null);
  ok(!n.ok && !n.incerto && n.motivo.includes(trecho) && n.motivo.includes("Nada foi enviado"), `${s}: não saiu, com o motivo`);
}
const e5 = await responder(env(504), 1, "oi", null), semRede = await responder(async () => { throw new Error("x"); }, 1, "oi", null);
ok(!e5.ok && e5.incerto && !semRede.ok && semRede.incerto, "sem resposta: incerto, nunca diz que não saiu");

const pode = { celular: "92999980001", semWhats: false, aberta: true, temContato: true, liberado: true, temSql: true };
ok(porqueNaoManda(pode) === null, "tudo certo: manda");
ok(([["semWhats", true, "exceção"], ["celular", null, "Sem celular"], ["temContato", false, "ainda não tem conversa"], ["liberado", false, "desligado"], ["aberta", false, "fechada"], ["temSql", false, "SQL"]] as const).every(([k, v, t]) => porqueNaoManda({ ...pode, [k]: v })?.includes(t)), "cada impedimento tem o seu motivo");
ok(inicioDoMes(Date.parse("2027-01-01T03:59:00Z")) === "2026-12-01T00:00:00-04:00" && inicioDoMes(Date.parse("2027-01-01T04:00:00Z")) === "2027-01-01T00:00:00-04:00", "o mês vira à meia-noite de Manaus");
ok(mesmoDdd("92999980002", "+5592999980002") && mesmoDdd("92999980002", "99980002") && mesmoDdd("(92) 9998-0002", "5592999980002") && !mesmoDdd("92999980002", "+5595999980002"), "DDD diferente é outra pessoa");
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
