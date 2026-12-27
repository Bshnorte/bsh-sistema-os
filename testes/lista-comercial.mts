// Lista diária do Neto e resumo do gestor. Dados FICTÍCIOS.
// Uso: npm run teste:lista-comercial   (VER=1 mostra os textos)
import { assuntoDaLista, impedimentos, lerEtapa, momentoDe, prioridades, textoFechamento, textoLembrete, textoManha, textoResumo, type Dia, type OsLista } from "../src/lib/lista-comercial.ts";
import { conferirContato, contatosPorOs, type Contato } from "../src/lib/painel-contatos.ts";
import { assuntoDe } from "../src/lib/painel-filtros.ts";
import { situacaoDoPainel } from "../src/lib/painel.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const hoje = "2026-12-28", datas = { hoje, proximo: "2026-12-29" }, fer = new Set<string>();
let n = 0;
const os = (situacao: string, cliente: string, x: Partial<OsLista> = {}): OsLista => {
  const s = situacaoDoPainel(situacao), id = ++n;
  return { bling_id: id, numero: String(97000 + id), situacao, chave: s.chave, grupo: s.grupo, data: "2026-12-14", cliente, pessoa: "juridica", maquina: "MARTELETE", marca: "Bosch",
    dias: 6, faixa: "ok", falta: 100, valor: x.falta ?? 100, chance: null, vendedor: 1, acao: "", textoBusca: "", dataPrevista: null, taxaReceber: null, conferirPagamento: false, ...x };
};
const lista: OsLista[] = [
  ...Array.from({ length: 6 }, () => os("Aguardando aprovação", "Cliente Grande Naval Ltda", { falta: 700, textoBusca: "lista de excecao bsh" })),
  os("Aguardando aprovação", "Cliente Médio", { falta: 900 }), os("Aguardando aprovação", "Cliente Ontem", { falta: 9999, dias: 1 }), os("Aguardando aprovação", "Cliente Velho", { falta: 9999, data: "2026-08-01" }),
  os("Aguardando consultor", "Cliente Instala", { falta: 4000, dias: 4 }), os("Aguardando consultor", "Cliente Marcador", { falta: 13180, dias: 20 }),
  os("Aguardando peça", "Construtora Teste", { falta: 600, dataPrevista: "2026-12-23" }), os("Aguardando peça", "Construtora Teste", { falta: 500, dataPrevista: "2026-12-24" }),
  os("serviço concluído", "Cliente Plásticos", { falta: 990 }), os("serviço concluído", "Cliente Pago", { falta: 0 }), os("serviço concluído", "Fulano de Tal 83765689220", { falta: 300, conferirPagamento: true }),
  os("Não aprovada", "Cliente Recusou", { valor: 800, taxaReceber: 50 }),
];
const dia = (contatos: Contato[] = [], l = lista): Dia => {
  const u = contatosPorOs(contatos, hoje);
  return { datas, lista: l.map((o) => ({ ...o, contato: u.get(o.bling_id) ?? null })), contatos, neto: new Set(["neto"]),
    meta: { entradas: 12, aprovacoes: 11, valor: 3780 }, hoje: { entradas: 1, aprovacoes: 1, valor: 367 }, mes: { entradas: 210, aprovacoes: 139, valor: 36289 }, metaMes: { entradas: 300, aprovacoes: 270, valor: 94500 } };
};
let c = 0;
const falar = (o: OsLista, resultado: string, x: { obs?: string; em?: string; por?: string } = {}): Contato => {
  const f = assuntoDe(o), r = conferirContato({ fila: f, resultado, obs: x.obs }, x.em ?? hoje, fer);
  if (!r.ok) throw new Error(r.erro);
  return { id: ++c, bling_id: o.bling_id, numero: o.numero, fila: f, resultado, dia: r.dia, motivo: r.motivo, obs: r.obs, volta: r.volta, por: x.por ?? "neto", quem: "Neto", quando: x.em ?? hoje, hora: "10:00" };
};
const mostra = (t: string | null) => { if (process.env.VER) console.log(`\n${t}\n[${t?.length}]\n`); return t ?? ""; };

ok(momentoDe(449, false) === null && momentoDe(450, false) === "manha" && momentoDe(545, false) === null && momentoDe(850, false) === "lembrete" && momentoDe(1025, false) === "fechamento", "horários de dia útil");
ok(momentoDe(850, true) === null && momentoDe(730, true) === "fechamento" && momentoDe(1025, true) === null, "sábado: fecha às 12h, sem lembrete");
ok(lerEtapa(undefined) === 1 && lerEtapa({ etapa: "3" }) === 1 && lerEtapa({ etapa: 0 }) === 0 && lerEtapa({ etapa: 2 }) === 2, "sem escolha do gestor, nada vai direto ao Neto");

const p = prioridades(dia().lista, datas);
ok(p.map((i) => i.assunto).join() === "ri,en,en,ap,ap,pr,pr,re", "assuntos na ordem: data, enviar, aprovar, receber, recuperar");
ok(p.find((i) => i.assunto === "ap")!.os.length === 6 && p.find((i) => i.assunto === "ap")!.valor === 4200, "várias OS do mesmo cliente viram uma conversa");
ok(!p.some((i) => /Ontem|Velho|Pago/.test(i.cliente)), "de ontem, com mais de 90 dias ou já paga não entra");
let t = mostra(textoManha(dia()));
ok(t.includes("6 OS (97001, 97002, 97003…), R$ 4.200, por e-mail") && t.includes("venceu qua 23/12") && t.includes("conferir valor") && t.includes("ver se já pagou"), "avisos de cada item");
ok(!/83765689220/.test(t) && t.includes("Fulano de Tal,"), "documento do cliente não aparece");
ok(t.includes("11 aprovações, R$ 3.780, 12 entradas") && t.length <= 930, "metas do dia e tamanho");
const muitas = Array.from({ length: 200 }, (_, i) => os(["Aguardando aprovação", "Aguardando consultor", "serviço concluído", "Aguardando peça"][i % 4], `Empresa de Nome Muito Comprido ${i} Comércio e Serviços Ltda`, { falta: 100 + i, dataPrevista: "2026-12-20", textoBusca: "lista de excecao", conferirPagamento: true }));
ok(textoManha(dia([], muitas)).length <= 930 && textoManha(dia([], muitas)).includes("Preciso do gestor"), "lista grande cabe na mensagem, com o fim inteiro");
ok(textoManha(dia([], [])).includes("Nenhuma OS") && textoLembrete(dia([], [])) === null, "sem nada a fazer: diz isso; lembrete não sai");

ok(!conferirContato({ fila: "ap", resultado: "gestor" }, hoje, fer).ok && conferirContato({ fila: "ap", resultado: "gestor", obs: "Quer 20%" }, hoje, fer).ok, "preciso do gestor exige dizer o quê");
const feitos = [falar(lista[6], "gestor", { obs: "Quer 20% de desconto" }), falar(lista[13], "nao_respondeu"), falar(lista[0], "nao_respondeu", { em: "2026-12-26" }), falar(lista[1], "autorizacao", { por: "outro" })];
const d = dia(feitos);
ok(assuntoDaLista(d.lista[6], datas) === "" && !prioridades(d.lista, datas).some((i) => i.cliente === "Cliente Médio"), "conversa registrada sai da lista");
t = mostra(textoManha(d));
ok(t.includes("Retornos de hoje: 1."), "retorno combinado volta no dia");
t = mostra(textoLembrete(d));
ok(t.includes("2 conversas registradas") && (t.match(/^\d\./gm) ?? []).length === 4, "lembrete: o que fez e os 4 maiores em aberto");
t = mostra(textoFechamento(d));
ok(t.includes("preciso do gestor 1") && t.includes("não respondeu 1") && t.includes("2 retornos marcados"), "fechamento conta só as conversas do Neto de hoje");
t = mostra(textoResumo(d));
ok(impedimentos(d).join() === "OS 97007: Quer 20% de desconto" && t.includes("PRECISAM DE VOCÊ (1):\nOS 97007"), "impedimento chega ao resumo");
ok(t.includes("2 OS com data vencida") && t.includes("1 OS com pagamento a conferir") && t.includes("R$ 36.289 de R$ 94.500"), "resumo das três frentes");
const presos = muitas.filter((o) => assuntoDe(o)).map((o) => falar(o, "gestor", { obs: "x".repeat(200) }));
ok(textoResumo(dia(presos, muitas)).length <= 930 && textoResumo(dia(presos, muitas)).includes("E mais"), "muitos impedimentos: corta e diz quantos faltam");
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo"); process.exit(falhas ? 1 : 0);
