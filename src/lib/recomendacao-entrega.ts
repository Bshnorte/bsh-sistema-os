// A data que o vendedor propõe ao cliente (gestor, 01/01/2027, itens 2 e 6). As contas vêm prontas do servidor
// (data-entrega.ts); aqui só se escolhe entre elas pela condição do cliente, na hora e sem nova leitura. Quem aceita a
// data é o cliente. Sem valores e sem contas de oficina. Teste: testes/decisao.mts

/** "cabe": fica pronta antes. "aperta": fica, mas `atrasa` clientes passam a esperar, ou esperam mais. "nao": a oficina não consegue. */
export type DiaEntrega = { iso: string; estado: "cabe" | "aperta" | "nao"; atrasa: number };
export type Entrega = {
  dias: DiaEntrega[]; /** A primeira em que fica pronta sem atrasar ninguém. */ primeira: string | null; /** A do prazo da loja. */ sugerida: string | null;
  /** Entre os próximos dias, o de oficina mais vazia. `uso` de 0 a 1. */ folgada: { iso: string; uso: number } | null; /** Dia em que a peça que falta deve chegar. */ chegada: string | null;
};
export type Peca = { nome: string; /** O fornecedor respondeu há pouco; senão é o prazo de costume. */ confirmada: boolean };
/** null em `entrega` = sem a programação. null em `faltam` = não deu para conferir o estoque. */
export type EntregaDaOs = { entrega: Entrega | null; faltam: Peca[] | null; /** O cliente já costuma pagar antes. */ adianta: boolean };
/** Prazo da loja, em dias úteis. */
export const PRAZO_UTEIS = 4;
export type Condicao = "normal" | "pressa" | "adiantado";

export function recomendar(x: EntregaDaOs, c: Condicao, nome: (iso: string) => string): { dia: string | null; porque: string } {
  const e = x.entrega;
  if (!e) return { dia: null, porque: "Sem a programação da oficina agora. Confirme o dia com o PCP." };
  const peca = e.chegada ? ` Conta com a peça chegando ${nome(e.chegada)}${x.faltam?.every((p) => p.confirmada) ? "" : ", prazo de costume do fornecedor, ainda sem confirmação"}.` : "";
  if (!e.sugerida) return { dia: null, porque: `A oficina não tem dia livre nas próximas semanas.${peca} Combine com o PCP antes de prometer.` };
  if (c === "pressa") return { dia: e.primeira, porque: `É o primeiro dia em que fica pronta sem fazer outro cliente esperar.${peca}` };
  if (c === "adiantado" && e.folgada) return { dia: e.folgada.iso, porque: `Pagando adiantado e sem pressa, é o dia de oficina mais livre: ${e.folgada.uso < 0.05 ? "na véspera quase não há serviço marcado" : `${Math.round(e.folgada.uso * 100)}% ocupada na véspera`}.${peca}` };
  const barrou = e.primeira === e.sugerida && e.dias.some((d) => d.iso < e.sugerida!);
  return { dia: e.sugerida, porque: `${barrou ? (e.chegada ? "Antes disso a peça ainda não chegou ou a oficina está cheia" : "Antes disso a oficina está cheia ou outro cliente esperaria") : `É o prazo da loja, de ${PRAZO_UTEIS} dias úteis, com folga na oficina`}.${peca}` };
}
/** A oficina piorou para este dia desde que a pessoa viu? */
const PESO = { cabe: 0, aperta: 1, nao: 2 };
export const piorou = (visto: DiaEntrega["estado"] | null | undefined, agora: DiaEntrega["estado"]): boolean => PESO[agora] > PESO[visto ?? "cabe"];
export const textoDoDia = (d: DiaEntrega): string => d.estado === "nao" ? "a máquina não fica pronta até esse dia" : d.estado === "aperta" ? `${d.atrasa} ${d.atrasa === 1 ? "outro cliente espera" : "outros clientes esperam"} mais` : "";
