// Comparação de cenários do relatório (BSH Flow v1.0, seção 4; gestor 20/12/2026).
// "Atual" é a OS como está no Bling. As alternativas são SÓ simulação, condicionadas:
// nada aqui altera o orçamento original. Contas determinísticas a partir do cálculo fixo.

import { chaveDePara } from "./de-para.ts";
import { faixaDaOs, ondeComprar, precoCerto, type AlternativaIA, type Calculo, type PecaCalc } from "./revisao-ia.ts";

export type Cenario = {
  id: "atual" | "preco_certo" | "alternativa";
  titulo: string;
  /** Texto do que muda e do que precisa ser confirmado (vazio no atual). */
  descricao: string;
  condicao: string;
  receita: number;
  custoPecas: number;
  /** Receita menos custo das peças (antes de impostos, comissão e demais custos). */
  saldo: number;
  margemPecas: number | null;
  /** Aprovação histórica da faixa do valor deste cenário ("indisponível" sem dado). */
  aprovacao: string;
  pecasFora: number;
  pecas: { codigo: string; nome: string; valor: number }[];
  /** Códigos que a IA mandou remover e que não existem na OS (não entram na conta). */
  naoAchados: string[];
};

const r2 = (v: number) => Math.round(v * 100) / 100;
const pct = (lucro: number, base: number) => (base > 0 ? Math.round((lucro / base) * 1000) / 10 : null);

type Entrada = Pick<Calculo, "os" | "pecas" | "servicos" | "totais"> & Partial<Pick<Calculo, "historico">>;

function montar(k: Entrada, id: Cenario["id"], titulo: string, pecas: { p: PecaCalc; valor: number }[], servico: number, extra: { descricao?: string; condicao?: string; naoAchados?: string[]; receita?: number }): Cenario {
  const valorPecas = r2(pecas.reduce((s, x) => s + x.valor, 0));
  const receita = extra.receita ?? r2(valorPecas + servico);
  const comCusto = pecas.filter((x) => x.p.custo != null);
  const custoPecas = r2(comCusto.reduce((s, x) => s + (x.p.custo ?? 0), 0));
  const valorComCusto = comCusto.reduce((s, x) => s + x.valor, 0);
  const semCusto = pecas.length - comCusto.length;
  const faixa = k.historico ? faixaDaOs(receita, k.historico.faixas) : null;
  return {
    id, titulo, descricao: extra.descricao ?? "", condicao: extra.condicao ?? "",
    receita, custoPecas, saldo: r2(receita - custoPecas - pecas.filter((x) => x.p.custo == null).reduce((s, x) => s + x.valor, 0)),
    margemPecas: semCusto === pecas.length && pecas.length ? null : pct(valorComCusto - custoPecas, valorComCusto),
    aprovacao: faixa ? `${faixa.aprovacao}% (${faixa.n} OS, ${faixa.rotulo})` : "indisponível",
    pecasFora: pecas.filter((x) => ondeComprar(x.p).fonte !== "loja").length,
    pecas: pecas.map((x) => ({ codigo: x.p.codigo, nome: x.p.nome, valor: x.valor })),
    naoAchados: extra.naoAchados ?? [],
  };
}

/** Atual, com preço certo (quando muda) e a alternativa da IA (quando ela sugeriu e os códigos batem). */
export function cenariosDaOs(k: Entrada, alternativa: AlternativaIA | null | undefined): Cenario[] {
  if (k.os.garantia) return [];
  const servicos = r2(k.servicos.reduce((s, x) => s + x.valor, 0));
  const lista: Cenario[] = [];
  // Atual: receita = total da OS (já com desconto), como está no Bling.
  lista.push(montar(k, "atual", "Atual (no Bling)", k.pecas.map((p) => ({ p, valor: p.cobrado })), servicos, { receita: k.totais.total }));

  const comPreco = k.pecas.map((p) => { const pc = precoCerto(p); return { p, valor: pc != null ? r2(pc * p.quantidade) : p.cobrado }; });
  if (comPreco.some((x, i) => Math.abs(x.valor - k.pecas[i].cobrado) >= 0.01)) {
    lista.push(montar(k, "preco_certo", "Com o preço certo", comPreco, servicos, {
      descricao: "Mesmas peças, cada uma pelo preço sugerido (planilha Makita ou cadastro do Bling).",
      condicao: "Simulação: o orçamento no Bling não muda.",
    }));
  }

  if (alternativa) {
    const tirar = new Set(alternativa.remover.map(chaveDePara).filter(Boolean));
    const naOs = new Set(k.pecas.flatMap((p) => [chaveDePara(p.codigo), chaveDePara(p.codigoAtual ?? "")]).filter(Boolean));
    const naoAchados = alternativa.remover.filter((c) => !naOs.has(chaveDePara(c)));
    const fica = k.pecas.filter((p) => !tirar.has(chaveDePara(p.codigo)) && !(p.codigoAtual && tirar.has(chaveDePara(p.codigoAtual))));
    const mudou = fica.length < k.pecas.length || (alternativa.servico != null && Math.abs(alternativa.servico - servicos) >= 0.01);
    if (mudou) {
      lista.push(montar(k, "alternativa", "Alternativa condicionada", fica.map((p) => ({ p, valor: p.cobrado })), alternativa.servico ?? servicos, {
        descricao: alternativa.descricao,
        condicao: alternativa.condicao ? `Condicionada: ${alternativa.condicao}` : "Condicionada à confirmação do técnico.",
        naoAchados,
      }));
    }
  }
  return lista;
}
