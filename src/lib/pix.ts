// Pix copia e cola da OS (gestor, 27/12/2026, etapa 4 da Central de Fechamento). Só contas e texto: sem banco e sem tela.
// É o Pix ESTÁTICO do Banco Central (Manual de Padrões para Iniciação do Pix, 2.6): vale com qualquer banco, não vence
// sozinho e não avisa quando cai. O vendedor confere no banco. Testes: npm run teste:fechamento
export type ChavePix = { chave: string; nome: string; cidade: string };

const simples = (t: string, max: number) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 .&-]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
const digito = (n: string, pesos: number[]) => { const r = pesos.reduce((s, p, i) => s + p * Number(n[i]), 0) % 11; return r < 2 ? 0 : 11 - r; };
function cpfValido(n: string): boolean {
  if (!/^\d{11}$/.test(n) || /^(\d)\1+$/.test(n)) return false;
  return digito(n, [10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(n[9]) && digito(n, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(n[10]);
}
function cnpjValido(n: string): boolean {
  if (!/^\d{14}$/.test(n) || /^(\d)\1+$/.test(n)) return false;
  return digito(n, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(n[12]) && digito(n, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(n[13]);
}

/** A chave do jeito que vai no código, ou null. Celular só com +55, para não confundir com CPF. */
export function lerChavePix(digitada: string): string | null {
  const t = digitada.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return t.length <= 77 ? t.toLowerCase() : null;
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(t)) return t.toLowerCase();
  if (!/^[+\d\s().\/-]+$/.test(t)) return null;
  const n = t.replace(/\D/g, "");
  if (t.startsWith("+")) return /^55\d{2}9\d{8}$/.test(n) ? `+${n}` : null;
  return cnpjValido(n) || cpfValido(n) ? n : null;
}
export function conferirChavePix(p: { chave?: unknown; nome?: unknown; cidade?: unknown } | null | undefined): { ok: true; pix: ChavePix } | { ok: false; erro: string } {
  const chave = lerChavePix(String(p?.chave ?? "")), nome = simples(String(p?.nome ?? ""), 25), cidade = simples(String(p?.cidade ?? ""), 15);
  if (!chave) return { ok: false, erro: "Chave inválida. Use CNPJ, CPF, e-mail, chave aleatória ou celular começando com +55." };
  if (nome.length < 3) return { ok: false, erro: "Escreva o nome de quem recebe, como aparece no banco." };
  if (cidade.length < 3) return { ok: false, erro: "Escreva a cidade." };
  return { ok: true, pix: { chave, nome, cidade } };
}

/** CRC16 do padrão EMV: polinômio 0x1021, começando em 0xFFFF. */
function crc16(t: string): string {
  let c = 0xffff;
  for (const b of new TextEncoder().encode(t)) { c ^= b << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; }
  return c.toString(16).toUpperCase().padStart(4, "0");
}
const campo = (id: string, v: string) => `${id}${String(v.length).padStart(2, "0")}${v}`;
/** Sem valor, quem paga digita. O identificador aparece no extrato de alguns bancos: só letras e números. */
export function codigoPix(p: ChavePix, valor: number | null, identificador: string): string {
  if (valor != null && !(valor > 0 && valor < 1e7)) throw new Error("valor do Pix inválido");
  const sem = campo("00", "01") + campo("26", campo("00", "br.gov.bcb.pix") + campo("01", p.chave)) + campo("52", "0000") + campo("53", "986")
    + (valor == null ? "" : campo("54", valor.toFixed(2))) + campo("58", "BR") + campo("59", p.nome) + campo("60", p.cidade)
    + campo("62", campo("05", identificador.replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***")) + "6304";
  return sem + crc16(sem);
}

// ───────────────────────── Quanto cobrar ─────────────────────────
const cent = (v: number) => Math.round(v * 100) / 100;
export const PIX_SEM_DESCONTO = 5, HORAS_DO_DESCONTO = 24;
/** No Pix vale o desconto que já está na OS; sem desconto nela, 5%. Na retirada, valor cheio (gestor, 11 e 17/12/2026). */
export function valoresDaOs(total: number, desconto: number): { pix: number; cheio: number } {
  return desconto > 0.009 ? { pix: cent(total), cheio: cent(total + desconto) } : { pix: cent(total * (1 - PIX_SEM_DESCONTO / 100)), cheio: cent(total) };
}
/** Já pagou uma parte: cobra o que falta, sem prometer desconto de novo. */
export function cobranca(o: { total: number; desconto: number; pago: number; /** Com desconto ou brinde combinado, vale ele, sem mais 5%. */ combinado?: number | null }): { valor: number; cheio: number | null } | null {
  if (!(o.total > 0)) return null;
  if (o.combinado != null && !(o.pago > 0)) return { valor: o.combinado, cheio: cent(o.total + o.desconto) };
  if (o.pago > 0) { const falta = cent((o.combinado ?? o.total) - o.pago); return falta > 0 ? { valor: falta, cheio: null } : null; }
  const v = valoresDaOs(o.total, o.desconto);
  return { valor: v.pix, cheio: v.cheio };
}
export const reaisDoTexto = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
export const QUANDO = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export function textoDoPix(o: { numero: string; maquina: string; valor: number; cheio: number | null; nome: string; agora: number; brinde?: string | null }): string {
  const linhas = [`Pix da OS ${o.numero}${o.maquina ? `, ${o.maquina}` : ""}.`, ""];
  if (o.cheio != null && o.cheio > o.valor) linhas.push(
    `*No Pix: ${reaisDoTexto(o.valor)}*, válido até ${QUANDO.format(o.agora + HORAS_DO_DESCONTO * 3_600_000).replace(", ", " às ")}. Você economiza ${reaisDoTexto(cent(o.cheio - o.valor))}.`,
    `Pagando na retirada: ${reaisDoTexto(o.cheio)}.`);
  else linhas.push(`*Valor: ${reaisDoTexto(o.valor)}*.`);
  if (o.brinde) linhas.push(`Brinde combinado: ${o.brinde}.`);
  linhas.push("", `Na próxima mensagem vai o código. É só copiar e colar no Pix do seu banco. Confira se aparece o nome ${o.nome}.`);
  return linhas.join("\n");
}
