// Textos das boas-vindas e do Combinado: têm de sair IGUAIS aos do Make (Boas-vindas 7083441).
// E o envio pelo Kommo (lead, texto, salesbot) contra um Kommo SIMULADO (nada sai de verdade).
// Uso: node --experimental-strip-types testes/mensagens-cliente.mts
import { marcaAutorizada, marcaDaGarantia, pareceGarantia, saudacaoOrcamento, textoBoasVindasGarantia, taxaAnalise, temEmojiQueOKommoApaga, textoBoasVindas, textoCombinado, textoOrcamento, totaisOrcamento } from "../src/lib/mensagens-cliente.ts";
import { CAMPO_COMBINADO, CAMPO_MENSAGEM, enviarBoasVindasPeloKommo, enviarOrcamentoPeloKommo, entregaDesde, luzEntrega, ETAPA_ORCAMENTO_ENVIADO, ETAPA_MAQUINA_RECEBIDA, FUNIL_OS, mensagensQueSairam, SALESBOT_BOAS_VINDAS, type PedidoKommo } from "../src/lib/kommo-envio-nucleo.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

// Mensagem real recebida por cliente (OS 95062, 18/12/2026), com nome e texto fictícios no lugar.
const real = "Olá, Fulano!\nObrigado por escolher a *BSH Norte*, assistência autorizada *Bosch*.\n*OS 95062*\nPARAFUSADEIRA GSR 1000 SMART BATERIA BOSCH\n*Problema relatado:*\nNão segura carga";
ok(textoBoasVindas({ numero: "95062", cliente: "Fulano", equipamento: "PARAFUSADEIRA GSR 1000 SMART BATERIA BOSCH\nsem maleta", problema: "Não segura carga\ndesliga sozinha" }) === real, "boas-vindas igual à do Make (1ª linha do equipamento e do problema)");
ok(textoBoasVindas({ numero: "1", cliente: "", equipamento: null, problema: null }).startsWith("Olá!\n"), "sem nome: Olá!");

// Marca da "assistência autorizada": textos reais do Make (OS 95090 Makita e 95086 DeWalt), nome fictício.
ok(textoBoasVindas({ numero: "95090", cliente: "Fulano", equipamento: "MARTELETE HR2630 127V MAKITA", problema: "O cliente não relatou" }) === "Olá, Fulano!\nObrigado por escolher a *BSH Norte*, assistência autorizada *Makita*.\n*OS 95090*\nMARTELETE HR2630 127V MAKITA\n*Problema relatado:*\nO cliente não relatou", "boas-vindas de máquina Makita igual à do Make");
ok(textoBoasVindas({ numero: "95086", cliente: "Fulano", equipamento: "PARAFUSADEIRA DWD502-B2 220V DEWALT", problema: "x" }).includes("autorizada *Bosch e Makita*."), "outra marca: Bosch e Makita, como o Make");
ok(marcaAutorizada("GWS 850 bosch") === "Bosch" && marcaAutorizada("GSR 1000") === "Bosch e Makita" && marcaAutorizada(null) === "Bosch e Makita", "marca pelo equipamento; sem marca = Bosch e Makita");

const combinadoReal = "━━━━━━━━━━\n⚠ *COMBINADO BSH NORTE* ⚠\n*LEIA ANTES DE DEIXAR A MÁQUINA*\n━━━━━━━━━━\n\n❗ *SUA MÁQUINA, SUA RESPONSABILIDADE:* *RETIRE NO PRAZO E EVITE CUSTOS.* ❗\n\n⏰ *Máquina pronta ou orçamento recusado?* Retire em até *7 dias*. Depois, estadia de *R$ 2,00 por dia*.\n\n⭐ *Taxa de análise técnica: R$ 35,00*, cobrada só se o serviço for recusado.\n━━━━━━━━━━";
ok(textoCombinado(50) === combinadoReal, "Combinado igual ao do Make (serviço R$ 50 = taxa R$ 35)");
ok(taxaAnalise(50) === 35 && taxaAnalise(120) === 85 && taxaAnalise(0) === 0 && taxaAnalise(71.43) === 50, "taxa 70% arredondada para cima de 5 em 5");
ok(!temEmojiQueOKommoApaga(real + combinadoReal) && temEmojiQueOKommoApaga("👉"), "sem emoji de 4 bytes (o Kommo apagaria)");
ok(pareceGarantia("Garantia Bosch") && !pareceGarantia("fora de garantia", "sem garantia") && pareceGarantia("GARANTIA NEGADA"), "regra da garantia igual à do Make");

// Orçamento real do Make (OS 95065, 19/12/2026), com nome fictício.
const orcReal = "Olá, Fulano!  Aqui é a BSH Norte, assistência autorizada Bosch.\n\nSeu equipamento *LAVADORA DE ALTA PRESSAO GHP 180 127V BOSCH* (OS 95065) já foi avaliado.\n *Defeito:* Sem força\n\n*Peças:*\n• Cabeca da bomba: R$ 96,50\n• Guia do embolo: R$ 89,50\n• Anel oring: R$ 25,00\n• Valvula de retencao rvr: R$ 22,00\n*Mão de obra:* R$ 100,00\n\n*Total: R$ 333,00*\n\n*Pagando via Pix na aprovação: R$ 316,35* (você economiza R$ 16,65) e sua máquina tem *prioridade na fila de conserto*.\n\n✅ Garantia de 90 dias\n⏱️ Prazo: até 4 dias úteis após a aprovação (ou a combinar)\n\nPosso autorizar o conserto? Responda *SIM* e nos diga *para quando você precisa da máquina* (ex.: 28/11).";
const orc = { numero: "95065", saudacao: saudacaoOrcamento("FULANO DE TAL"), equipamento: "LAVADORA DE ALTA PRESSAO GHP 180 127V BOSCH", problema: "Sem força", maoDeObra: 100,
  pecas: [{ nome: "CABECA DA BOMBA", valor: 96.5 }, { nome: "GUIA DO EMBOLO", valor: 89.5 }, { nome: "ANEL ORING", valor: 25 }, { nome: "VALVULA DE RETENCAO RVR", valor: 22 }] };
ok(textoOrcamento(orc) === orcReal, "orçamento igual ao do Make (peças, mão de obra, total, Pix 5%)");
ok(JSON.stringify(totaisOrcamento({ pecas: [{ nome: "a", valor: 31 }, { nome: "b", valor: 150.03 }, { nome: "c", valor: 20 }], maoDeObra: 45 })) === JSON.stringify({ total: 246.03, pix: 233.73, economia: 12.3 }), "Pix e economia iguais à OS 94687 (R$ 233,73 / R$ 12,30)");
ok(textoOrcamento({ ...orc, equipamento: "MARTELETE HR2470 110V MAKITA" }).startsWith("Olá, Fulano!  Aqui é a BSH Norte, assistência autorizada Makita.\n"), "orçamento de máquina Makita diz Makita (como a OS 95045)");
ok(textoOrcamento({ ...orc, problema: "" }).includes(" *Defeito:* conforme avaliação técnica"), "sem problema: 'conforme avaliação técnica'");
ok(saudacaoOrcamento("SV SILVA LTDA", "SV SILVA") === "SV SILVA" && saudacaoOrcamento("MAURILIO SOUZA") === "Maurilio", "saudação: fantasia ou 1º nome");
ok(!temEmojiQueOKommoApaga(orcReal), "orçamento sem emoji que o Kommo apaga");

// Boas-vindas de garantia real do Make (OS 95070, 21/12/2026), com nome fictício.
const garReal = "Olá, Fulano!\nObrigado por escolher a *BSH Norte*, assistência autorizada *Bosch*.\n\n*OS 95070*\nESMERILHADEIRA GWS 850 127V BOSCH\nProblema relatado: Travada. em curto\n\n *Equipamento em análise de garantia Bosch*\nVamos avaliar se o defeito é coberto pelo fabricante. A garantia não cobre escovas, rolamentos e cabos elétricos, nem equipamentos com marcas de queda, mau uso, cabos remendados ou equipamentos abertos.\n\n*Valores importantes:*\n• Estadia: *R$ 2,00/dia* para equipamentos deixados na loja há mais de 7 dias\n• Caso a garantia não seja aprovada, será cobrada a análise técnica de *R$ 35,00*\n\nQualquer dúvida, é só chamar!";
ok(textoBoasVindasGarantia({ numero: "95070", cliente: "Fulano", equipamento: "ESMERILHADEIRA GWS 850 127V BOSCH", problema: "Travada. em curto", valorServico: 45 }) === garReal, "boas-vindas de garantia igual à do Make (sem Combinado)");
ok(!garReal.includes("*Problema relatado:*"), "garantia não tem '*Problema relatado:*' (o salesbot não manda o Combinado)");
ok(marcaDaGarantia("FURADEIRA HP1640 MAKITA") === "Makita" && marcaDaGarantia("GWS 850 BOSCH") === "Bosch", "marca da garantia pelo equipamento");

// ---------- Kommo simulado ----------
type Chamada = { metodo: string; caminho: string; corpo: unknown };
function kommoSimulado(leads: { id: number; name: string; pipeline_id: number; contato: number; msg?: string; status_id?: number }[], opcoes: { salesbot?: number; apagaEmoji?: boolean; semConversas?: boolean; status?: string[] } = {}) {
  const chamadas: Chamada[] = [];
  const campos = new Map<number, Record<number, string>>();
  for (const l of leads) if (l.msg) campos.set(l.id, { [CAMPO_MENSAGEM]: l.msg });
  const resp = (status: number, json: unknown) => ({ status, json, texto: json === null ? "" : JSON.stringify(json) });
  const leadApi = (l: (typeof leads)[number]) => ({
    id: l.id, name: l.name, pipeline_id: l.pipeline_id, status_id: l.status_id,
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
    if (m && metodo === "PATCH" && corpo.status_id) {
      const l = leads.find((x) => x.id === Number(m![1]));
      if (l) l.status_id = corpo.status_id;
      return resp(200, { id: Number(m[1]) });
    }
    if (m && metodo === "PATCH") {
      const c: Record<number, string> = { ...(campos.get(Number(m[1])) ?? {}) };
      for (const f of corpo.custom_fields_values) c[f.field_id] = opcoes.apagaEmoji ? String(f.values[0].value).replace(/⚠/g, "") : f.values[0].value;
      campos.set(Number(m[1]), c);
      return resp(200, { id: Number(m[1]) });
    }
    if (m && metodo === "GET") {
      const l = leads.find((x) => x.id === Number(m![1]));
      return l ? resp(200, leadApi(l)) : resp(404, { title: "Not found" });
    }
    if (u.pathname === "/api/v2/salesbot/run") return resp(opcoes.salesbot ?? 202, opcoes.salesbot && opcoes.salesbot >= 400 ? { title: "Bad request", detail: "bot not found" } : { success: true });
    if (u.pathname === "/api/v4/talks") return opcoes.semConversas ? resp(403, { title: "Forbidden" }) : resp(200, { _embedded: { talks: [{ talk_id: 77, updated_at: 2000000000 }] } });
    if (u.pathname === "/api/v4/talks/77/messages") return opcoes.semConversas ? resp(403, { title: "Forbidden" }) : resp(200, { _embedded: { messages: (opcoes.status ?? ["delivered", "delivered"]).map((d) => ({ type: "outgoing", delivery_status: d })).concat([{ type: "incoming", delivery_status: "delivered" }]) } });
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

// ---------- garantia (sem Combinado) e entrega ----------
{
  const k = kommoSimulado([]);
  const r = await enviarBoasVindasPeloKommo(k.pedido, { ...base, mensagem: garReal, combinado: "" });
  const patch = k.chamadas.find((c) => c.metodo === "PATCH");
  ok(r.ok && (patch?.corpo as { custom_fields_values: unknown[] }).custom_fields_values.length === 1, "garantia: grava só a boas-vindas (sem Combinado)");
}
{
  const k = kommoSimulado([]);
  const e = await entregaDesde(k.pedido, 24962, 1, 1999999000);
  ok(e.lido && e.saidas === 2 && e.entregues === 2 && luzEntrega(e, 2) === "verde", "entrega: 2 saídas entregues = verde (ignora as que chegaram do cliente)");
  const k2 = kommoSimulado([], { status: ["delivered", "error"] });
  const e2 = await entregaDesde(k2.pedido, 24962, 1, 1999999000);
  ok(luzEntrega(e2, 2) === "vermelha" && /ERRO/.test(e2.detalhe), "entrega: erro no WhatsApp = vermelha");
  const k3 = kommoSimulado([], { status: ["sent"] });
  ok(luzEntrega(await entregaDesde(k3.pedido, 24962, 1, 1999999000), 2) === "amarela", "entrega: só 'sent' = amarela (aguardando)");
  const k4 = kommoSimulado([], { semConversas: true });
  const e4 = await entregaDesde(k4.pedido, 24962, 1, 0);
  ok(!e4.lido && luzEntrega(e4, 2) === "amarela" && /permissão/.test(e4.detalhe), "sem permissão de ler conversas: fica amarela e diz por quê");
}

// ---------- orçamento pelo Kommo ----------
const textoOrc = textoOrcamento({ ...orc, numero: "95100" });
const baseOrc = { numero: "95100", contatoKommoId: 24962, mensagem: textoOrc, reenviar: false };
{
  const k = kommoSimulado([{ id: 5, name: "OS 95100", pipeline_id: FUNIL_OS, contato: 24962, msg, status_id: ETAPA_MAQUINA_RECEBIDA }]);
  const r = await enviarOrcamentoPeloKommo(k.pedido, baseOrc);
  ok(r.ok && k.campos.get(5)?.[CAMPO_MENSAGEM] === textoOrc, "orçamento: grava o texto no campo do lead");
  const mover = k.chamadas.findIndex((c) => c.metodo === "PATCH" && (c.corpo as { status_id?: number }).status_id === ETAPA_ORCAMENTO_ENVIADO);
  const gravar = k.chamadas.findIndex((c) => c.metodo === "PATCH" && (c.corpo as { custom_fields_values?: unknown }).custom_fields_values);
  ok(gravar >= 0 && mover > gravar, "orçamento: grava o texto ANTES de mover para Orçamento enviado");
  ok(!k.chamadas.some((c) => c.caminho === "/api/v2/salesbot/run"), "orçamento: ao mover, NÃO roda o salesbot (a automação já roda; sairia em dobro)");
  const r2 = await enviarOrcamentoPeloKommo(k.pedido, baseOrc);
  ok(!r2.ok && r2.jaEnviada === true, "orçamento já enviado: não reenvia sozinho");
  const r3 = await enviarOrcamentoPeloKommo(k.pedido, { ...baseOrc, reenviar: true });
  ok(r3.ok && k.chamadas.filter((c) => c.caminho === "/api/v2/salesbot/run").length === 1, "reenvio com lead já em Orçamento enviado: roda o salesbot uma vez");
}
{
  const k = kommoSimulado([{ id: 7, name: "OS 95100", pipeline_id: FUNIL_OS, contato: 111 }]);
  const r = await enviarOrcamentoPeloKommo(k.pedido, baseOrc);
  ok(!r.ok && !k.chamadas.some((c) => c.metodo !== "GET"), "orçamento: lead da OS em outro contato, para sem gravar");
}

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
