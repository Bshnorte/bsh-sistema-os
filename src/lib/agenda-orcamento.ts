// Prazo do orçamento pela fila real (conceito BSH Pulse; pedido do gestor em 16/12/2026).
// Fila = OS em "Em aberto" no Bling (cópia os_bling). Capacidade = orçamentos por dia,
// ajustada só pelo gestor (parametros_loja.orcamento_capacidade, valor inicial 9).
// Conta só dias úteis (segunda a sexta, sem feriados de parametros_loja.feriados).
// A OS nova entra no fim da fila; o 1º dia de orçamento é o próximo dia útil depois de hoje.
// Só contas: sem banco e sem tela. Testes: node --experimental-strip-types testes/agenda-orcamento.mts

export const CAPACIDADE_INICIAL = 9;
export const CAPACIDADE_MIN = 1;
export const CAPACIDADE_MAX = 40;

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const paraDia = (aaaammdd: string) => new Date(aaaammdd.slice(0, 10) + "T12:00:00Z");

export function diaUtil(dia: string, feriados: ReadonlySet<string>): boolean {
  const s = paraDia(dia).getUTCDay();
  return s !== 0 && s !== 6 && !feriados.has(dia.slice(0, 10));
}

/** n-ésimo dia útil depois de "hoje" (n >= 1). */
export function diaUtilDepois(hoje: string, n: number, feriados: ReadonlySet<string>): string {
  const d = paraDia(hoje);
  let faltam = Math.max(1, n);
  for (let guarda = 0; guarda < 400; guarda++) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (diaUtil(d.toISOString().slice(0, 10), feriados) && --faltam === 0) break;
  }
  return d.toISOString().slice(0, 10);
}

/** Quantos dias úteis a OS nova espera: a fila mais ela, dividida pela capacidade, para cima. */
export function diasDeFila(fila: number, porDia: number): number {
  const cap = Math.max(CAPACIDADE_MIN, Math.round(porDia) || CAPACIDADE_INICIAL);
  return Math.max(1, Math.ceil((Math.max(0, fila) + 1) / cap));
}

/** Data do orçamento normal (aaaa-mm-dd). */
export function dataDoOrcamento(fila: number, porDia: number, hoje: string, feriados: ReadonlySet<string>): string {
  return diaUtilDepois(hoje, diasDeFila(fila, porDia), feriados);
}

/** "qui 18/12" */
export function diaCurto(aaaammdd: string): string {
  const [, m, d] = aaaammdd.slice(0, 10).split("-");
  return `${SEMANA[paraDia(aaaammdd).getUTCDay()]} ${d}/${m}`;
}

/** Lê a capacidade guardada ({"por_dia": 9}); valor ruim volta ao inicial. */
export function lerCapacidade(valor: unknown): number {
  const n = Number((valor as { por_dia?: unknown } | null)?.por_dia);
  return Number.isInteger(n) && n >= CAPACIDADE_MIN && n <= CAPACIDADE_MAX ? n : CAPACIDADE_INICIAL;
}

export function lerFeriados(valor: unknown): string[] {
  return Array.isArray(valor) ? valor.filter((x): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)) : [];
}
