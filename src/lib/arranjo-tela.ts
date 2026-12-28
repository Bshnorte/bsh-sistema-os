// Arranjo da Central de Fechamento: largura das colunas e qual parte fica grande. Cada pessoa guarda o seu no navegador.
// Só contas. Teste: npm run teste:fechamento
/** igual = como a pessoa arrastou; negociacao e conversa = essa parte grande. */
export type Modo = "igual" | "negociacao" | "conversa";
export type Arranjo = { fila: number; conversa: number; fechada: boolean; modo: Modo };
export const PADRAO: Arranjo = { fila: 270, conversa: 380, fechada: false, modo: "igual" };
const MIN = { fila: 200, conversa: 280 }, MEIO = 340, DIVISORIAS = 20, FECHADA = 44;
export type Lado = keyof typeof MIN;

/** O que está guardado pode ser velho ou estragado: o que não serve vira o padrão. */
export function lerArranjo(texto: string | null): Arranjo {
  let g: Partial<Arranjo> | null = null;
  try { g = JSON.parse(texto || "null"); } catch { /* estragado */ }
  const largura = (l: Lado) => (Number.isFinite(g?.[l]) ? Math.round(Math.min(Math.max(g![l]!, MIN[l]), 1600)) : PADRAO[l]);
  return { fila: largura("fila"), conversa: largura("conversa"), fechada: g?.fechada === true, modo: g?.modo === "negociacao" || g?.modo === "conversa" ? g.modo : "igual" };
}
export const filaFechada = (a: Arranjo): boolean => a.fechada || a.modo === "conversa";
/** Arrastar vale para a tela de agora: a negociação nunca fica com menos de 340. */
export function arrastar(a: Arranjo, lado: Lado, para: number, tela: number): Arranjo {
  const fechada = lado === "fila" ? false : filaFechada(a), outra = lado === "fila" ? a.conversa : fechada ? FECHADA : a.fila;
  return { ...a, modo: "igual", fechada, [lado]: Math.round(Math.max(MIN[lado], Math.min(para, tela - outra - DIVISORIAS - MEIO))) };
}
/** Colunas para o CSS. A tela pode ser menor do que a do dia em que a pessoa arrastou. */
export function colunas(a: Arranjo): string {
  const fila = filaFechada(a) ? FECHADA : a.fila, conversa = a.modo === "conversa" ? "62%" : a.modo === "negociacao" ? "300px" : `${a.conversa}px`;
  return `${fila}px 10px minmax(0, 1fr) 10px min(${conversa}, 100% - ${fila + DIVISORIAS + MEIO}px)`;
}
