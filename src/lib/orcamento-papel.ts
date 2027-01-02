// Impressão do orçamento técnico, sem valores (gestor, 01/01/2027): térmica de 80 mm ou A4. Imprimir não finaliza nada.
import { CORTE, FIM, INICIO, linha, RISCO } from "./picking-termica.ts";
import { codigoOriginal, pendencias, type ConteudoOrc } from "./orcamento-tecnico.ts";

export type PapelOrc = { n: string; maquina: string; tecnico: string; data: string; local: string; concluido: boolean; pecas: { ref: string; codigo: string; nome: string; qtd: string; original: string; pendente: string }[]; servico: string; pendencias: string[] };
export function montarPapel(a: { n: string; maquina: string; tecnico: string; data: string; concluido: boolean; conteudo: ConteudoOrc; abertas?: string[] }): PapelOrc {
  const c = a.conteudo, pend = pendencias(c).filter((p) => !a.abertas || a.abertas.includes(p.uid));
  return {
    n: a.n, maquina: a.maquina, tecnico: a.tecnico, data: a.data, local: c.local.trim(), concluido: a.concluido, servico: c.servicos[0]?.nome ?? "",
    pecas: c.pecas.map((p) => ({ ref: p.posicao ?? "", codigo: p.codigo, nome: p.nome, qtd: String(p.qtd).replace(".", ","), original: codigoOriginal(p) ? `No lugar de ${codigoOriginal(p)!.codigo}` : "", pendente: { sem_cadastro: "sem cadastro", sem_preco: "sem preço", sem_servico: "", servico_errado: "", retirada: "" }[pend.find((x) => x.uid === p.uid)?.tipo ?? "sem_servico"] })),
    pendencias: pend.map((p) => p.texto),
  };
}
export const TITULO = (p: Pick<PapelOrc, "concluido">) => (p.concluido ? "ORÇAMENTO CONCLUÍDO" : "RASCUNHO, NÃO CONCLUÍDO");
export function comandosDoOrcamento(p: PapelOrc): string {
  return INICIO + linha(TITULO(p), 1, true) + linha(`OS ${p.n}`, 4, true) + linha(p.maquina, 1, true) + linha(`${p.tecnico}, ${p.data}`) + linha(`Local: ${p.local || "não informado"}`, p.local ? 2 : 1, true) + RISCO
    + (p.pecas.length ? p.pecas.map((x) => linha(`${x.qtd}x ${x.ref ? `nº ${x.ref} ` : ""}${x.nome}`, 1, true) + linha([x.codigo || "sem código", x.original, x.pendente].filter(Boolean).join(", "))).join("") : linha("Sem peça, só mão de obra."))
    + (p.pendencias.length ? RISCO + linha("PENDENTE PARA O CONSULTOR", 1, true) + p.pendencias.map((x) => linha(x)).join("") : "") + CORTE + FIM;
}
export const orcamentoBase64 = (p: PapelOrc): string => Buffer.from(comandosDoOrcamento(p), "latin1").toString("base64");
