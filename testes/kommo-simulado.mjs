// Kommo SIMULADO para testes locais (dados fictícios). Só responde em 127.0.0.1.
// Rode o next start com KOMMO_API_SIMULADO_LOCAL=http://127.0.0.1:3998 e KOMMO_TOKEN=token-teste.
// GET /_sim mostra o que foi mandado; POST /_sim muda o comportamento: {"envio":402} faz o próximo envio responder 402.
//
// Uso: node testes/kommo-simulado.mjs [porta]
import http from "node:http";

const porta = Number(process.argv[2] || 3998), agora = Math.floor(Date.now() / 1000), eu = `http://127.0.0.1:${porta}`;
const fone = (n) => [{ field_code: "PHONE", values: [{ value: n }] }];
const CONTATOS = [
  { id: 24962, name: "Gestor Teste", custom_fields_values: fone("+5592990000001") },
  { id: 501, name: "Loja Teste", custom_fields_values: fone("+5592982733819") },
  { id: 502, name: "Loja Teste antigo", custom_fields_values: fone("92982733819") },
  { id: 503, name: "Cliente de verdade", custom_fields_values: fone("+5592999980002") },
];
const msg = (id, de, texto, ha, x = {}) => ({ id, type: de === "cliente" ? "incoming" : "outgoing", message_type: "text", text: texto, author: de === "cliente" ? { type: "external" } : de === "robo" ? { type: "bot" } : { type: "internal", name: de }, created_at: agora - ha, delivery_status: "delivered", ...x });
const TALKS = [
  { talk_id: 71, contact_id: 502, entity_type: "lead", entity_id: 9001, updated_at: agora - 90000, is_in_work: false, m: [msg("a1", "robo", "Recebemos a sua máquina.", 90000)] },
  { talk_id: 72, contact_id: 501, entity_type: "lead", entity_id: 9002, updated_at: agora - 60, is_in_work: true, m: [
    msg("b3", "cliente", "", 60, { message_type: "picture", attachment: { type: "picture", link: "https://drive-teste.invalid/f.jpg", file_name: "f.jpg" } }), msg("b2", "Neto", "Bom dia! Já olhei.", 100, { delivery_status: "seen" }), msg("b1", "cliente", "Quanto fica?\nTem desconto?", 200)] },
  { talk_id: 73, contact_id: 503, entity_type: "lead", entity_id: 9003, updated_at: agora - 60, is_in_work: true, m: [msg("c1", "cliente", "Conversa do cliente de verdade", 60)] },
];
const enviados = [], sessoes = new Map();
let envio = 0, leitura = 0, espera = 0;

const corpo = (req) => new Promise((ok) => { const b = []; req.on("data", (x) => b.push(x)); req.on("end", () => ok(Buffer.concat(b))); });
http.createServer(async (req, res) => {
  const u = new URL(req.url, eu), b = await corpo(req), manda = (s, j) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(j == null ? undefined : JSON.stringify(j)); };
  if (u.pathname === "/_sim") {
    if (req.method === "POST") { const j = JSON.parse(b); envio = j.envio ?? 0; leitura = j.leitura ?? 0; espera = j.espera ?? 0; const t = TALKS.find((x) => x.talk_id === j.talk); if (t && "aberta" in j) t.is_in_work = j.aberta; if (t && j.chegou) t.m.unshift(msg(`x${Date.now()}`, "cliente", j.chegou, 0)); }
    return manda(200, { enviados, arquivos: [...sessoes.values()].map((s) => ({ nome: s.nome, tipo: s.tipo, tamanho: s.tamanho, recebido: s.recebido, partes: s.partes })) });
  }
  if (req.headers.authorization !== "Bearer token-teste") return manda(401, { title: "Unauthorized" });
  if (espera) await new Promise((r) => setTimeout(r, espera));
  const p = u.pathname, talk = TALKS.find((t) => p.startsWith(`/api/v4/talks/${t.talk_id}/`));
  if (p === "/api/v4/contacts") { const q = u.searchParams.get("query"), l = CONTATOS.filter((c) => JSON.stringify(c).includes(q)); return l.length ? manda(200, { _embedded: { contacts: l } }) : manda(204); }
  if (p.startsWith("/api/v4/contacts/")) return manda(200, CONTATOS.find((c) => p.endsWith(`/${c.id}`)));
  // De propósito devolve TODAS as conversas: quem lê tem de conferir de quem são.
  if (p === "/api/v4/talks") return manda(200, { _embedded: { talks: TALKS.map(({ m, ...t }) => (m, t)) } });
  if (p === "/api/v4/account") return manda(200, { drive_url: eu });
  if (talk && p.endsWith("/messages")) return leitura ? manda(leitura, { detail: "simulado" }) : manda(200, { _embedded: { messages: talk.m } });
  if (talk && p.endsWith("/send_message") && req.method === "POST") {
    const j = JSON.parse(b), s = envio; envio = 0;
    if (s && s !== 504) return manda(s, { detail: "simulado" });
    const id = `env-${enviados.length + 1}`, a = j.attachment;
    enviados.push({ talk: talk.talk_id, ...j });
    talk.m.unshift(msg(id, "robo", j.text ?? "", -enviados.length, { delivery_status: "sent", ...(a ? { message_type: a.type, attachment: { type: a.type, link: "https://drive-teste.invalid/x", file_name: "" } } : {}) }));
    return s ? manda(s, null) : manda(202, { id }); // 504: saiu, mas a resposta se perdeu
  }
  if (p === "/v1.0/sessions") { const j = JSON.parse(b), n = sessoes.size + 1; sessoes.set(String(n), { nome: j.file_name, tipo: j.content_type, tamanho: j.file_size, recebido: 0, partes: 0 }); return manda(200, { session_id: n, upload_url: `${eu}/up/${n}/1`, max_part_size: 20000 }); }
  const s = /^\/up\/(\d+)\//.exec(p), se = s && sessoes.get(s[1]);
  if (se) { se.recebido += b.length; se.partes++; return se.recebido < se.tamanho ? manda(202, { next_url: `${eu}/up/${s[1]}/${se.partes + 1}` }) : manda(200, { uuid: `u${s[1]}`, version_uuid: `v${s[1]}`, name: se.nome }); }
  manda(404, { detail: "rota não simulada" });
}).listen(porta, "127.0.0.1", () => console.log(`Kommo simulado em ${eu}`));
