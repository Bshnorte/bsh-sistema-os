// Desconto ou brinde na OS (gestor, 28/12/2026, etapa 4 da Central de Fechamento). Só contas e texto: sem banco e sem tela.
// Nada trava e ninguém pede OK: a tela mostra a cor da margem que sobra. A margem nunca vai no texto do cliente.
// Testes: npm run teste:fechamento
import { HORAS_DO_DESCONTO, QUANDO, reaisDoTexto } from "./pix.ts";

const cent = (v: number) => Math.round(v * 100) / 100;
export type Cor = "azul" | "verde" | "laranja" | "vermelho";
/** Faixas do gestor (28/12): acima de 40 azul, de 40 a 35 verde, de 35 a 30 laranja, abaixo de 30 vermelho. */
export const corDaMargem = (m: number): Cor => (m > 40 ? "azul" : m >= 35 ? "verde" : m >= 30 ? "laranja" : "vermelho");
/** O que o cliente paga menos o custo (peças e brinde), sobre o que ele paga. Uma casa, para a cor combinar com o número na tela. */
export const margemQueSobra = (paga: number, custo: number): number => Math.round(((paga - custo) / paga) * 1000) / 10;

export type Brinde = { id: number; nome: string; custo: number; venda: number };
export type Combinado = { id: number; tipo: "desconto" | "brinde"; cheio: number; desconto: number; brinde: string | null };
export const valorCombinado = (c: Pick<Combinado, "cheio" | "desconto">): number => cent(c.cheio - c.desconto);
/** O orçamento mudou depois do combinado: ele não vale mais e precisa ser refeito. */
export const orcamentoMudou = (c: Pick<Combinado, "cheio">, cheioAgora: number): boolean => Math.abs(c.cheio - cheioAgora) > 0.05;

export function conferirBrinde(b: { nome?: unknown; custo?: unknown; venda?: unknown } | null | undefined): { ok: true; brinde: Omit<Brinde, "id"> } | { ok: false; erro: string } {
  const nome = String(b?.nome ?? "").trim().replace(/\s+/g, " ").slice(0, 80), custo = cent(Number(b?.custo)), venda = cent(Number(b?.venda));
  if (nome.length < 3) return { ok: false, erro: "Escreva o nome do brinde." };
  if (!(custo > 0 && custo < 1e6)) return { ok: false, erro: "Coloque quanto o brinde custa para a loja." };
  if (!(venda > 0 && venda < 1e6)) return { ok: false, erro: "Coloque por quanto o brinde é vendido." };
  return { ok: true, brinde: { nome, custo, venda } };
}
/** "1.234,50", "40" ou "40.5" em reais. null = não é valor. */
export function lerReais(t: string): number | null {
  const s = t.replace(/R\$|\s/g, ""), v = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return s && Number.isFinite(v) && v >= 0 ? cent(v) : null;
}

export type PedidoCombinado = { desconto?: number; brinde?: number; /** O valor cheio que o vendedor viu. */ cheio: number };
/** Desconto OU brinde, nunca os dois. */
export function conferirCombinado(p: PedidoCombinado, cheio: number, brindes: Brinde[]): { ok: true; desconto: number; brinde: Brinde | null } | { ok: false; erro: string } {
  const erro = (t: string) => ({ ok: false as const, erro: t });
  if (!Number.isFinite(p?.cheio) || orcamentoMudou({ cheio: p.cheio }, cheio)) return erro("O orçamento mudou no Bling. Feche e abra de novo.");
  const temDesconto = p.desconto != null, temBrinde = p.brinde != null;
  if (temDesconto === temBrinde) return erro("Escolha um desconto ou um brinde.");
  if (temBrinde) {
    const b = brindes.find((x) => x.id === p.brinde);
    return b ? { ok: true, desconto: 0, brinde: b } : erro("Este brinde saiu da lista. Escolha outro.");
  }
  const d = cent(Number(p.desconto));
  if (!(d > 0)) return erro("Escolha o desconto.");
  return d < cheio ? { ok: true, desconto: d, brinde: null } : erro("O desconto não pode passar do valor da OS.");
}

export const anotacaoDoBrinde = (nome: string): string => `BRINDE COMBINADO: ${nome}`;
/** O que ainda falta pôr no Bling, à mão. Vazio = o Bling já está igual ao combinado. */
export function passosDoCombinado(c: Combinado, total: number, observacoes: string): { passos: string[]; linhas?: string } {
  const valor = valorCombinado(c), passos: string[] = [];
  if (Math.abs(total - valor) > 0.05) passos.push(c.tipo === "desconto" ? `Colocar ${reaisDoTexto(c.desconto)} de desconto na OS. O total fica ${reaisDoTexto(valor)}.` : `Tirar o desconto da OS. O total fica ${reaisDoTexto(valor)}.`);
  const falta = c.brinde != null && !observacoes.includes(anotacaoDoBrinde(c.brinde));
  if (falta) passos.push("Anotar o brinde nas observações internas.");
  return { passos, ...(falta ? { linhas: anotacaoDoBrinde(c.brinde!) } : {}) };
}
export const resumoDoCombinado = (c: Combinado): string => (c.brinde ? `${reaisDoTexto(valorCombinado(c))} com brinde: ${c.brinde}` : `${reaisDoTexto(valorCombinado(c))}, com ${reaisDoTexto(c.desconto)} de desconto`);
export function textoDoCombinado(o: { numero: string; maquina: string; combinado: Combinado; agora: number }): string {
  const c = o.combinado, ate = QUANDO.format(o.agora + HORAS_DO_DESCONTO * 3_600_000).replace(", ", " às "), os = `OS ${o.numero}${o.maquina ? `, ${o.maquina}` : ""}`;
  return c.brinde ? `${os}: o conserto fica em ${reaisDoTexto(c.cheio)}. Fechando até ${ate}, você leva de brinde: *${c.brinde}*.`
    : `${os}: pagando até ${ate}, o conserto sai por *${reaisDoTexto(valorCombinado(c))}*. Você economiza ${reaisDoTexto(c.desconto)}. Pagando na retirada: ${reaisDoTexto(c.cheio)}.`;
}
