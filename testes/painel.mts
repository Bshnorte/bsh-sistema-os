// Regras do Painel de OS, visão operacional (pedaço 2).
// Uso: node --experimental-strip-types testes/painel.mts
import {
  desdeQuando, diasCorridos, diasNaSituacao, diasUteis, faixaDe, LIMITES_INICIAIS, ESTADIA_INICIAL, lerLimites,
  ordenar, proximaAcao, situacaoDoPainel, totais, valorDaOs, valorEstadia, type LinhaPainel, type Mudanca,
  lerPagamento, linhaLiberado, linhaPassagem, taxaNoBling, lerReais, alocarPagamentos, decisaoDaOs, montarBaseChance, chanceDeFechar, metricaDoMes, lojaAberta, cartoesValidos,
} from "../src/lib/painel.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

// Situações reais do Bling
const sit = (n: string) => situacaoDoPainel(n).chave;
ok(sit("serviço concluído") === "servico_concluido", "serviço concluído → receber");
ok(situacaoDoPainel("serviço concluído").grupo === "receber", "grupo receber");
ok(sit("Aprovada") === "aprovada" && sit("Em andamento") === "em_andamento", "Aprovada / Em andamento");
ok(sit("aguardando peça") === "aguardando_peca" && sit("Aguardando componentes") === "aguardando_componentes", "peça / componentes");
ok(situacaoDoPainel("Aguardando componentes").grupo === "faturar", "componentes vai faturar");
ok(sit("Aguardando aprovação") === "aguardando_aprovacao" && situacaoDoPainel("Orçada").grupo === "negociacao", "negociação");
ok(sit("Liberado para negociação") === "orcada", "Liberado para negociação conta com Orçada");
ok(sit("Aguardando consultor") === "orcada" && sit("Aguardando aprovação") === "aguardando_aprovacao", "Aguardando consultor conta com Orçada");
ok(sit("Em aberto") === "em_aberto", "Em aberto → a orçar");
ok(sit("Não aprovada") === "nao_aprovada" && sit("montar equipamento") === "montar", "recusadas");
ok(sit("remontado sem conserto") === "remontado", "remontado não confunde com montar");
ok(situacaoDoPainel("Não aprovada").grupo === "recusadas", "não aprovada é recusada");
ok(situacaoDoPainel("Qualquer outra").grupo === "outras", "situação desconhecida = outras");

// Valor
ok(valorDaOs(250.5) === 250.5 && valorDaOs("100") === 100, "valor normal");
ok(valorDaOs(100000) === null && valorDaOs(20000) === null, "marcador ≥ R$ 20 mil fica fora");
ok(valorDaOs(null) === null, "sem total");

// Dias
ok(diasCorridos("2026-12-01", "2026-12-11") === 10, "dias corridos");
const fer = new Set(["2026-12-08"]);
// 04/12 sex → 11/12 sex: seg 7, ter 8 (feriado), qua 9, qui 10, sex 11 = 4 úteis
ok(diasUteis("2026-12-04", "2026-12-11", fer) === 4, "dias úteis sem sábado, domingo e feriado");
ok(diasUteis("2026-12-11", "2026-12-12", fer) === 0, "sábado não conta");
ok(diasNaSituacao("2026-12-04", LIMITES_INICIAIS.conserto, "2026-12-11", fer) === 4, "conserto conta em dias úteis");
ok(diasNaSituacao("2026-12-04", LIMITES_INICIAIS.em_aberto, "2026-12-11", fer) === 7, "outras contam corridos");

// Faixa
ok(faixaDe(0, LIMITES_INICIAIS.em_aberto) === "ok", "em aberto hoje = ok");
ok(faixaDe(1, LIMITES_INICIAIS.em_aberto) === "amarelo", "em aberto 1 dia = amarelo");
ok(faixaDe(2, LIMITES_INICIAIS.em_aberto) === "vermelho", "em aberto 2 dias = atrasada");
ok(faixaDe(1, LIMITES_INICIAIS.orcada) === "vermelho", "orçada 1 dia = atrasada");
ok(faixaDe(null, LIMITES_INICIAIS.orcada) === "sem" && faixaDe(9, null) === "sem", "sem dado = sem faixa");

// Desde quando
const os = (s: string, data = "2026-11-20", conc: string | null = null) => ({ situacao_nome: s, data, data_conclusao: conc });
const h = (s: string, visto: string, origem: Mudanca["origem"]): Mudanca => ({ situacao_nome: s, visto_em: visto, origem });
let d = desdeQuando(os("serviço concluído", "2026-11-20", "2026-12-01"), []);
ok(d.desde === "2026-12-01" && !d.estimado, "pronta conta da conclusão");
d = desdeQuando(os("serviço concluído", "2026-11-20", "0000-00-00"), []);
ok(d.desde === "2026-11-20" && d.estimado, "conclusão vazia no Bling: usa a entrada, estimado");
d = desdeQuando(os("Em aberto"), [h("Em aberto", "2026-12-11T05:00:00Z", "inicio_registro")]);
ok(d.desde === "2026-11-20" && d.estimado && d.inicioRegistro === "2026-12-11", "já estava antes do registro: entrada, estimado");
d = desdeQuando(os("Orçada"), [h("Em aberto", "2026-12-11T05:00:00Z", "inicio_registro"), h("Orçada", "2026-12-12T15:00:00Z", "mudanca")]);
ok(d.desde === "2026-12-12" && !d.estimado, "mudança vista: data exata");
d = desdeQuando(os("Em andamento"), [
  h("Aguardando aprovação", "2026-12-11T05:00:00Z", "inicio_registro"),
  h("Aprovada", "2026-12-14T13:00:00Z", "mudanca"),
  h("Em andamento", "2026-12-15T13:00:00Z", "mudanca"),
]);
ok(d.desde === "2026-12-14" && !d.estimado, "Em andamento conta desde a aprovação");
d = desdeQuando(os("Aprovada"), [h("Aprovada", "2026-12-12T02:00:00Z", "mudanca")]);
ok(d.desde === "2026-12-11", "hora vira dia de Manaus (02h UTC = 22h do dia anterior)");
d = desdeQuando(os("Aprovada"), [h("Aprovada", "2026-12-11T05:00:00Z", "inicio_registro")]);
ok(d.estimado && d.desde === "2026-11-20", "aprovada antes do registro: estimado pela entrada");

// Estadia e próxima ação
ok(valorEstadia(7, ESTADIA_INICIAL) === 0 && valorEstadia(8, ESTADIA_INICIAL) === 2 && valorEstadia(12, ESTADIA_INICIAL) === 10, "estadia R$ 2 por dia a partir do 8º");
const L = LIMITES_INICIAIS;
ok(proximaAcao("servico_concluido", 3, L.servico_concluido, ESTADIA_INICIAL) === "Aguardar retirada", "pronta há 3 dias");
ok(proximaAcao("servico_concluido", 6, L.servico_concluido, ESTADIA_INICIAL).includes("estadia em 2 dias"), "pronta há 6 dias: lembrar");
ok(/estadia R\$\s?10,00/.test(proximaAcao("servico_concluido", 12, L.servico_concluido, ESTADIA_INICIAL)), "pronta há 12 dias: cobrar com valor");
ok(proximaAcao("aguardando_aprovacao", 1, L.aguardando_aprovacao, ESTADIA_INICIAL).startsWith("Aguardar"), "orçamento 1 dia: aguardar");
ok(proximaAcao("aguardando_aprovacao", 3, L.aguardando_aprovacao, ESTADIA_INICIAL).startsWith("Make"), "orçamento 2-5 dias: Make lembra");
ok(proximaAcao("aguardando_aprovacao", 6, L.aguardando_aprovacao, ESTADIA_INICIAL).startsWith("Ligar"), "orçamento parado: ligar");
ok(proximaAcao("em_andamento", 4, L.conserto, ESTADIA_INICIAL).includes("passou do prazo"), "conserto no 4º dia útil: atrasado");
ok(proximaAcao("aguardando_peca", 10, L.aguardando_peca, ESTADIA_INICIAL).includes("cobrar fornecedor"), "peça atrasada");
ok(proximaAcao("em_aberto", 1, L.em_aberto, ESTADIA_INICIAL).startsWith("Cobrar"), "em aberto 1 dia: cobrar orçamento");

// Ordem e totais
const l = (id: number, faixa: LinhaPainel["faixa"], valor: number | null, dias: number, grupo: LinhaPainel["grupo"] = "faturar"): LinhaPainel =>
  ({ bling_id: id, chave: "x", grupo, faixa, valor, dias });
const ord = ordenar([l(1, "ok", 1000, 1), l(2, "vermelho", 50, 3), l(3, "ok", 100, 20), l(4, "vermelho", 500, 5)]).map((x) => x.bling_id);
ok(ord.join(",") === "4,2,3,1", `atrasadas primeiro, depois valor × dias (${ord.join(",")})`);
const t = totais([l(1, "vermelho", 100, 5, "receber"), l(2, "ok", 200, 1, "receber"), l(3, "vermelho", 300, 9, "recusadas"), l(4, "ok", null, 1, "orcar")]);
ok(t.porGrupo.get("receber")?.qtd === 2 && t.porGrupo.get("receber")?.soma === 300, "soma do grupo");
ok(t.atrasadas === 1 && t.atrasadasValor === 100, "atrasadas sem as recusadas");

// Parâmetros vindos do banco
const lim = lerLimites({ em_aberto: { amarelo: 2, vermelho: 3 }, orcada: { amarelo: "x" } });
ok(lim.em_aberto.vermelho === 3 && lim.orcada.vermelho === 1 && lim.conserto.uteis === true, "limites do banco com reserva dos iniciais");

// Pagamentos nas observações internas
ok(lerReais("1.505,99") === 1505.99 && lerReais("500,00") === 500 && lerReais("500") === 500 && lerReais("500.50") === 500.5 && lerReais("1.500") === 1500, "valores em reais");
let pg = lerPagamento("PAGOU R$ 500,00 PIX INTER 23/11/2026 OS94631/OS94632");
ok(pg.pago === 500 && !pg.conferir && pg.osCitadas.join() === "94631,94632", "exemplo do gestor: pagou 500 e cita 2 OS");
pg = lerPagamento("pg r$300 dinheiro 01/12 | Pagou RS 1.200,50 pix");
ok(pg.pago === 1500.5, "soma PG e PAGOU, minúsculas, RS sem cifrão: " + pg.pago);
pg = lerPagamento("PAGO R$150");
ok(pg.pago === 150, "PAGO R$ colado");
ok(["PG R$ 105,00 PIX", "Taxa de análise paga em dinheiro", "taxa de análise dispensada"].every(taxaNoBling), "taxa no Bling: valor pago, taxa paga ou dispensada");
const lib = linhaLiberado("Caio Silva", "25/12/2026", true);
ok(lib === "LIBERADO SEM PAGAMENTO POR CAIO em 25/12/2026, VAI PAGAR NA RETIRADA" && taxaNoBling(`Caixa azul\n${lib}`) && lerPagamento(lib).pago === 0 && !lerPagamento(lib).conferir, "liberado sem pagamento: pode remontar e não conta como pago");
const pas = linhaPassagem("Marcus Cesar", "25/12/2026");
ok(!taxaNoBling(pas) && !lerPagamento(pas).conferir && lerPagamento(pas).osCitadas.length === 0, "passagem para a PP Olympio não mexe na conta de pagamentos");
ok(![null, "taxa de análise informada R$ 105,00", "TAXA NÃO PAGA", "taxa a ser paga na retirada", "PECA DOADA 123 em 25/12/2026"].some(taxaNoBling), "sem a taxa: só informada, não paga ou por pagar");
pg = lerPagamento("cliente disse que vai pagar sexta; pagou sinal");
ok(pg.pago === 0 && pg.conferir, "fala em pagamento sem valor: conferir, não abate");
pg = lerPagamento("orçamento enviado, aguardando");
ok(pg.pago === 0 && !pg.conferir, "sem pagamento: nada");
ok(lerPagamento("PAGAMENTO R$ 100,00").pago === 0, "PAGAMENTO R$ não é confirmação de pago");
const al = alocarPagamentos([
  { numero: "94631", valor: 300, obs: "PAGOU R$ 500,00 PIX OS94631/OS94632" },
  { numero: "94632", valor: 700, obs: "PAGOU R$ 500,00 PIX OS94631/OS94632" },
  { numero: "90000", valor: 200, obs: "PG R$ 50" },
  { numero: "90001", valor: 100, obs: "pagou sinal" },
  { numero: "90002", valor: 100, obs: "PG R$ 150" },
]);
ok(al.get("94631")?.pago === 150 && al.get("94632")?.pago === 350, "pagamento de 2 OS dividido pelo valor, contado uma vez só");
ok(al.get("94632")?.falta === 350 && al.get("94631")?.grupo.length === 2, "falta receber do grupo");
ok(al.get("90000")?.falta === 150, "abate simples");
ok(al.get("90001")?.conferir === true && al.get("90001")?.falta === 100, "duvidoso não abate");
ok(al.get("90002")?.conferir === true && al.get("90002")?.falta === 0, "pagou mais que o valor: conferir");
const al2 = alocarPagamentos([{ numero: "94631", valor: 300, obs: "PAGOU R$ 500,00 OS94631/OS94632" }], new Map([["94632", 700]]));
ok(al2.get("94631")?.pago === 150, "OS do grupo fora da lista entra no rateio pelo valor");

// Chance de fechar
ok(decisaoDaOs("Finalizada") === "aprovada" && decisaoDaOs("Finalizada sem conserto") === "recusada", "decisão: finalizada x sem conserto");
ok(decisaoDaOs("remontado sem conserto") === "recusada" && decisaoDaOs("Orçada") === null, "decisão: remontado / ainda em negociação");
const hist = [
  ...Array.from({ length: 40 }, (_, i) => ({ situacao: i < 36 ? "Finalizada" : "Finalizada sem conserto", valor: 150, grupo: "martelete", cliente: null })),
  ...Array.from({ length: 40 }, (_, i) => ({ situacao: i < 16 ? "Finalizada" : "Não aprovada", valor: 1500, grupo: "martelete", cliente: null })),
  ...Array.from({ length: 4 }, () => ({ situacao: "Finalizada sem conserto", valor: 150, grupo: "martelete", cliente: "C1" })),
];
const base = montarBaseChance(hist);
const barato = chanceDeFechar(base, { valor: 120, grupo: "martelete", cliente: null });
const caro = chanceDeFechar(base, { valor: 1800, grupo: "martelete", cliente: null });
ok(!!barato && !!caro && barato.pct > caro.pct, `valor baixo fecha mais (${barato?.pct}% x ${caro?.pct}%)`);
ok(caro?.rotulo === "Baixa", "orçamento caro de martelete: chance baixa");
const cli = chanceDeFechar(base, { valor: 120, grupo: "martelete", cliente: "C1" });
ok(!!cli && cli.pct < barato!.pct, `cliente que sempre recusa puxa para baixo (${cli?.pct}%)`);
ok(chanceDeFechar(montarBaseChance([]), { valor: 1, grupo: "x", cliente: null }) === null, "sem histórico: sem chance");

// OS novas do mês
const ferM = new Set(["2026-11-20"]);
ok(!lojaAberta("2026-12-13", ferM) && lojaAberta("2026-12-12", ferM) && !lojaAberta("2026-11-20", ferM), "loja: domingo e feriado fechados, sábado aberto");
const porDia = new Map<string, number>();
for (let d = new Date("2025-12-01T12:00:00Z"); d <= new Date("2026-11-30T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
  const k = d.toISOString().slice(0, 10);
  if (lojaAberta(k, ferM)) porDia.set(k, 10);
}
for (const k of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]) porDia.set(k, 12);
const mm = metricaDoMes(porDia, "2026-12-05", ferM);
ok(mm.mediaEsperada === 10 && mm.entraram === 60 && mm.esperadoAteHoje === 50, `esperado até hoje (${mm.entraram} de ${mm.esperadoAteHoje})`);
ok(mm.faixa === "verde" && mm.projecao === 12 * 27 && mm.esperadoMes === 270, `projeção do mês (${mm.projecao} de ${mm.esperadoMes})`);
const mm2 = metricaDoMes(new Map([...porDia].map(([k, v]) => [k, k >= "2026-12-01" ? 8 : v])), "2026-12-05", ferM);
ok(mm2.faixa === "vermelho", "ritmo 80% do esperado: vermelho");
ok(cartoesValidos(["hoje", "xx"]).join() === "hoje,em_aberto" && cartoesValidos(null).join() === "atrasadas,em_aberto", "cartões escolhidos com padrão");

// Manutenção inviável (gestor, 18/12/2026)
{
  const { ehManutencaoInviavel, taxaAnalise, SITUACAO_INVIAVEL } = await import("../src/lib/painel.ts");
  ok(ehManutencaoInviavel("REVISÃO IA X\nCONSERTO INVIAVEL: Não existem mais peças") && ehManutencaoInviavel("conserto inviável: x"), "marca CONSERTO INVIAVEL reconhecida");
  ok(!ehManutencaoInviavel("cliente disse que o conserto inviavel seria ruim") && !ehManutencaoInviavel(null), "só a marca no começo da linha");
  ok(taxaAnalise(85) === 60 && taxaAnalise(100) === 70 && taxaAnalise(0) === 0 && taxaAnalise(null) === 0, "taxa 70% arredondada para cima de 5 em 5");
  ok(SITUACAO_INVIAVEL.grupo === "recusadas" && SITUACAO_INVIAVEL.rotulo === "Manutenção inviável", "fora das somas, com nome próprio");
}

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
