// Regras puras da saída de peça que o próprio sistema lança no estoque do Bling (gestor, 26/12/2026).

import { type RegrasOficina, saiuSemUsar } from "./oficina.ts";

/** O sistema pode lançar o estoque desta OS? Desligado até o gestor liberar; `bling_so_os` prende ao teste. */
export const lancaEstoque = (r: RegrasOficina, n: string): boolean => r.bling_estoque && (!r.bling_so_os.length || r.bling_so_os.includes(n));

/**
 * O Bling mudou a situação e recusou a baixa por falta de permissão do aplicativo. Só neste caso o sistema
 * lança: sem aviso, o próprio Bling baixou; com outro aviso (saldo insuficiente), quem resolve é uma pessoa.
 */
export const baixaRecusada = (alertas: string): boolean => /permiss[aã]o/i.test(alertas);

export type ItemOs = { produto?: { id?: number; codigo?: string; nome?: string } | null; codigo?: string; descricao?: string; quantidade?: number | string };
export type PecaEstoque = { produto: number; codigo: string; nome: string; qtd: number };

/** Junta as linhas repetidas da mesma peça. Linha sem produto cadastrado não tem estoque para baixar. */
export function pecasParaBaixar(itens: ItemOs[]): { pecas: PecaEstoque[]; semCadastro: string[] } {
  const m = new Map<number, PecaEstoque>(), semCadastro: string[] = [];
  for (const i of itens) {
    const id = Number(i.produto?.id ?? 0), qtd = Number(i.quantidade ?? 0);
    const codigo = String(i.produto?.codigo ?? i.codigo ?? "").trim(), nome = String(i.produto?.nome ?? i.descricao ?? "").trim();
    if (!(qtd > 0)) continue;
    if (!id) { semCadastro.push(codigo || nome || "peça sem nome"); continue; }
    const ja = m.get(id);
    if (ja) ja.qtd = Math.round((ja.qtd + qtd) * 1000) / 1000;
    else m.set(id, { produto: id, codigo, nome, qtd });
  }
  return { pecas: [...m.values()], semCadastro };
}

/** Como na tela do Bling, peça sem saldo não baixa. A que já saiu por esta OS não sai de novo. */
export function separarPorSaldo(pecas: PecaEstoque[], saldo: ReadonlyMap<number, number>, jaSaiu: ReadonlySet<number>): { lancar: PecaEstoque[]; semSaldo: PecaEstoque[] } {
  const faltam = pecas.filter((p) => !jaSaiu.has(p.produto));
  return { lancar: faltam.filter((p) => (saldo.get(p.produto) ?? 0) >= p.qtd), semSaldo: faltam.filter((p) => (saldo.get(p.produto) ?? 0) < p.qtd) };
}

/** A peça saiu pelo sistema, mas a OS voltou no Bling para antes do conserto: o estoque e a OS não batem. */
export const naoBate = (situacao: string): boolean => saiuSemUsar(situacao) || /aprovad|em aberto|or[cç]ad|negocia|aguardando (componente|pe[cç]a|aprova|consultor)/i.test(situacao);

export const pecaTexto = (p: { codigo: string; nome: string; qtd: number }): string => `${p.qtd} de ${p.codigo || p.nome || "peça sem nome"}`;
