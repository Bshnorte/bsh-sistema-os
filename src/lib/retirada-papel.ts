// Papel da retirada na térmica MP-4200 TH, a mesma do picking (especificação v1.0 do gestor, 31/12/2026): um por máquina.
import { COLUNAS, CORTE, FIM, INICIO, linha, RISCO, textoTermica } from "./picking-termica.ts";
import { conhecidoDe, reaisDaRetirada, textoDoSaldo, type LinhaDoValor } from "./retirada.ts";

export type PapelRetirada = { numero: string; maquina: string; cliente: string; saldo: number | null; /** O que forma o saldo. */ linhas?: LinhaDoValor[]; atendente: string; /** Hora do pedido original, também na reimpressão. */ quando: string };
/** "31/12/2026 - 14:30", hora de Manaus. */
export function quandoNoPapel(instante: string): string {
  const d = new Date(instante), z = { timeZone: "America/Manaus" } as const;
  return `${d.toLocaleDateString("pt-BR", { ...z, day: "2-digit", month: "2-digit", year: "numeric" })} - ${d.toLocaleTimeString("pt-BR", { ...z, hour: "2-digit", minute: "2-digit" })}`;
}
/** Rótulo à esquerda e valor à direita, na largura da bobina. */
function doisLados({ rotulo, valor }: LinhaDoValor): string {
  const v = textoTermica(valor == null ? "CONFERIR" : `${valor < 0 ? "- " : ""}${reaisDaRetirada(Math.abs(valor))}`);
  return `${textoTermica(rotulo).padEnd(COLUNAS - v.length)}${v}\n`;
}
/** Um papel curto. Não leva local, lote, código nem assinatura (especificação v1.0). Os valores vão separados, com o total no fim (gestor, 31/12/2026). */
export function comandosRetirada(p: PapelRetirada): string {
  // Só a taxa de armazenagem em dúvida: sai o resto, e o total diz que é sem ela.
  const parcial = p.saldo == null ? conhecidoDe({ valor: null, linhas: p.linhas }) : null;
  return INICIO + "\x1ba\x01" + linha("RETIRADA DE MÁQUINA", 2, true) + RISCO
    + linha(`OS ${p.numero}`, 4, true) + linha(p.maquina, 2, true) + linha(`Cliente: ${p.cliente}`) + RISCO
    + (p.linhas?.length ? p.linhas.map(doisLados).join("") + RISCO : "")
    + (parcial != null ? linha("TOTAL SEM A TAXA DE ARMAZENAGEM", 1, true) + linha(reaisDaRetirada(parcial), 3, true)
      : (p.saldo === 0 ? "" : linha(p.saldo == null ? "VALOR EM ABERTO" : "TOTAL EM ABERTO", 1, true)) + linha(textoDoSaldo(p.saldo), p.saldo ? 3 : 2, true)) + RISCO
    + linha(`Atendente: ${p.atendente}`) + linha(quandoNoPapel(p.quando))
    + "\x1ba\x00" + CORTE + FIM;
}
export const retiradaBase64 = (p: PapelRetirada) => Buffer.from(comandosRetirada(p), "latin1").toString("base64");
