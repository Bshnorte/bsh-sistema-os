// Horário comercial da loja (gestor, 26/12/2026): segunda a sexta das 8h às 17h, sábado das 8h às 12h,
// fora feriado, hora de Manaus (UTC-4, sem horário de verão). O mesmo horário está no banco, na função
// loja_expediente (migração 20261226040000): mudar nos dois.
const MIN = 60_000, HORA = 60 * MIN, DIA = 24 * HORA, FUSO = -4 * HORA;

/** Minutos de loja aberta entre dois momentos (ms). */
export function minutosComerciais(de: number, ate: number, feriados: ReadonlySet<string>): number {
  const a = de + FUSO, b = ate + FUSO;
  let total = 0;
  for (let d = Math.floor(a / DIA) * DIA; d < b; d += DIA) {
    const dia = new Date(d), semana = dia.getUTCDay();
    if (semana === 0 || feriados.has(dia.toISOString().slice(0, 10))) continue;
    total += Math.max(0, Math.min(b, d + (semana === 6 ? 12 : 17) * HORA) - Math.max(a, d + 8 * HORA));
  }
  return total / MIN;
}

const FIXOS: Record<string, string> = {
  "01-01": "Ano Novo", "04-21": "Tiradentes", "05-01": "Dia do Trabalho", "09-05": "Elevação do Amazonas", "09-07": "Independência",
  "10-12": "Nossa Senhora Aparecida", "10-24": "Aniversário de Manaus", "11-02": "Finados", "11-15": "Proclamação da República",
  "11-20": "Consciência Negra", "12-08": "Nossa Senhora da Conceição", "12-25": "Natal",
};
/** Nome do feriado de data fixa; os outros (Sexta-feira Santa, dia que o gestor pôs) ficam só com a data. */
export const nomeDoFeriado = (dia: string): string => FIXOS[dia.slice(5)] ?? "";
