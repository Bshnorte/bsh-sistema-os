// Dados FICTÍCIOS para o teste de tela da Gerência (nomes e números inventados).
import { desviosDaOs, estacaoDe, ESTACOES, ritmoDaMeta, METAS_INICIAIS, metaFaturamento, type MudancaMapa } from "../../src/lib/gerencia.ts";
import { situacaoDoPainel } from "../../src/lib/painel.ts";

const hoje = "2026-12-17";
const h = (s: string, v: string, origem: MudancaMapa["origem"] = "mudanca"): MudancaMapa => ({ situacao_nome: s, visto_em: `${v}T14:00:00Z`, origem });
type Caso = [numero: string, situacao: string, data: string, valor: number, dias: number, faixa: "ok" | "amarelo" | "vermelho", hist?: MudancaMapa[], prevista?: string, conclusao?: string, obs?: string];
const casos: Caso[] = [
  ["95061", "Em aberto", "2026-12-17", 0, 0, "ok"],
  ["95058", "Em aberto", "2026-12-15", 0, 2, "vermelho"],
  ["95050", "Orçada", "2026-12-15", 410, 1, "vermelho"],
  ["95052", "Aguardando consultor", "2026-12-16", 690, 0, "ok", [h("Orçada", "2026-12-17"), h("Aguardando consultor", "2026-12-17")]],
  ["95049", "Liberado Para Negociação", "2026-12-14", 1240, 1, "ok", [h("Em aberto", "2026-12-14", "nova"), h("Orçada", "2026-12-17"), h("Liberado Para Negociação", "2026-12-17")]],
  ["95044", "Aguardando aprovação", "2026-12-14", 530, 3, "amarelo"],
  ["94980", "Aguardando componentes", "2026-12-14", 880, 3, "ok", [], "2026-12-16"],
  ["94977", "Aguardando componentes", "2026-12-02", 455, 9, "amarelo"],
  ["95031", "Aprovada", "2026-12-15", 320, 1, "ok"],
  ["95038", "Consertar equipamento", "2026-12-14", 760, 2, "ok"],
  ["95020", "serviço concluído", "2026-12-14", 615, 1, "ok", [], undefined, "2026-12-17"],
  ["94951", "serviço concluído", "2026-11-28", 1240, 12, "vermelho", [], undefined, "2026-12-05"],
  ["94930", "serviço concluído", "2026-11-25", 380, 9, "vermelho"],
  ["95010", "Não aprovada", "2026-12-14", 290, 2, "ok"],
  ["94990", "remontado sem conserto", "2026-12-09", 0, 6, "amarelo"],
  ["95060", "DUMMY", "2026-12-16", 0, 1, "ok"],
];
const maquinas = ["MARTELETE GBH 2-24 D 127V", "ESMERILHADEIRA GA7020 220V", "PARAFUSADEIRA DHP490", "SERRA CIRCULAR 5007N 127V", "MARTELETE HR2470 220V"];
const lista = casos.map(([numero, situacao, data, valor, dias, faixa, hist = [], prevista, conclusao, obs], i) => {
  const sit = situacaoDoPainel(situacao);
  return {
    bling_id: 1000 + i, numero, data, cliente_id: null, cliente: `Cliente Exemplo ${i + 1}`, pessoa: "fisica" as const,
    maquina: maquinas[i % maquinas.length], marca: i % 2 ? "Makita" : "Bosch", situacao, chave: sit.chave, grupo: sit.grupo, selo: sit.selo,
    dias, uteis: sit.limite === "conserto", estimado: false, inicioRegistro: null, faixa, valor: valor || null, total: valor, pago: 0,
    falta: valor || null, conferirPagamento: false, grupoPagamento: [], chance: null, vendedor: null, acao: "", docs: { obs: false, tecnico: false, nf: false }, textoBusca: "",
    estacao: estacaoDe(situacao)?.chave ?? null, dataPrevista: prevista ?? null,
    desvios: desviosDaOs({ situacao, data, data_prevista: prevista ?? null, data_conclusao: conclusao ?? null, obs: obs ?? null, dias, faixa }, hist, hoje),
  };
});
const caixas = ESTACOES.filter((e) => e.chave !== "saida").map((e) => {
  const l = lista.filter((o) => o.estacao === e.chave);
  return { chave: e.chave, qtd: l.length * 7 + (e.numero % 3), valor: l.reduce((s, o) => s + (o.valor ?? 0), 0) * 7, atrasadas: l.filter((o) => o.faixa === "vermelho").length, fora: l.filter((o) => o.desvios.length).length };
});
const feriados = new Set(["2026-12-25"]);
export const dadosFalsos = {
  hoje, metas: METAS_INICIAIS, metasNoBanco: false, lista, caixas, saidasMes: 118,
  mes: {
    entrada: ritmoDaMeta(131, 300, hoje, feriados),
    faturamento: ritmoDaMeta(31480, metaFaturamento(METAS_INICIAIS), hoje, feriados),
    aprovacao: 0.84, decididas: 98, ticket: 262, tempoMediano: 6, concluidasMes: 121,
    recusadas: { total: 16, devolvidas: 9, repositorio: 1, naLoja: 6 },
  },
  dinheiro: { prontas: 22180, producao: 18950, negociacao: 28600, potencial: 41130, estadia: 146 },
  semParametros: false,
};
