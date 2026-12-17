// Regras do mapa vivo (Horizonte) e dos acontecimentos (BSH Pulse v0.2, pedaços 2 e 3). Dados fictícios.
// Uso: node --experimental-strip-types testes/mapa-vivo.mts
import {
  reconstruirFilas, velocidades, capacidadeNoPrazo, estimarFila, situacaoDaFila, diasParaEsvaziar, instantes, LINHAS, PRAZO_DIAS,
} from "../src/lib/bi/horizonte.ts";
import { detectar, CATALOGO, type EntradaRegras, type OsAtual } from "../src/lib/bi/acontecimentos.ts";
import type { RegistroSituacao, ChaveEstacao } from "../src/lib/gerencia.ts";
import { planejarAvisos, chaveDoAviso, MAX_AVISOS_POR_RODADA } from "../src/lib/bi/avisos.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const reg = (id: number, sit: string, em: string, origem: RegistroSituacao["origem"] = "mudanca", ant: string | null = null): RegistroSituacao =>
  ({ bling_id: id, situacao_nome: sit, situacao_anterior_nome: ant, visto_em: em, origem });

// ── Reconstrução do passado ──
const registros: RegistroSituacao[] = [
  reg(1, "Em aberto", "2026-12-11T15:00:00Z", "inicio_registro"),
  reg(1, "Orçada", "2026-12-12T15:00:00Z", "mudanca", "Em aberto"),
  reg(1, "Aprovada", "2026-12-13T15:00:00Z", "mudanca", "Orçada"),
  reg(2, "serviço concluído", "2026-12-11T15:00:00Z", "inicio_registro"),
  reg(2, "Finalizada", "2026-12-12T18:00:00Z", "mudanca", "serviço concluído"),
  reg(3, "Em aberto", "2026-12-12T20:00:00Z", "nova"),
  reg(4, "Aprovada", "2026-12-11T15:00:00Z", "inicio_registro"), // passivo (entrou há mais de 90 dias)
];
const info = new Map([[1, { data: "2026-12-10", valor: 300 }], [2, { data: "2026-12-01", valor: 500 }], [3, { data: "2026-12-12", valor: null }], [4, { data: "2026-08-01", valor: 900 }]]);
const [p1, p2, p3] = reconstruirFilas(registros, ["2026-12-11T16:00:00Z", "2026-12-12T21:00:00Z", "2026-12-13T16:00:00Z"], info);
ok(p1.filas.entrada.qtd === 1 && p1.filas.pronta.qtd === 1 && p1.filas.pronta.valor === 500, "11/12: 1 em Entrada, 1 Pronta com R$ 500");
ok(p2.filas.orcamento.qtd === 1 && p2.filas.entrada.qtd === 1 && p2.filas.pronta.qtd === 0, "12/12: OS 1 orçada, OS 3 nova em Entrada, OS 2 saiu (Finalizada não é fila)");
ok(p3.filas.pecas.qtd === 1 && p3.filas.pecas.valor === 300, "13/12: Aprovada conta em Peças; passivo antigo (OS 4) fica fora");
ok(p1.filas.pecas.qtd === 0, "passivo antigo não entra na fila nem no início");
ok(instantes("2026-12-11T00:00:00Z", "2026-12-11T07:00:00Z", 3).length === 4, "instantes de 3 em 3 horas incluem o último");

// ── Velocidade, capacidade e estimativa ──
const v = velocidades(registros, "2026-12-14T00:00:00Z", 7);
ok(Math.abs(v.orcamento.entra - 1 / 7) < 1e-9 && Math.abs(v.orcamento.sai - 1 / 7) < 1e-9, "Orçamento: entra e sai 1 em 7 dias");
ok(Math.abs(v.entrada.entra - 1 / 7) < 1e-9, "OS nova conta como entrada; início do registro não conta");
ok(v.pronta.sai > 0 && v.saida.entra > 0, "Finalizada sai da Pronta e entra na Saída");
ok(capacidadeNoPrazo("pecas", { entra: 1, sai: 2 }) === 2 * PRAZO_DIAS.pecas, "capacidade no prazo = saída × prazo (Little)");
ok(capacidadeNoPrazo("pecas", { entra: 1, sai: 0 }) === null, "sem saída medida = sem capacidade");
const est = estimarFila(10, { entra: 3, sai: 5 }, 7);
ok(est.length === 8 && est[0] === 10 && est[5] === 0 && est[7] === 0, "estimativa desce 2 por dia e nunca fica negativa");
ok(estimarFila(10, { entra: 5, sai: 3 }, 7)[7] === 24, "estimativa sobe 2 por dia");
ok(situacaoDaFila(13, 10) === "congestionada" && situacaoDaFila(8, 10) === "no_limite" && situacaoDaFila(3, 10) === "folga" && situacaoDaFila(3, null) === "sem_medida", "situação da fila: >120% congestionada, <50% folga");
ok(diasParaEsvaziar(10, { entra: 1, sai: 3 }) === 5 && diasParaEsvaziar(10, { entra: 3, sai: 3 }) === null && diasParaEsvaziar(0, { entra: 0, sai: 0 }) === 0, "dias para esvaziar");
ok(LINHAS.length === 8 && !LINHAS.includes("saida"), "8 linhas no Horizonte, sem a Saída");

// ── Acontecimentos ──
const filas = Object.fromEntries(["entrada", "orcamento", "consultor", "negociacao", "pecas", "oficina", "pronta", "sem_conserto", "saida"].map((k) => [k, { qtd: 0, valor: 0 }])) as EntradaRegras["filas"];
filas.negociacao = { qtd: 30, valor: 12000 };
filas.oficina = { qtd: 2, valor: 800 };
const cap = Object.fromEntries(Object.keys(filas).map((k) => [k, null])) as EntradaRegras["capacidade"];
cap.negociacao = 10; cap.oficina = 12;
const sit = Object.fromEntries(Object.keys(filas).map((k) => [k, situacaoDaFila(filas[k as ChaveEstacao].qtd, cap[k as ChaveEstacao])])) as EntradaRegras["situacaoFila"];
const abertas: OsAtual[] = [
  { bling_id: 10, numero: "95010", cliente: "ACME", cliente_id: "c1", situacao: "Aprovada", estacao: "pecas", valor: 400, dias: 2 },
  { bling_id: 11, numero: "95011", cliente: "ACME", cliente_id: "c1", situacao: "serviço concluído", estacao: "pronta", valor: 300, dias: 0 },
  { bling_id: 12, numero: "95012", cliente: "ACME", cliente_id: "c1", situacao: "serviço concluído", estacao: "pronta", valor: 200, dias: 7 },
  { bling_id: 13, numero: "95013", cliente: "Beta", cliente_id: "c2", situacao: "Aguardando componentes", estacao: "pecas", valor: 250, dias: 7 },
  { bling_id: 14, numero: "95014", cliente: "Gama", cliente_id: "c3", situacao: "Montar equipamento", estacao: "sem_conserto", valor: 100, dias: 30 },
  { bling_id: 15, numero: "95015", cliente: "Delta", cliente_id: "c4", situacao: "serviço concluído", estacao: "pronta", valor: 150, dias: 20 },
];
const agora = "2026-12-18T12:00:00Z";
const entrada: EntradaRegras = {
  agora, desde: "2026-12-17T12:00:00Z", diasJanela: 1, abertas, filas, capacidade: cap, situacaoFila: sit,
  valores: new Map(abertas.map((o) => [o.bling_id, { numero: o.numero, cliente: o.cliente, valor: o.valor }]).concat([[16, { numero: "95016", cliente: "", valor: 700 }]])),
  registros: [
    reg(10, "Aprovada", "2026-12-17T20:00:00Z", "mudanca", "Aguardando aprovação"),
    reg(11, "serviço concluído", "2026-12-18T10:00:00Z", "mudanca", "Consertar equipamento"),
    reg(16, "Finalizada", "2026-12-18T11:00:00Z", "mudanca", "serviço concluído"),
    reg(15, "serviço concluído", "2026-12-18T09:00:00Z", "mudanca", "Em aberto"), // pulou estações
    reg(13, "Aguardando componentes", "2026-12-16T10:00:00Z", "mudanca", "Aprovada"), // fora da janela
  ],
  mudancas: [
    { bling_id: 12, campo: "total", antes: "250.00", depois: "200.00", visto_em: "2026-12-18T08:00:00Z" },
    { bling_id: 10, campo: "data_prevista", antes: "2026-12-20", depois: "2026-12-22", visto_em: "2026-12-17T22:00:00Z" },
    { bling_id: 10, campo: "data_prevista", antes: "2026-12-22", depois: "2026-12-26", visto_em: "2026-12-18T07:00:00Z" },
    { bling_id: 11, campo: "desconto", antes: "5%", depois: "10%", visto_em: "2026-12-18T09:30:00Z" },
    { bling_id: 13, campo: "total", antes: "300.00", depois: "250.00", visto_em: "2026-12-16T08:00:00Z" }, // fora da janela
  ],
  entradasPorDia: [
    { dia: "2026-12-10", qtd: 10 }, { dia: "2026-12-11", qtd: 10 }, { dia: "2026-12-12", qtd: 9 }, { dia: "2026-12-14", qtd: 11 },
    { dia: "2026-12-15", qtd: 10 }, { dia: "2026-12-16", qtd: 10 }, { dia: "2026-12-17", qtd: 4 }, { dia: "2026-12-18", qtd: 1 },
  ],
};
const ac = detectar(entrada);
const de = (r: string) => ac.filter((a) => a.regra === r);
ok(de("valor_caiu").length === 1 && de("valor_caiu")[0].gravidade === "critico" && de("valor_caiu")[0].valor === 50, "valor caiu em OS pronta = crítico, R$ 50");
ok(de("data_combinada").length === 1 && de("data_combinada")[0].titulo.includes("2ª"), "data combinada: só a 2ª mudança vira acontecimento");
ok(de("desconto").length === 1, "desconto de 5% para 10% = problema");
ok(de("fora_do_mapa").length === 1 && de("fora_do_mapa")[0].os[0].numero === "95015", "Em aberto → serviço concluído = fora do mapa");
ok(de("aprovadas").length === 1 && de("aprovadas")[0].valor === 400, "aprovada na janela = oportunidade R$ 400");
ok(de("prontas").length === 1 && de("saidas").length === 1 && de("saidas")[0].valor === 700, "prontas e entregues da janela");
ok(de("retirar_junto").length === 1 && de("retirar_junto")[0].os.length === 2, "ACME com 2 prontas, uma nova: retirar junto");
ok(de("estadia").length === 1 && de("estadia")[0].os[0].numero === "95012", "pronta chegou a 7 dias = estadia (a de 20 dias não repete)");
ok(de("componentes").length === 1 && de("sem_conserto_30").length === 1, "componentes 7 dias e sem conserto 30 dias");
ok(de("fila_cheia").length === 1 && de("fila_cheia")[0].estacao === "negociacao", "Negociação 30 para 10 no prazo = congestionada");
ok(de("folga").length === 1 && de("folga")[0].estacao === "oficina", "Oficina 2 para 12 = folga");
ok(de("entradas_baixas").length === 1, "entradas de 17/12 (4) abaixo de 70% da média; o dia de hoje não conta");
ok(ac.every((a) => a.lado === "problema" || a.gravidade !== "critico"), "oportunidade nunca é crítica");
ok(ac[0].gravidade === "critico" && ac.findIndex((a) => a.lado === "oportunidade") > ac.findLastIndex((a) => a.lado === "problema"), "ordem: crítico primeiro, problemas antes das oportunidades");
ok(ac.every((a) => CATALOGO.some((c) => c.regra === a.regra && c.lado === a.lado)), "toda regra disparada está no catálogo com o mesmo lado");
ok(detectar({ ...entrada, desde: "2026-12-18T11:30:00Z" }).filter((a) => a.regra === "aprovadas").length === 0, "janela curta não pega a aprovação de ontem");

// ── Avisos críticos pela Chavinha ──
const criticos = ac.filter((a) => a.gravidade === "critico");
const base = planejarAvisos(ac, new Set(), true);
ok(base.mensagens.length === 0 && base.linhaDeBase.length === criticos.length, "1ª rodada: só linha de base, nenhum aviso");
const p1a = planejarAvisos(ac, new Set(), false);
ok(p1a.avisados.length === criticos.length && p1a.mensagens.length === criticos.length && p1a.mensagens[0].texto.startsWith("CRÍTICO"), "crítico novo vira aviso");
ok(p1a.avisados.every((a) => a.lado === "problema"), "oportunidade nunca vira aviso");
const p2a = planejarAvisos(ac, new Set(criticos.map(chaveDoAviso)), false);
ok(p2a.mensagens.length === 0, "já avisado não repete");
const muitos = Array.from({ length: MAX_AVISOS_POR_RODADA + 2 }, (_, i) => ({ ...criticos[0], visto_em: `2026-12-18T1${i}:00:00Z` }));
const p3a = planejarAvisos(muitos, new Set(), false);
ok(p3a.mensagens.length === 1 && p3a.avisados.length === muitos.length, "muitos de uma vez = um aviso com a lista");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
