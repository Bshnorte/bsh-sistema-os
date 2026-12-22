// Envio da cotação pelo Kommo contra um Kommo SIMULADO (nada sai de verdade).
// Uso: node --experimental-strip-types testes/cotacao-kommo.mts
import { enviarCotacaoPeloKommo, nomeLeadCotacao } from "../src/lib/cotacao-kommo.ts";
import { CAMPO_MENSAGEM, FUNIL_OS, SALESBOT_BOAS_VINDAS, type PedidoKommo } from "../src/lib/kommo-envio-nucleo.ts";
import { bloqueiosPedido, celularValido, corpoPedidoVenda, novoCodigoCotacao, CODIGO_COTACAO, type ItemCotacao } from "../src/lib/cotacao.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "OK    " : "FALHA "}${nome}${ok ? "" : ` => ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}

type Lead = { id: number; name: string; pipeline_id: number; custom_fields_values: { field_id: number; values: { value: string }[] }[]; _embedded: { contacts: { id: number }[] } };
function kommoFalso(inicial: Lead[] = []) {
  const leads = [...inicial];
  const bots: { bot_id: number; entity_id: number }[] = [];
  let prox = 900;
  const pedido: PedidoKommo = async (caminho, init) => {
    const m = init?.method ?? "GET";
    const ok = (json: unknown, status = 200) => ({ status, json, texto: JSON.stringify(json) });
    if (m === "GET" && caminho.startsWith("/api/v4/leads?")) {
      const q = decodeURIComponent(/query=([^&]*)/.exec(caminho)![1]);
      const l = leads.filter((x) => x.name.includes(q));
      return l.length ? ok({ _embedded: { leads: l } }) : { status: 204, json: null, texto: "" };
    }
    if (m === "POST" && caminho === "/api/v4/leads") {
      const [b] = JSON.parse(init!.body!);
      const l: Lead = { id: prox++, name: b.name, pipeline_id: b.pipeline_id, custom_fields_values: [], _embedded: b._embedded };
      leads.push(l);
      return ok({ _embedded: { leads: [{ id: l.id }] } });
    }
    const um = /^\/api\/v4\/leads\/(\d+)$/.exec(caminho);
    if (um) {
      const l = leads.find((x) => x.id === Number(um[1]))!;
      if (m === "PATCH") { l.custom_fields_values = JSON.parse(init!.body!).custom_fields_values; return ok({ id: l.id }); }
      return ok(l);
    }
    if (m === "POST" && caminho === "/api/v2/salesbot/run") { bots.push(...JSON.parse(init!.body!)); return ok({}, 202); }
    return { status: 404, json: null, texto: "nao simulado" };
  };
  return { pedido, leads, bots };
}

const codigo = "COT-261222-AB12";
{
  const k = kommoFalso();
  const r = await enviarCotacaoPeloKommo(k.pedido, { codigo, contatoKommoId: 77, mensagem: "*BSH Norte · Cotação*\nteste", reenviar: false });
  igual("envia: cria lead, grava texto, roda salesbot #4", [r.ok, k.leads.length, k.leads[0].name, k.leads[0].pipeline_id, k.bots.map((b) => b.bot_id)], [true, 1, nomeLeadCotacao(codigo), FUNIL_OS, [SALESBOT_BOAS_VINDAS]]);
  igual("texto no campo Orcamento WhatsApp", k.leads[0].custom_fields_values[0].field_id, CAMPO_MENSAGEM);
  const r2 = await enviarCotacaoPeloKommo(k.pedido, { codigo, contatoKommoId: 77, mensagem: "*BSH Norte · Cotação*\nteste", reenviar: false });
  igual("repetir o mesmo texto não reenvia", [r2.ok, r2.jaEnviada, k.bots.length], [false, true, 1]);
  const r3 = await enviarCotacaoPeloKommo(k.pedido, { codigo, contatoKommoId: 77, mensagem: "*BSH Norte · Cotação*\nteste", reenviar: true });
  igual("Enviar de novo reenvia no mesmo lead", [r3.ok, k.leads.length, k.bots.length], [true, 1, 2]);
  const r4 = await enviarCotacaoPeloKommo(k.pedido, { codigo, contatoKommoId: 88, mensagem: "outro", reenviar: false });
  igual("lead da cotação em outro contato: não envia", [r4.ok, k.bots.length], [false, 2]);
}
{
  const k = kommoFalso();
  const r = await enviarCotacaoPeloKommo(k.pedido, { codigo, contatoKommoId: 77, mensagem: "x *Problema relatado:* y", reenviar: false });
  igual("texto com Problema relatado é recusado", [r.ok, k.leads.length, k.bots.length], [false, 0, 0]);
}

// Pedido de venda (puro)
const item = (o: Partial<ItemCotacao>): ItemCotacao => ({ chave: "A", codigo: "A1", nome: "PECA", marca: "Makita", tipo: "Peça", origem: "t", quantidade: 2, precoBling: 10, saldoBling: 1, custo: 4, origemCusto: "makita", saldoMakita: 0, idBling: 555, ...o });
const cli = { blingId: 42, nome: "CLIENTE TESTE", celular: "92999990000" };
igual("bloqueios: sem cliente, vendedor, cadastro e preço", bloqueiosPedido([item({ idBling: null, codigo: "X" }), item({ chave: "B", codigo: "Y", precoBling: null, custo: null })], null, null).length, 4);
igual("sem bloqueio", bloqueiosPedido([item({})], cli, 14125501495), []);
const corpo = corpoPedidoVenda([item({ negociado: 9 })], cli, 14125501495, codigo, new Date("2026-12-22T03:30:00Z"));
igual("corpo do pedido", [corpo.data, corpo.contato.id, corpo.vendedor.id, corpo.itens[0].produto.id, corpo.itens[0].quantidade, corpo.itens[0].valor, corpo.observacoesInternas],
  ["2026-12-21", 42, 14125501495, 555, 2, 9, `COTAÇÃO RÁPIDA ${codigo} (sistema de OS)`]);
igual("código da cotação", [CODIGO_COTACAO.test(novoCodigoCotacao(new Date("2026-12-22T15:00:00Z"), () => 0)), novoCodigoCotacao(new Date("2026-12-22T15:00:00Z"), () => 0)], [true, "COT-261222-AAAA"]);
igual("celular", [celularValido("(92) 99999-0000"), celularValido("+55 92 3333-4444"), celularValido("1234")], ["92999990000", "9233334444", null]);

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
