// Congelar OS no PCP (gestor, 01/01/2027): fora da programação até um dia, ou até alguém descongelar. A situação do
// Bling, a sacola, o que já foi comprado e a data combinada não mudam. Só contas. Teste: npm run teste:congelamento
import { clienteVem, daTempo, dataNaFila, diaDe, diaDoIso, diaIso, encaixa, FOLGA_MIN, hora, INICIO, limite, nomeDia, quando, tempoDe, tipoNaJanela, util, type Entrada, type Estado, type Gelo, type Os, type Tipo } from "./oficina.ts";

export const MOTIVOS_GELO = ["Cliente pediu para esperar", "Aguardando resposta do cliente", "Aguardando pagamento", "Outra OS na frente"] as const;
/** Pronta, impedida ou já congelada não se congela. */
export const podeCongelar = (st: Estado) => st === "orcar" || st === "separar" || st === "oficina" || st === "parada" || st === "remontar";
/** O congelamento vale até a véspera: no dia marcado a OS já volta. */
export const geloVale = (ate: string | null, agora: number): boolean => ate == null || diaDoIso(ate) > diaDe(agora);
export const MAX_DIAS_GELO = 180;
/** Motivo de o pedido não servir. "" = serve. */
export function recusaGelo(ate: string | null, motivo: string, agora: number): string {
  if (motivo.trim().length < 3) return "Escreva o motivo do congelamento.";
  if (ate == null) return "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(ate) ? diaDoIso(ate) : NaN;
  if (Number.isNaN(d) || diaIso(d) !== ate) return "Escolha o dia no calendário.";
  if (d <= diaDe(agora)) return "Escolha um dia depois de hoje. No dia marcado a OS volta para a programação.";
  return d > diaDe(agora) + MAX_DIAS_GELO ? "Data longe demais. Use até liberação manual." : "";
}
export const textoAte = (ate: string | null, agora: number): string => (ate ? `volta ${nomeDia(diaDoIso(ate), diaDe(agora))}` : "até liberação manual");

/** O trabalho que ainda falta, na ordem, pela fase em que ela foi congelada. */
const faltaFazer = (st: Estado, limpa: boolean): Tipo[] => (st === "orcar" ? ["o"] : st === "remontar" ? ["r"] : st === "separar" && !limpa ? ["l", "m"] : ["m"]);
/**
 * Ameaça à data combinada. Conta o mínimo: a OS começa assim que voltar e ninguém está na frente dela. Se nem assim
 * dá tempo, o aviso é certo. Sem dia para voltar, avisa quando faltam 2 dias de trabalho ou menos. "" = sem risco.
 */
export function riscoDoGelo(os: Os, g: Pick<Gelo, "st" | "ate">, x: Pick<Entrada, "equipe" | "cal" | "regras" | "agora">): string {
  // Data ainda sem o OK do gestor sai da fila, mas já foi dita ao cliente: aqui ela conta.
  const o = os.dataFila === null ? { ...os, dataFila: os.saida } : os;
  const lim = limite(o, x.cal), vem = clienteVem(o, diaDe(x.agora));
  if (lim == null || vem == null) return "";
  let t = g.ate ? Math.max(x.agora, diaDoIso(g.ate) * 1440 + INICIO) : x.agora;
  for (const tipo of faltaFazer(g.st, o.limpa)) {
    const p = x.equipe.find((y) => y.papel === (tipo === "l" || tipo === "r" ? "auxiliar" : "tecnico"));
    if (p) t = encaixa(p, t, tempoDe(tipo, o, x.regras), x.cal, tipoNaJanela(p, tipo)).e;
  }
  const d = diaDoIso(dataNaFila(o)!), cliente = `o cliente vem ${nomeDia(d, diaDe(x.agora))}${o.minuto == null ? "" : ` às ${hora(o.minuto)}`}`;
  // No orçamento, a data é a da resposta prometida: o que conta é terminar antes de o cliente vir.
  const perde = g.st === "orcar" ? t > vem - FOLGA_MIN : !daTempo(o, t, x.cal);
  if (perde) return g.ate ? `Mesmo começando assim que voltar, só termina ${quando(t, x.agora)}, e ${cliente}.` : `Não dá mais tempo de cumprir a data: ${cliente}.`;
  if (g.ate) return "";
  let n = 0;
  for (let y = diaDe(x.agora) + 1; y <= diaDe(lim) && n < 3; y++) if (util(y, x.cal)) n++;
  return n <= 2 ? `Sem dia para voltar, e ${cliente}.` : "";
}
