// Dados FICTÍCIOS para o teste de tela do Mapa vivo (números inventados, só para ver a tela).
import { LINHAS, capacidadeNoPrazo, diasParaEsvaziar, estimarFila, situacaoDaFila, type PontoFila } from "../../src/lib/bi/horizonte.ts";
import { detectar } from "../../src/lib/bi/acontecimentos.ts";
import type { ChaveEstacao } from "../../src/lib/gerencia.ts";

const agora = "2026-12-18T02:00:00Z";
const FILA: Record<string, [number, number, number, number]> = { // agora, R$, entra/dia, sai/dia
  entrada: [12, 0, 9, 9], orcamento: [7, 2900, 9, 8.6], consultor: [18, 8200, 8.6, 6.9], negociacao: [58, 26500, 6.9, 3.4],
  pecas: [26, 11800, 5.1, 4.9], oficina: [9, 4100, 4.9, 5.6], pronta: [49, 21000, 5.6, 3.9], sem_conserto: [11, 0, 1, 0.9],
};
const passado: PontoFila[] = [];
const t0 = Date.parse("2026-12-11T15:00:00Z");
for (let t = t0; t < Date.parse(agora); t += 3 * 3600000) {
  const k = (t - t0) / (Date.parse(agora) - t0);
  const filas = Object.fromEntries(Object.entries(FILA).map(([c, [q, v]], i) => {
    const base = q * (0.75 + 0.25 * k) + Math.sin(t / 3600000 / 7 + i) * q * 0.06;
    return [c, { qtd: Math.max(0, Math.round(base)), valor: v * (0.75 + 0.25 * k) }];
  }));
  passado.push({ em: new Date(t).toISOString(), filas: { ...filas, saida: { qtd: 0, valor: 0 } } as PontoFila["filas"] });
}
const filasAgora = { ...Object.fromEntries(Object.entries(FILA).map(([c, [q, v]]) => [c, { qtd: q, valor: v }])), saida: { qtd: 0, valor: 0 } } as PontoFila["filas"];
passado.push({ em: agora, filas: filasAgora });
const capacidade = {} as Record<ChaveEstacao, number | null>;
const situacaoFila = {} as Record<ChaveEstacao, ReturnType<typeof situacaoDaFila>>;
const linhas = LINHAS.map((c) => {
  const [q, v, e, s] = FILA[c];
  const vel = { entra: e, sai: s };
  const cap = capacidadeNoPrazo(c, vel);
  capacidade[c] = cap; situacaoFila[c] = situacaoDaFila(q, cap);
  return { chave: c, agora: { qtd: q, valor: v }, velocidade: vel, capacidade: cap, situacao: situacaoFila[c], estimativa: estimarFila(q, vel), esvazia: diasParaEsvaziar(q, vel) };
});
const abertas = [
  { bling_id: 1, numero: "95070", cliente: "Cliente Exemplo 1", cliente_id: "a", situacao: "serviço concluído", estacao: "pronta" as const, valor: 420, dias: 0 },
  { bling_id: 2, numero: "95041", cliente: "Cliente Exemplo 1", cliente_id: "a", situacao: "serviço concluído", estacao: "pronta" as const, valor: 380, dias: 7 },
  { bling_id: 3, numero: "95066", cliente: "Cliente Exemplo 2", cliente_id: "b", situacao: "Aprovada", estacao: "pecas" as const, valor: 690, dias: 1 },
  { bling_id: 4, numero: "95002", cliente: "Cliente Exemplo 3", cliente_id: "c", situacao: "Aguardando componentes", estacao: "pecas" as const, valor: 510, dias: 7 },
];
const acontecimentos = detectar({
  agora, desde: "2026-12-17T02:00:00Z", diasJanela: 1, abertas, filas: filasAgora, capacidade, situacaoFila,
  valores: new Map(abertas.map((o) => [o.bling_id, { numero: o.numero, cliente: o.cliente, valor: o.valor }])),
  registros: [
    { bling_id: 3, situacao_nome: "Aprovada", situacao_anterior_nome: "Aguardando aprovação", visto_em: "2026-12-17T18:10:00Z", origem: "mudanca" },
    { bling_id: 1, situacao_nome: "serviço concluído", situacao_anterior_nome: "Consertar equipamento", visto_em: "2026-12-17T20:40:00Z", origem: "mudanca" },
  ],
  mudancas: [
    { bling_id: 2, campo: "total", antes: "430.00", depois: "380.00", visto_em: "2026-12-17T15:20:00Z" },
    { bling_id: 3, campo: "data_prevista", antes: "2026-12-19", depois: "2026-12-20", visto_em: "2026-12-17T10:00:00Z" },
    { bling_id: 3, campo: "data_prevista", antes: "2026-12-20", depois: "2026-12-23", visto_em: "2026-12-17T21:00:00Z" },
  ],
  entradasPorDia: [{ dia: "2026-12-10", qtd: 10 }, { dia: "2026-12-11", qtd: 11 }, { dia: "2026-12-12", qtd: 9 }, { dia: "2026-12-15", qtd: 10 }, { dia: "2026-12-16", qtd: 12 }, { dia: "2026-12-17", qtd: 15 }],
});
export const dadosFalsos = {
  agora, lidoEm: "2026-12-18T01:57:00Z", inicioRegistro: "2026-12-11T15:00:00Z", passado, linhas, acontecimentos,
  janela: { desde: "2026-12-17T02:00:00Z", dias: 1, rotulo: "últimas 24 horas" },
  situacoesPorEstacao: { entrada: ["Em aberto"], pecas: ["Aprovada", "Aguardando componentes"], pronta: ["serviço concluído"] },
};
