// A ordem dos orçamentos (gestor, 01/01/2027, "Evolução do PCP", item 5). Regra fixa, com o motivo de cada uma à vista;
// a IA só explica. Nunca mostra valores: o PCP é operacional. Teste: npm run teste:programacao
import { dataNaFila, diaDe, diaDoIso, minutoManaus, util, type Calendario, type Os, type PrioridadeOrc } from "./oficina.ts";

/** O que já aconteceu com o cliente, das OS dele no Bling. */
export type HistoricoOrc = { aprovadas: number; recusadas: number; /** Aprovadas com pagamento antes da retirada. */ antecipadas: number };
/** A partir daqui o orçamento não pode mais esperar: passa na frente dos pontos. É a mesma medida de crítico da Oficina. */
export const DIAS_PARADA = 2;
export const PONTOS = { recorrente: 15, aprova: 20, antecipado: 15, dia: 10, rapido: 5, recusa: -10 } as const;

const diasUteis = (de: number, ate: number, cal: Calendario) => { let n = 0; for (let d = de + 1; d <= ate && n < 30; d++) if (util(d, cal)) n++; return n; };
/** Marcado hoje, no relógio de Manaus. */
export const naLojaHoje = (em: string | null | undefined, agora: number): boolean => Boolean(em) && diaDe(minutoManaus(em!)) === diaDe(agora);

/** nivel: 0 cliente na loja, 2 prazo de hoje, vencido ou parada há 2 dias úteis, 3 as outras, pelos pontos. O 1 é o "passar na frente" do PCP. */
export function prioridadeDoOrcamento(o: Pick<Os, "entrada" | "saida" | "dataFila" | "porte" | "demolidor" | "minuto">, h: HistoricoOrc, naLoja: boolean, agora: number, cal: Calendario): PrioridadeOrc {
  const hoje = diaDe(agora), data = dataNaFila(o), espera = o.entrada ? diasUteis(diaDoIso(o.entrada), hoje, cal) : 0, decididas = h.aprovadas + h.recusadas, porque: string[] = [];
  let pontos = espera * PONTOS.dia, nivel: PrioridadeOrc["nivel"] = 3;
  let amanha = hoje + 1;
  while (!util(amanha, cal) && amanha < hoje + 15) amanha++;
  if (data && diaDoIso(data) <= amanha) { nivel = 2; porque.push(diaDoIso(data) < hoje ? "resposta prometida já venceu" : diaDoIso(data) === hoje ? "resposta prometida para hoje" : "resposta prometida para o próximo dia"); }
  if (espera >= DIAS_PARADA) { nivel = 2; porque.push(`há ${espera} dias úteis na loja`); } else if (espera === 1) porque.push("há 1 dia útil na loja");
  if (naLoja) { nivel = 0; porque.unshift("cliente esperando na loja"); }
  if (h.aprovadas >= 2) { pontos += PONTOS.recorrente; porque.push("cliente recorrente"); }
  if (decididas >= 2 && h.aprovadas / decididas >= 0.7) { pontos += PONTOS.aprova; porque.push("costuma aprovar"); }
  if (decididas >= 2 && h.aprovadas / decididas < 0.4) { pontos += PONTOS.recusa; porque.push("costuma recusar"); }
  if (h.antecipadas) { pontos += PONTOS.antecipado; porque.push("já pagou antes de retirar"); }
  if (o.porte === "pequena" && !o.demolidor) { pontos += PONTOS.rapido; porque.push("orçamento rápido"); }
  return { nivel, pontos, porque };
}
