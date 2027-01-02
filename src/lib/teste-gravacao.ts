// Teste 1 de gravação no Bling (gestor, 01/01/2027: "autorizo fazer o teste 1 ja de imediato").
// Parte pura: o que cada passo manda e a comparação com a OS relida. Só vale para a OS do teste.

export type Peca = { id: number; codigo: string; nome: string; qtd: number; preco: number; desc?: number; lista?: number };
export type Servico = { id: number; horas: number; preco: number };
export type Estado = { pecas: Peca[]; servicos: Servico[]; desconto: { valor: number; unidade: "REAL" | "PERCENTUAL" }; laudo: string };

export const CONTATO_TESTE = 18597773706; // "TESTE BSH"
export const MARCA = "TESTE GRAVACAO 1 - 01/01/2027";

const A = { id: 16066144678, codigo: "60002RSF", nome: "ROLAMENTO 6000 2RS (210059-1*)", preco: 22 };
const B = { id: 14309856762, codigo: "60012RSF", nome: "ROLAMENTO 6001 2RSF (210107-6/211131-2*/1619P03727/F000615175)", preco: 25 };
const C = { id: 16066144682, codigo: "6082RSF", nome: "ROLAMENTO 608 2RS (2609110153/1600905011/1619P13103)", preco: 20 };
const D = { id: 16129846725, codigo: "62012RSF", nome: "ROLAMENTO 6201 2RS (211345-3*/211129-9*/1619PA3442/1619P07440)", preco: 25 };
export const PRODUTOS = [A, B, C, D];
const S1: Servico = { id: 14191029560, horas: 1, preco: 100 };
const S2: Servico = { id: 14191029762, horas: 1, preco: 40 };

export function laudoLongo(tamanho = 4000): string {
  const linha = "Peça nº 10: rolamento com folga e ruído; induzido em ordem, coletor limpo. Não há trinca na carcaça (conferido à mão).\n";
  return ("TESTE DE LAUDO LONGO\n" + linha.repeat(Math.ceil(tamanho / linha.length))).slice(0, tamanho - 4).trimEnd() + " FIM";
}

const zero = { valor: 0, unidade: "REAL" as const };
const inicial: Estado = { pecas: [], servicos: [S1], desconto: zero, laudo: "" };
const p = (x: typeof A, qtd = 1, preco = x.preco, desc = 0): Peca => ({ ...x, qtd, preco, desc });
export const INICIAL = inicial;
/** Cada passo é o estado COMPLETO esperado: a OS recebe sempre a lista inteira. */
export const PASSOS: { nome: string; estado: Estado }[] = [
  { nome: "Incluir 3 peças", estado: { ...inicial, pecas: [p(A), p(B), p(C)] } },
  { nome: "Trocar uma peça por outra", estado: { ...inicial, pecas: [p(A), p(D), p(C)] } },
  { nome: "Retirar uma peça", estado: { ...inicial, pecas: [p(A), p(D)] } },
  { nome: "Mudar quantidade e preço", estado: { ...inicial, pecas: [p(A, 2), p(D, 1, 27.9)] } },
  { nome: "Incluir serviço e mudar o valor do outro", estado: { ...inicial, pecas: [p(A, 2), p(D, 1, 27.9)], servicos: [{ ...S1, preco: 120 }, S2] } },
  { nome: "Dar desconto de R$ 10 na OS", estado: { ...inicial, pecas: [p(A, 2), p(D, 1, 27.9)], servicos: [{ ...S1, preco: 120 }, S2], desconto: { valor: 10, unidade: "REAL" } } },
  { nome: "Dar 10% de desconto em uma peça", estado: { ...inicial, pecas: [p(A, 2, 22, 10), p(D, 1, 27.9)], servicos: [{ ...S1, preco: 120 }, S2], desconto: { valor: 10, unidade: "REAL" } } },
  { nome: "Escrever o laudo longo", estado: { ...inicial, pecas: [p(A, 2, 22, 10), p(D, 1, 27.9)], servicos: [{ ...S1, preco: 120 }, S2], desconto: { valor: 10, unidade: "REAL" }, laudo: laudoLongo() } },
];

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
export function totais(e: Estado) {
  const totalPecas = r2(e.pecas.reduce((s, x) => s + r2(x.qtd * x.preco * (1 - (x.desc ?? 0) / 100)), 0));
  const totalServicos = r2(e.servicos.reduce((s, x) => s + r2(x.horas * x.preco), 0));
  const bruto = totalPecas + totalServicos;
  const d = e.desconto.unidade === "PERCENTUAL" ? bruto * e.desconto.valor / 100 : e.desconto.valor;
  return { totalPecas, totalServicos, total: r2(bruto - d) };
}

export function campos(e: Estado): Record<string, unknown> {
  return {
    pecas: e.pecas.map((x) => ({ produto: { id: x.id, codigo: x.codigo, nome: x.nome }, quantidade: x.qtd, precoLista: x.lista ?? x.preco, valorUnitario: x.preco, desconto: x.desc ?? 0 })),
    servicos: e.servicos.map((x) => ({ produto: { id: x.id }, horas: x.horas, precoLista: x.preco, valorUnitario: x.preco, valorTotal: r2(x.horas * x.preco) })),
    desconto: e.desconto, observacoesServico: e.laudo, ...totais(e),
  };
}

export type Lida = Record<string, unknown> & {
  numero?: string; total?: number; totalPecas?: number; totalServicos?: number; observacoesServico?: string; observacoesInternas?: string;
  equipamento?: string; descricaoProblema?: string; contato?: { id?: number }; situacao?: { id?: number; nome?: string }; desconto?: { valor?: number; unidade?: string };
  pecas?: { produto?: { id?: number }; quantidade?: number; valorUnitario?: number; desconto?: number }[];
  servicos?: { produto?: { id?: number }; horas?: number; valorUnitario?: number }[];
};
export type Dif = { campo: string; enviado: string; noBling: string };

export function comparar(e: Estado, antes: Lida | null, l: Lida): Dif[] {
  const d: Dif[] = [];
  const ig = (campo: string, a: unknown, b: unknown) => { if (String(a) !== String(b)) d.push({ campo, enviado: String(a).slice(0, 200), noBling: String(b).slice(0, 200) }); };
  const n = (v: unknown) => r2(Number(v ?? 0));
  const t = totais(e);
  ig("linhas de peça", e.pecas.length, (l.pecas ?? []).length);
  e.pecas.forEach((x, i) => {
    const b = (l.pecas ?? []).find((y) => Number(y.produto?.id) === x.id), nome = `peça ${i + 1} (${x.codigo})`;
    if (!b) { ig(nome, "na lista", "não está"); return; }
    ig(`${nome} quantidade`, x.qtd, Number(b.quantidade)); ig(`${nome} preço`, n(x.preco), n(b.valorUnitario)); ig(`${nome} desconto`, n(x.desc), n(b.desconto));
  });
  ig("linhas de serviço", e.servicos.length, (l.servicos ?? []).length);
  e.servicos.forEach((x, i) => {
    const b = (l.servicos ?? []).find((y) => Number(y.produto?.id) === x.id), nome = `serviço ${i + 1}`;
    if (!b) { ig(nome, "na lista", "não está"); return; }
    ig(`${nome} horas`, x.horas, Number(b.horas)); ig(`${nome} valor`, n(x.preco), n(b.valorUnitario));
  });
  ig("desconto da OS", n(e.desconto.valor), n(l.desconto?.valor));
  if (e.desconto.valor) ig("tipo do desconto", e.desconto.unidade, l.desconto?.unidade);
  if (l.totalPecas !== undefined) ig("total das peças", t.totalPecas, n(l.totalPecas));
  if (l.totalServicos !== undefined) ig("total dos serviços", t.totalServicos, n(l.totalServicos));
  ig("total da OS", t.total, n(l.total));
  const laudo = String(l.observacoesServico ?? "").replace(/\r\n/g, "\n").trim();
  if (laudo !== e.laudo.trim()) ig("laudo", `${e.laudo.length} letras, fim "${e.laudo.slice(-20)}"`, `${laudo.length} letras, fim "${laudo.slice(-20)}"`);
  if (antes) {
    ig("número", antes.numero, l.numero); ig("cliente", antes.contato?.id, l.contato?.id); ig("situação", antes.situacao?.id, l.situacao?.id);
    ig("equipamento", antes.equipamento, l.equipamento); ig("problema", antes.descricaoProblema, l.descricaoProblema); ig("observações internas", antes.observacoesInternas, l.observacoesInternas);
  }
  return d;
}

export type Transicao = { ativo?: boolean; acoes?: number[]; situacaoOrigem: { id: number }; situacaoDestino: { id: number } };
/** Caminho mais curto entre situações, só por transições sem ação (estoque/contas) e só pelos meios permitidos. */
export function caminho(ts: Transicao[], de: number, para: number, meios: number[]): number[] | null {
  const fila: number[][] = [[de]], vistos = new Set([de]);
  while (fila.length) {
    const c = fila.shift()!, fim = c[c.length - 1];
    if (fim === para) return c.slice(1);
    for (const t of ts) {
      const x = Number(t.situacaoDestino.id);
      if (t.ativo === false || t.acoes?.length || Number(t.situacaoOrigem.id) !== fim || vistos.has(x) || (x !== para && !meios.includes(x))) continue;
      vistos.add(x); fila.push([...c, x]);
    }
  }
  return null;
}

// ───────────── teste 2 (gestor, 01/01/2027: "liberado para o este dois") ─────────────
export const MARCA2 = "TESTE GRAVACAO 2 - 01/01/2027";
/** Desconto de 10% já dentro do preço (22,00 vira 19,80), nunca no campo de desconto da peça. Um serviço só. */
const base2 = (qtd: number): Estado => ({
  pecas: [{ ...A, qtd, preco: 19.8, lista: 22 }, p(D), p(B)], servicos: [S1], desconto: { valor: 10, unidade: "REAL" },
  laudo: `[LAUDO BSH FLOW]\nRolamento 6000 com folga. Trocar ${qtd}.\n[FIM DO LAUDO]`,
});
export const T2 = { inicial: INICIAL, orcamento: base2(2), corteCurto: base2(3), corteLongo: base2(4) };

/** A conta como a tela do Bling faz: quantidade x preço de cada linha, sem olhar desconto por peça. */
export function somaDaTela(l: Lida): number {
  const pecas = (l.pecas ?? []).reduce((s, x) => s + r2(Number(x.quantidade) * Number(x.valorUnitario)), 0);
  const servicos = (l.servicos ?? []).reduce((s, x) => s + r2(Number(x.horas) * Number(x.valorUnitario)), 0);
  const v = Number(l.desconto?.valor ?? 0);
  return r2(pecas + servicos - (l.desconto?.unidade === "PERCENTUAL" ? (pecas + servicos) * v / 100 : v));
}
/** Tudo que o teste 2 confere depois de cada envio. */
export function conferir2(e: Estado, l: Lida, marca = MARCA2): Dif[] {
  const d = comparar(e, null, l), tela = somaDaTela(l);
  if (tela !== r2(Number(l.total))) d.push({ campo: "soma das linhas x total", enviado: String(tela), noBling: String(l.total) });
  if ((l.pecas ?? []).some((x) => Number(x.desconto))) d.push({ campo: "desconto por peça", enviado: "0", noBling: "tem" });
  for (const [onde, txt, m] of [["laudo", l.observacoesServico, "[LAUDO BSH FLOW]"], ["observações internas", l.observacoesInternas, marca]] as const) {
    const n = String(txt ?? "").split(m).length - 1;
    if (n > 1) d.push({ campo: `${onde} repetido`, enviado: "1", noBling: String(n) });
  }
  return d;
}

// ───────────── teste 3 (gestor, 01/01/2027: cartão "Pode fazer o teste 3") ─────────────
export const MARCA3 = "TESTE GRAVACAO 3 - 01/01/2027";
const BASE3: Estado = { pecas: [{ ...A, qtd: 2, preco: 19.8, lista: 22 }], servicos: [S1], desconto: { valor: 10, unidade: "REAL" }, laudo: "[LAUDO BSH FLOW]\nRolamento 6000 com folga.\n[FIM DO LAUDO]" };
/** Pessoa 1 (técnico): inclui uma peça e completa o laudo. */
const pessoa1 = (e: Estado): Estado => ({ ...e, pecas: [...e.pecas, p(B)], laudo: "[LAUDO BSH FLOW]\nRolamentos 6000 e 6001 com folga.\n[FIM DO LAUDO]" });
/** Pessoa 2 (consultor): baixa o preço da primeira peça. */
const pessoa2 = (e: Estado): Estado => ({ ...e, pecas: e.pecas.map((x) => (x.id === A.id ? { ...x, preco: 18 } : x)) });
export const T3 = { inicial: INICIAL, base: BASE3, um: pessoa1(BASE3), dois: pessoa2(BASE3), ambos: pessoa2(pessoa1(BASE3)) };

/** Retrato da OS: se mudou entre abrir e gravar, outra pessoa mexeu. */
export const retrato = (l: Lida) => JSON.stringify([
  (l.pecas ?? []).map((x) => [x.produto?.id, Number(x.quantidade), Number(x.valorUnitario), Number(x.desconto ?? 0)]),
  (l.servicos ?? []).map((x) => [x.produto?.id, Number(x.horas), Number(x.valorUnitario)]),
  Number(l.desconto?.valor ?? 0), l.desconto?.unidade ?? "", r2(Number(l.total)), String(l.observacoesServico ?? ""), String(l.observacoesInternas ?? ""), l.situacao?.id, l.dataPrevista ?? "",
]);

// ───────────── teste 4 (gestor, 01/01/2027: "Autorizo os testes complementares de preservação de dados") ─────────────
export const MARCA4 = { A: "TESTE GRAVACAO 4A - 01/2027", B: "TESTE GRAVACAO 4B - 01/2027", C: "TESTE GRAVACAO 4C - 01/2027", /** Homologação da tela do técnico. */ D: "HOMOLOGACAO ORCAMENTO 1 - 01/2027", E: "HOMOLOGACAO ORCAMENTO 2 - 01/2027", /** OS para o gestor experimentar a tela. */ F: "OS PARA O MARCUS EXPERIMENTAR A TELA - 01/2027", G: "OS PARA O MARCUS EXPERIMENTAR A TELA 2 - 01/2027", H: "OS PARA A AVALIACAO FINAL DA TELA - 01/2027" };
export type Os4 = keyof typeof MARCA4;
const laudo4 = (t: string) => `[LAUDO BSH FLOW]\n${t}\n[FIM DO LAUDO]`;
export const T4 = {
  inicial: INICIAL,
  /** A: orçamento comum gravado por cima de uma OS preenchida à mão. */
  preservar: { pecas: [{ ...A, qtd: 2, preco: 19.8, lista: 22 }, p(B)], servicos: [S1], desconto: zero, laudo: laudo4("Rolamentos 6000 e 6001 com folga.") } as Estado,
  /** B: só mão de obra; depois centavos quebrados com desconto percentual na OS. */
  soServico: { ...INICIAL, laudo: laudo4("Limpeza e regulagem, sem troca de peças.") } as Estado,
  centavos: { pecas: [{ ...A, qtd: 3, preco: 30, lista: 33.33 }, { ...B, qtd: 7, preco: 19.99, lista: 19.99 }], servicos: [S1], desconto: { valor: 5, unidade: "PERCENTUAL" }, laudo: laudo4("Três rolamentos 6000 e sete 6001.") } as Estado,
  /** C: envio que não chega, e itens cobertos a zero. */
  reenvio: { pecas: [p(C, 2)], servicos: [S1], desconto: zero, laudo: laudo4("Rolamento 608 com folga.") } as Estado,
  zerados: { pecas: [p(C, 2, 0), p(D, 1, 0.01), p(B)], servicos: [{ ...S1, preco: 0 }], desconto: zero, laudo: laudo4("Dois itens cobertos e um cobrado.") } as Estado,
};

const LOCAL = /^BSHFLOW \| LOCALIZAÇÃO ATUAL:.*$/;
/** Troca (ou acrescenta) a única linha de localização. As outras linhas ficam como estão. */
export function comLocalizacao(obs: string, local: string): string {
  const nova = `BSHFLOW | LOCALIZAÇÃO ATUAL: ${local}`, linhas = obs.split(/\r?\n/);
  const i = linhas.findIndex((l) => LOCAL.test(l.trim()));
  if (i < 0) return obs.trim() ? `${obs.replace(/\s+$/, "")}\n${nova}` : nova;
  return linhas.filter((l, n) => n === i || !LOCAL.test(l.trim())).map((l) => (LOCAL.test(l.trim()) ? nova : l)).join("\n");
}

/** Compara TUDO que a API devolve, menos os campos que o envio tinha que mudar. */
export function difsGerais(antes: Record<string, unknown>, depois: Record<string, unknown>, esperados: string[]): Dif[] {
  const txt = (v: unknown) => JSON.stringify(v ?? null, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
  return [...new Set([...Object.keys(antes), ...Object.keys(depois)])].filter((k) => !esperados.includes(k) && txt(antes[k]) !== txt(depois[k]))
    .map((k) => ({ campo: k, enviado: txt(antes[k]).slice(0, 300), noBling: txt(depois[k]).slice(0, 300) }));
}
/** Campos que um orçamento muda de propósito. Parcelas ficam de fora: são mostradas à parte. */
export const MUDAM = ["pecas", "servicos", "desconto", "observacoesServico", "total", "totalPecas", "totalServicos", "parcelas"];
export const somaParcelas = (l: Record<string, unknown>) => r2(((l.parcelas as { valor?: number }[] | undefined) ?? []).reduce((s, x) => s + Number(x.valor ?? 0), 0));
