// Textos das boas-vindas e do Combinado: têm de sair IGUAIS aos do Make (Boas-vindas 7083441).
// E o envio pelo Kommo (lead, texto, salesbot) contra um Kommo SIMULADO (nada sai de verdade).
// Uso: node --experimental-strip-types testes/mensagens-cliente.mts
import { pareceGarantia, taxaAnalise, temEmojiQueOKommoApaga, textoBoasVindas, textoCombinado } from "../src/lib/mensagens-cliente.ts";
import { CAMPO_COMBINADO, CAMPO_MENSAGEM, enviarBoasVindasPeloKommo, ETAPA_MAQUINA_RECEBIDA, FUNIL_OS, mensagensQueSairam, SALESBOT_BOAS_VINDAS, type PedidoKommo } from "../src/lib/kommo-envio-nucleo.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

// Mensagem real recebida por cliente (OS 95062, 18/12/2026), com nome e texto fictícios no lugar.
const real = "Olá, Fulano!\nObrigado por escolher a *BSH Norte*, assistência autorizada *Bosch*.\n*OS 95062*\nPARAFUSADEIRA GSR 1000 SMART BATERIA BOSCH\n*Problema relatado:*\nNão segura carga";
ok(textoBoasVindas({ numero: "95062", cliente: "Fulano", equipamento: "PARAFUSADEIRA GSR 1000 SMART BATERIA BOSCH\nsem maleta", problema: "Não segura carga\ndesliga sozinha" }) === real, "boas-vindas igual à do Make (1ª linha do equipamento e do problema)");
ok(textoBoasVindas({ numero: "1", cliente: "", equipamento: null, problema: null }).startsWith("Olá!\n"), "sem nome: Olá!");

const combinadoReal = "━━━━━━━━━━\n⚠ *COMBINADO BSH NORTE* ⚠\n*LEIA ANTES DE DEIXAR A MÁQUINA*\n━━━━━━━━━━\n\n❗ *SUA MÁQUINA, SUA RESPONSABILIDADE:* *RETIRE NO PRAZO E EVITE CUSTOS.* ❗\n\n⏰ *Máquina pronta ou orçamento recusado?* Retire em até *7 dias*. Depois, estadia de *R$ 2,00 por dia*.\n\n⭐ *Taxa de análise técnica: R$ 35,00*, cobrada só se o serviço for recusado.\n━━━━━━━━━━";
ok(textoCombinado(50) === combinadoReal, "Combinado igual ao do Make (serviço R$ 50 = taxa R$ 35)");
ok(taxaAnalise(50) === 35 && taxaAnalise(120) === 85 && taxaAnalise(0) === 0 && taxaAnalise(71.43) === 50, "taxa 70% arredondada para cima de 5 em 5");
ok(!temEmojiQueOKommoApaga(real + combinadoReal) && temEmojiQueOKommoApaga("👉"), "sem emoji de 4 bytes (o Kommo apagaria)");
ok(pareceGarantia("Garantia Bosch") && !pareceGarantia("fora de garantia", "sem garantia") && pareceGarantia("GARANTIA NEGADA"), "regra da garantia igual à do Make");

// ---------- Kommo simulado ----------
type Chamada = { metodo: string; caminho: string; corpo: unknown };
function kommoSimulado(leads: { id: number; name: string; pipeline_id: number; contato: number; msg?: string }[], opcoes: { salesbot?: number; apagaEmoji?: boolean } = {}) {
  const chamadas: Chamada[] = [];
  const campos = new Map<number, Record<number, string>>();
  for (const l of leads) if (l.msg) campos.set(l.id, { [CAMPO_MENSAGEM]: l.msg });
  const resp = (status: number, json: unknown) => ({ status, json, texto: json === null ? "" : JSON.stringify(json) });
  const leadApi = (l: (typeof leads)[number]) => ({
    id: l.id, name: l.name, pipeline_id: l.pipeline_id,
    custom_fields_values: Object.entries(campos.get(l.id) ?? {}).map(([k, v]) => ({ field_id: Number(k), values: [{ value: v }] })),
    _embedded: { contacts: [{ id: l.contato }] },
  });
  const pedido: PedidoKommo = async (caminho, init) => {
    const metodo = init?.method ?? "GET";
    const corpo = init?.body ? JSON.parse(init.body) : null;
    chamadas.push({ metodo, caminho, corpo });
    const u = new URL(caminho, "http://x");
    if (metodo === "GET" && u.pathname === "/api/v4/leads") {
      const q = u.searchParams.get("query") ?? "";
      const achados = leads.filter((l) => l.name.includes(q));
      return achados.length ? resp(200, { _embedded: { leads: achados.map(leadApi) } }) : resp(204, null);
    }
    if (metodo === "POST" && u.pathname === "/api/v4/leads") {
      const novo = { id: 900 + leads.length, name: corpo[0].name, pipeline_id: corpo[0].pipeline_id, contato: corpo[0]._embedded.contacts[0].id };
      leads.push(novo);
      return resp(200, { _embedded: { leads: [{ id: novo.id }] } });
    }
    let m = /^\/api\/v4\/leads\/(\d+)$/.exec(u.pathname);
    if (m && metodo === "PATCH") {
      const c: Record<number, string> = {};
      for (const f of corpo.custom_fields_values) c[f.field_id] = opcoes.apagaEmoji ? String(f.values[0].value).replace(/⚠/g, "") : f.values[0].value;
      campos.set(Number(m[1]), c);
      return resp(200, { id: Number(m[1]) });
    }
    if (m && metodo === "GET") {
      const l = leads.find((x) => x.id === Number(m![1]));
      return l ? resp(200, leadApi(l)) : resp(404, { title: "Not found" });
    }
    if (u.pathname === "/api/v2/salesbot/run") return resp(opcoes.salesbot ?? 202, opcoes.salesbot && opcoes.salesbot >= 400 ? { title: "Bad request", detail: "bot not found" } : { success: true });
    if (u.pathname === "/api/v4/events") {
      m = null;
      const entidade = u.searchParams.get("filter[entity][]");
      return resp(200, { _embedded: { events: entidade === "lead" ? [{ id: "a" }, { id: "b" }] : [{ id: "b" }] } });
    }
    return resp(404, { title: "Not found" });
  };
  return { pedido, chamadas, campos, leads };
}

const msg = textoBoasVindas({ numero: "95100", cliente: "TESTE BSH", equipamento: "MARTELETE", problema: "Não liga" });
const comb = textoCombinado(100);
const base = { numero: "95100", contatoKommoId: 24962, mensagem: msg, combinado: comb, reenviar: false };

{
  const k = kommoSimulado([{ id: 1, name: "OS 9510", pipeline_id: FUNIL_OS, contato: 24962 }]);
  const r = await enviarBoasVindasPeloKommo(k.pedido, base);
  const criar = k.chamadas.find((c) => c.metodo === "POST" && c.caminho === "/api/v4/leads");
  const lead = (criar?.corpo as { name: string; pipeline_id: number; status_id: number; _embedded: { contacts: { id: number }[] } }[] | undefined)?.[0];
  ok(r.ok && r.leadId === 901, "sem lead: cria (não confunde com OS 9510)");
  ok(lead?.name === "OS 95100" && lead.pipeline_id === FUNIL_OS && lead.status_id === ETAPA_MAQUINA_RECEBIDA && lead._embedded.contacts[0].id === 24962, "lead novo: nome, funil, Máquina recebida e contato certos");
  ok(k.campos.get(901)?.[CAMPO_MENSAGEM] === msg && k.campos.get(901)?.[CAMPO_COMBINADO] === comb, "grava boas-vindas e Combinado nos 2 campos");
  const bot = k.chamadas.find((c) => c.caminho === "/api/v2/salesbot/run");
  ok(JSON.stringify(bot?.corpo) === JSON.stringify([{ bot_id: SALESBOT_BOAS_VINDAS, entity_id: 901, entity_type: 2 }]), "roda o Salesbot #4 no lead");
  ok(!k.chamadas.some((c) => JSON.stringify(c.corpo ?? "").includes("114219859")), "nunca mexe na etapa Orçamento enviado");
  ok(await mensagensQueSairam(k.pedido, 901, 24962, 0) === 2, "conta mensagens saídas sem repetir (lead + contato)");
}
{
  const k = kommoSimulado([{ id: 5, name: "OS 95100", pipeline_id: FUNIL_OS, contato: 24962 }]);
  const r = await enviarBoasVindasPeloKommo(k.pedido, base);
  ok(r.ok && r.leadId === 5 && !k.chamadas.some((c) => c.metodo === "POST" && c.caminho === "/api/v4/leads"), "lead já existe no contato: usa, não cria outro");
}
{
  const k = kommoSimulado([{ id: 5, name: "OS 95100", pipeline_id: FUNIL_OS, contato: 24962, msg }]);
  const r = await enviarBoasVindasPeloKommo(k.pedido, base);
  ok(!r.ok && r.jaEnviada === true && !k.chamadas.some((c) => c.caminho === "/api/v2/salesbot/run"), "mesma mensagem já gravada: não reenvia sozinho");
  const r2 = await enviarBoasVindasPeloKommo(k.pedido, { ...base, reenviar: true });
  ok(r2.ok && k.chamadas.some((c) => c.caminho === "/api/v2/salesbot/run"), "com 'Enviar de novo': reenvia");
}
{
  const k = kommoSimulado([{ id: 7, name: "OS 95100", pipeline_id: FUNIL_OS, contato: 111 }]);
  const r = await enviarBoasVindasPeloKommo(k.pedido, base);
  ok(!r.ok && !k.chamadas.some((c) => c.metodo !== "GET"), "lead da OS em outro contato: para sem gravar nada");
}
{
  const k = kommoSimulado([], { apagaEmoji: true });
  const r = await enviarBoasVindasPeloKommo(k.pedido, base);
  ok(!r.ok && r.passos.at(-1)?.nome === "Texto no lead" && !k.chamadas.some((c) => c.caminho === "/api/v2/salesbot/run"), "texto relido diferente: não roda o salesbot");
}
{
  const k = kommoSimulado([], { salesbot: 400 });
  const r = await enviarBoasVindasPeloKommo(k.pedido, base);
  ok(!r.ok && /HTTP 400.*bot not found/.test(r.passos.at(-1)?.detalhe ?? ""), "salesbot recusado: mostra o que o Kommo respondeu");
}

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
