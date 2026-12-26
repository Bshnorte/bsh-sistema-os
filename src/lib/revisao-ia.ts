// Revisão da IA das OS orçadas e fila do consultor (gestor, 17/12/2026).
// Arquivo PURO (sem banco, sem Bling): contas, cor, linha das observações internas e
// leitura do parecer da IA. Testes: node --experimental-strip-types testes/revisao-ia.mts
//
// Regras desta 1ª fase (autorizadas pelo gestor em 17/12/2026):
//  - toda OS que entra em "Orçada" no Bling passa pela revisão (cálculo fixo + parecer da IA);
//  - depois vai para "Aguardando consultor" MESMO COM ERRO TÉCNICO (o erro aparece em destaque);
//  - o consultor libera (Liberado para negociação: o Make manda o orçamento) ou devolve.

export type Cor = "verde" | "amarelo" | "vermelho";

export const SITUACAO_ORCADA = 635;
export const SITUACAO_AGUARDANDO_CONSULTOR = 968721;
export const SITUACAO_LIBERADO_NEGOCIACAO = 449531;

/** Margem geral da OS abaixo desta vira alerta na síntese (a regra por peça é REGRA_PRECO_PADRAO). */
export const MARGEM_MINIMA = 40;

/**
 * Regra de preço por peça (gestor, 20/12/2026): compra LOCAL precisa de margem mínima de 30%;
 * peça MAKITA é avaliada pela planilha (preço sugerido = custo × 2,2); peça de valor pequeno
 * (até R$ 50 e até 5% do total da OS) tem risco muito baixo e não eleva o risco financeiro.
 * Peça cobrada a R$ 0 nunca conta como pequena: é preço esquecido.
 * Valores padrão; o radar usa os limites editáveis da tela IA.
 */
export type RegraPreco = { margemLocal: number; toleranciaPlanilhaPct: number; pequenaReais: number; pequenaPct: number };
export const REGRA_PRECO_PADRAO: RegraPreco = { margemLocal: 30, toleranciaPlanilhaPct: 5, pequenaReais: 50, pequenaPct: 5 };
export type ProblemaPreco = "abaixo_custo" | "abaixo_planilha" | "margem_baixa";
export type PrecoPeca = { problema: ProblemaPreco | null; pequena: boolean; texto: string | null };

/** Avalia o preço cobrado de uma peça pela origem (Makita = planilha; demais = margem local). */
export function avaliarPrecoPeca(
  p: Pick<PecaCalc, "nome" | "codigo" | "unitario" | "cobrado" | "custo" | "lucro" | "margem" | "makita">,
  totalOs: number,
  r: RegraPreco = REGRA_PRECO_PADRAO,
): PrecoPeca {
  const nome = p.nome || p.codigo;
  const pequena = p.cobrado > 0 && p.cobrado <= r.pequenaReais && (totalOs > 0 ? (p.cobrado / totalOs) * 100 <= r.pequenaPct : true);
  const sug = p.makita?.precoSugerido ?? null;
  if (p.lucro != null && p.lucro < 0) return { problema: "abaixo_custo", pequena, texto: `${nome}: cobrada abaixo do custo (${reais(p.cobrado)} x custo ${reais(p.custo ?? 0)}).` };
  if (sug != null && sug > 0) {
    if (p.unitario < sug * (1 - r.toleranciaPlanilhaPct / 100)) return { problema: "abaixo_planilha", pequena, texto: `${nome}: ${reais(p.unitario)} por unidade, abaixo do preço da planilha Makita (${reais(sug)}).` };
    return { problema: null, pequena, texto: null };
  }
  if (p.margem != null && p.margem < r.margemLocal) return { problema: "margem_baixa", pequena, texto: `${nome}: margem de só ${p.margem.toLocaleString("pt-BR")}% (compra local pede ${r.margemLocal}%).` };
  return { problema: null, pequena, texto: null };
}

/** Peça com preço a corrigir que pesa (não é pequena): linha vermelha na tabela e alerta. */
export function pecaPesa(p: Parameters<typeof avaliarPrecoPeca>[0], totalOs: number, r: RegraPreco = REGRA_PRECO_PADRAO): boolean {
  const a = avaliarPrecoPeca(p, totalOs, r);
  return a.problema != null && !a.pequena;
}

/** Legenda da tabela de peças (tela e PDF). */
export function legendaPrecoPecas(r: RegraPreco = REGRA_PRECO_PADRAO): { precoCerto: string; vermelho: string } {
  return {
    precoCerto: `Preço certo = sugerido pela planilha Makita (custo × ${MARKUP_MAKITA.toLocaleString("pt-BR")}), senão o preço do cadastro do Bling.`,
    vermelho: `abaixo do custo, peça Makita abaixo do preço da planilha ou compra local com margem abaixo de ${r.margemLocal}% (peça pequena não fica vermelha).`,
  };
}
/** Aprovação histórica do modelo, na faixa de valor da OS, abaixo desta vira alerta. */
export const APROVACAO_BAIXA = 30;
/** Desconto do Pix quando a OS não tem desconto próprio (piso). */
export const PIX_PADRAO = 5;

export type PecaCalc = {
  codigo: string;
  nome: string;
  quantidade: number;
  /** Valor cobrado por unidade na OS (já com o desconto do item). */
  unitario: number;
  cobrado: number;
  /** Custo por unidade (fornecedor padrão do cadastro do Bling). null = sem custo. */
  custoUnitario: number | null;
  custo: number | null;
  lucro: number | null;
  margem: number | null;
  /** Livre na loja: saldo do Bling menos as sacolas de outras OS. null = código não cadastrado. */
  saldo: number | null;
  /** "estoque 1, S4/1": só quando há peça em sacola de outra OS. */
  sacolas?: string;
  cadastrada: boolean;
  precoCadastro: number | null;
  /** Código atual quando o de/para indica troca, com o saldo dele. */
  codigoAtual: string | null;
  saldoAtual: number | null;
  notas: string[];
  /** Planilhas Makita (saldo de segunda e tabela de peças). null/ausente = código fora das planilhas ou OS não Makita. */
  makita?: InfoMakita | null;
  /** De onde veio o custo: planilha Makita (custo flat) ou cadastro do Bling. */
  origemCusto?: "makita" | "bling" | null;
  /** Fornecedores do cadastro do Bling (lidos só para peça que falta na loja e na Makita). */
  fornecedores?: FornecedorPeca[];
};

/** Fornecedor da peça no cadastro do Bling: preço de compra do cadastro (o Bling não traz a data). */
export type FornecedorPeca = { nome: string; preco: number | null; padrao: boolean };

export type InfoMakita = {
  /** Saldo da Makita (planilha semanal). null = código não está no saldo. */
  saldo: number | null;
  /** Custo flat da planilha (lista −40−5−5−2,5% + IPI + ST). null = sem preço na tabela. */
  custo: number | null;
  /** Preço de venda sugerido: custo × 2,2, arredondado para cima em R$ 0,50. */
  precoSugerido: number | null;
};

/** Markup das peças Makita (medido nas OS da loja em 15/12/2026). */
export const MARKUP_MAKITA = 2.2;
export function precoSugeridoMakita(custo: number | null | undefined): number | null {
  if (custo == null || !(custo > 0)) return null;
  return Math.ceil(custo * MARKUP_MAKITA * 2 - 1e-9) / 2;
}

/** "loja 0 · Makita 12" (ou "não cadastrada" quando não há nenhum dos dois). */
export function textoEstoque(p: PecaCalc): string {
  const loja = p.saldo == null ? "não cadastrada" : `loja ${p.saldo}`;
  const atual = p.codigoAtual ? ` (${p.codigoAtual}: ${p.saldoAtual ?? "?"})` : "";
  const mk = p.makita ? ` · Makita ${p.makita.saldo ?? "sem saldo"}` : "";
  return `${loja}${p.sacolas ? ` livre (${p.sacolas})` : ""}${atual}${mk}`;
}

/** Falta na loja (código pedido e código atual) e também na Makita. */
const faltaNaLoja = (p: PecaCalc) => (p.saldo ?? 0) < p.quantidade && (p.saldoAtual ?? 0) < p.quantidade;
const temNaMakita = (p: PecaCalc) => (p.makita?.saldo ?? 0) >= p.quantidade;

export type ServicoCalc = { nome: string; valor: number };

export type Historico = {
  modelo: string;
  aprovadas: number;
  recusadas: number;
  aprovacao: number;
  mediana: number | null;
  faixas: { rotulo: string; n: number; aprovacao: number }[];
  /** Faixa de valor desta OS, quando há OS suficientes nela. */
  faixaDaOs: { rotulo: string; n: number; aprovacao: number } | null;
};

export type MaquinaNova = { nome: string; codigo: string; preco: number; saldo: number | null };

export type Totais = {
  cobradoPecas: number;
  custoPecas: number;
  /** Lucro e margem só das peças que têm custo. */
  lucroPecas: number;
  margemPecas: number | null;
  pecasSemCusto: number;
  servicos: number;
  total: number;
  lucroOs: number;
  margemOs: number | null;
  pixPercentual: number;
  pixPaga: number;
  pixLucro: number;
  semEstoque: number;
  /** Das que faltam na loja: quantas a Makita tem no saldo de segunda. */
  makitaTem: number;
};

export type Calculo = {
  os: {
    blingId: number;
    numero: string;
    equipamento: string;
    situacao: string;
    entrada: string | null;
    problema: string;
    obsServico: string;
    total: number;
    desconto: number;
    /** OS de garantia (loja ou fábrica, não negada): item a R$ 0,00/0,01 = coberto. */
    garantia?: boolean;
    /** Garantia de fabricante (Makita, Bosch...) escrita na OS. */
    garantiaFabricante?: boolean;
  };
  pecas: PecaCalc[];
  servicos: ServicoCalc[];
  totais: Totais;
  maquinaNova: MaquinaNova | null;
  candidatasNova: MaquinaNova[];
  historico: Historico | null;
  vista: string | null;
  doadoras: string[];
  /** Doadoras em formato de dados (Hunter por peça). Ausente nas revisões antigas. */
  doadorasInfo?: Doadora[];
  alertas: string[];
  corMinima: Cor;
  /** Pontos que o próprio sistema pede para confirmar (ex.: cobertura da garantia). */
  confirmarFixos?: string[];
};

export type Parecer = {
  cor: Cor;
  erroTecnico: boolean;
  resumo: string;
  bloqueia: string[];
  sugestoes: string[];
  confirmar: string[];
  confere: string[];
  /** Conserto menor sugerido pela IA (BSH Flow, 20/12/2026): só hipótese, condicionada; nunca altera a OS. */
  alternativa?: AlternativaIA | null;
};

export type AlternativaIA = { descricao: string; remover: string[]; servico: number | null; condicao: string };

export const NOME_COR: Record<Cor, string> = { verde: "VERDE", amarelo: "AMARELO", vermelho: "VERMELHO" };
const PESO: Record<Cor, number> = { verde: 0, amarelo: 1, vermelho: 2 };
export const piorCor = (a: Cor, b: Cor): Cor => (PESO[a] >= PESO[b] ? a : b);

const r2 = (v: number) => Math.round(v * 100) / 100;
const pct = (lucro: number, base: number) => (base > 0 ? Math.round((lucro / base) * 1000) / 10 : null);

/** Lucro e margem de cada peça (margem = lucro ÷ valor cobrado). */
export function calcularPeca(p: Omit<PecaCalc, "cobrado" | "custo" | "lucro" | "margem">): PecaCalc {
  const q = p.quantidade > 0 ? p.quantidade : 1;
  const cobrado = r2(p.unitario * q);
  const custo = p.custoUnitario != null && p.custoUnitario > 0 ? r2(p.custoUnitario * q) : null;
  const lucro = custo != null ? r2(cobrado - custo) : null;
  return { ...p, quantidade: q, cobrado, custo, lucro, margem: lucro != null ? pct(lucro, cobrado) : null };
}

/**
 * Totais da OS. O serviço entra sem custo (a hora do técnico ainda não é medida).
 * Pix: a OS com desconto próprio já mostra o valor com desconto; sem desconto, 5%.
 */
export function calcularTotais(pecas: PecaCalc[], servicos: ServicoCalc[], totalOs: number, descontoOs: number): Totais {
  const cobradoPecas = r2(pecas.reduce((s, p) => s + p.cobrado, 0));
  const comCusto = pecas.filter((p) => p.custo != null);
  const custoPecas = r2(comCusto.reduce((s, p) => s + (p.custo ?? 0), 0));
  const lucroPecas = r2(comCusto.reduce((s, p) => s + (p.lucro ?? 0), 0));
  const servicosV = r2(servicos.reduce((s, x) => s + x.valor, 0));
  const total = totalOs > 0 ? r2(totalOs) : r2(cobradoPecas + servicosV);
  const lucroOs = r2(total - custoPecas - pecas.filter((p) => p.custo == null).reduce((s, p) => s + p.cobrado, 0));
  const pixPercentual = descontoOs > 0 ? 0 : PIX_PADRAO;
  const pixPaga = r2(total * (1 - pixPercentual / 100));
  return {
    cobradoPecas,
    custoPecas,
    lucroPecas,
    margemPecas: pct(lucroPecas, comCusto.reduce((s, p) => s + p.cobrado, 0)),
    pecasSemCusto: pecas.length - comCusto.length,
    servicos: servicosV,
    total,
    lucroOs,
    margemOs: pct(lucroOs, total - pecas.filter((p) => p.custo == null).reduce((s, p) => s + p.cobrado, 0)),
    pixPercentual,
    pixPaga,
    pixLucro: r2(lucroOs - (total - pixPaga)),
    semEstoque: pecas.filter(faltaNaLoja).length,
    makitaTem: pecas.filter((p) => faltaNaLoja(p) && temNaMakita(p)).length,
  };
}

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// ───────────────────────── Garantia (Marcus, 17/12/2026) ─────────────────────────
// Em garantia (da loja, Bosch, Makita), peça e mão de obra cobertas ficam a R$ 0,00 (ou 0,01);
// o que tem valor cheio é cobrado. Zero coberto NÃO é erro nem "abaixo do custo": o sistema
// só pede ao consultor confirmar que a peça é mesmo coberta.

/** Valor "zerado" de garantia: R$ 0,00 ou R$ 0,01 por unidade. */
export const VALOR_COBERTO = 0.01;
export const coberto = (unitario: number) => unitario <= VALOR_COBERTO + 1e-9;

/**
 * A OS é de garantia? Mesma regra dos robôs do Make: a palavra "garantia" no texto da OS
 * (tirando "fora de/sem garantia") ou a categoria Garantia do Bling; "GARANTIA NEGADA" desliga.
 */
export function osEmGarantia(texto: string, categoriaGarantia = false): boolean {
  const t = String(texto ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/garantia\s+negada/.test(t)) return false;
  if (categoriaGarantia) return true;
  return /garantia/.test(t.replace(/(fora\s+(da|de)|sem)\s+garantia/g, ""));
}

/**
 * Selo de garantia bem visível no topo do relatório, no PDF e na fila (gestor, 18/12/2026):
 * "GARANTIA BOSCH", "GARANTIA MAKITA"..., "GARANTIA DE FABRICANTE", "GARANTIA DA LOJA" (retorno) ou "GARANTIA".
 */
export function seloGarantia(o: Pick<Calculo["os"], "garantia" | "garantiaFabricante" | "problema" | "obsServico" | "equipamento"> | null | undefined): string | null {
  if (!o?.garantia) return null;
  const t = `${o.problema ?? ""} ${o.obsServico ?? ""} ${o.equipamento ?? ""}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const m = t.match(/garantia\s*(?:de\s+fabrica\w*\s*|da\s+|do\s+)?(bosch|makita|dewalt|skil|dremel)/) ?? t.match(/(bosch|makita|dewalt|skil|dremel)\s+garantia/);
  if (m) return `GARANTIA ${m[1].toUpperCase()}`;
  if (o.garantiaFabricante) return "GARANTIA DE FABRICANTE";
  if (/retorno|garantia\s+(da\s+loja|do\s+servico|bsh)/.test(t)) return "GARANTIA DA LOJA";
  return "GARANTIA";
}

/** Garantia de FABRICANTE escrita na OS ("garantia Makita", "garantia de fábrica", "garantia Bosch"). */
export function garantiaDeFabricante(texto: string): boolean {
  const t = String(texto ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/garantia\s+negada/.test(t)) return false;
  return /garantia\s*(de\s+|da\s+|do\s+)?(fabrica|fabricante|makita|bosch|dewalt|skil|dremel)|(makita|bosch)\s+garantia/.test(t);
}

/**
 * Alertas do cálculo fixo (sem IA) e a cor mínima que eles impõem.
 * São todos COMERCIAIS (amarelo): o erro técnico (vermelho) é com a IA.
 */
export function alertasFixos(
  c: Pick<Calculo, "pecas" | "totais" | "maquinaNova" | "historico"> & { garantia?: boolean; servicos?: ServicoCalc[] },
): { alertas: string[]; cor: Cor; confirmar: string[] } {
  const a: string[] = [];
  const confirmar: string[] = [];
  const t = c.totais;
  const g = Boolean(c.garantia);
  // Garantia (gestor, 18/12/2026): não há máquina nova, margem, estoque nem lucratividade a avaliar;
  // o consultor zera no Bling o que a garantia cobre. Fica só o cadastro do código.
  if (g) {
    for (const p of c.pecas) {
      if (!p.cadastrada) a.push(`${p.codigo || p.nome}: código não cadastrado no Bling.`);
    }
    const cobrados = itensCobradosNaGarantia(c.pecas, c.servicos ?? []);
    return { alertas: a, cor: a.length || cobrados.length ? "amarelo" : "verde", confirmar };
  }
  if (c.maquinaNova && c.maquinaNova.preco > 0 && t.total >= c.maquinaNova.preco * 0.8) {
    a.push(t.total >= c.maquinaNova.preco
      ? `Conserto (${reais(t.total)}) custa mais que a máquina nova (${reais(c.maquinaNova.preco)}).`
      : `Conserto (${reais(t.total)}) passa de 80% da máquina nova (${reais(c.maquinaNova.preco)}).`);
  }
  const f = c.historico?.faixaDaOs;
  if (!g && f && f.n >= 5 && f.aprovacao < APROVACAO_BAIXA) {
    a.push(`Aprovação baixa: ${c.historico!.modelo} nesta faixa (${f.rotulo}) aprova ${f.aprovacao}% (${f.n} OS em 24 meses).`);
  }
  for (const p of c.pecas) {
    const ap = avaliarPrecoPeca(p, t.total);
    if (ap.texto && !ap.pequena) a.push(ap.texto);
    if (!p.cadastrada) {
      const sug = p.makita?.precoSugerido;
      a.push(`${p.codigo || p.nome}: código não cadastrado no Bling${sug ? ` (pela planilha Makita: custo ${reais(p.makita!.custo ?? 0)}, preço sugerido ${reais(sug)} por unidade)` : ""}.`);
    }
  }
  if (t.semEstoque > 0) {
    const mk = c.pecas.some((p) => p.makita) ? ` A Makita tem ${t.makitaTem ?? 0} delas no saldo de segunda; faltam também lá: ${t.semEstoque - (t.makitaTem ?? 0)}.` : "";
    a.push(`${t.semEstoque} de ${c.pecas.length} peças sem estoque na loja: o prazo depende de compra.${mk}`);
  }
  return { alertas: a, cor: a.length ? "amarelo" : "verde", confirmar };
}

// ───────────────────────── Observações internas do Bling ─────────────────────────

/** Motivos de "Não vale a pena" com 1 toque (o consultor pode escrever outro). */
export const MOTIVOS_INVIAVEL = [
  "Diversas peças importantes danificadas; o conserto sairia mais caro que uma máquina nova",
  "Não existem mais peças para esta manutenção",
];

/** Texto numa linha só, sem "|" (o robô do Make corta a marca no fim da linha ou no "|"). */
export function limparLinhaObs(s: string): string {
  return String(s ?? "").replace(/[|\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

/** "CONSERTO INVIAVEL: motivo" e, se houver, "MAQUINA NOVA: nome R$ 999,99". */
const OFERECER_MAQUINA_NOVA = false;
export function linhasInviavel(motivo: string, nova: MaquinaNova | null): string[] {
  const l = [`CONSERTO INVIAVEL: ${limparLinhaObs(motivo)}`];
  // Gestor (18/12/2026): a mensagem ao cliente não oferece máquina nova; a linha só entra se pedirem de novo.
  if (OFERECER_MAQUINA_NOVA && nova && nova.preco > 0) l.push(`MAQUINA NOVA: ${limparLinhaObs(nova.nome)} R$ ${nova.preco.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  return l;
}

const MARCA_INVIAVEL = /^(CONSERTO INVI[AÁ]VEL|M[AÁ]QUINA NOVA):.*$/gim;
/** Troca as linhas de conserto inviável que já existirem (ou acrescenta no fim). */
export function obsComInviavel(atual: string, linhas: string[]): string {
  const limpo = String(atual ?? "").replace(MARCA_INVIAVEL, "").replace(/\n{2,}/g, "\n").replace(/\s+$/, "");
  return limpo ? `${limpo}\n${linhas.join("\n")}` : linhas.join("\n");
}

const MARCA_OBS = /^REVIS[ÃA]O IA\b.*$/gim;

/** "REVISÃO IA AMARELO 17/12 09:30 · relatório: <link>" (hora de Manaus). */
export function linhaObs(cor: Cor, quando: Date, link: string): string {
  const d = quando.toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
  return `REVISÃO IA ${NOME_COR[cor]} ${d} · relatório: ${link}`;
}

/** Troca a linha da revisão anterior (se houver) pela nova; senão acrescenta no fim. Nada mais muda. */
export function obsComRevisao(obs: string | null | undefined, linha: string): string {
  const atual = String(obs ?? "");
  if (MARCA_OBS.test(atual)) {
    MARCA_OBS.lastIndex = 0;
    let trocou = false;
    return atual.replace(MARCA_OBS, () => {
      if (trocou) return "";
      trocou = true;
      return linha;
    }).replace(/\n{3,}/g, "\n\n");
  }
  MARCA_OBS.lastIndex = 0;
  return atual.trim() ? `${atual.replace(/\s+$/, "")}\n${linha}` : linha;
}

// ───────────────────────── Parecer da IA ─────────────────────────

/** Lê o JSON do parecer (aceita texto em volta ou bloco ```json). null = não deu para ler. */
export function lerParecer(texto: string): Parecer | null {
  const t = String(texto ?? "");
  const ini = t.indexOf("{");
  const fim = t.lastIndexOf("}");
  if (ini < 0 || fim <= ini) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(t.slice(ini, fim + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const lista = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 12) : []);
  const corBruta = String(j.cor ?? "").toLowerCase();
  const erroTecnico = j.erro_tecnico === true || j.erroTecnico === true;
  let cor: Cor = corBruta === "vermelho" ? "vermelho" : corBruta === "amarelo" ? "amarelo" : corBruta === "verde" ? "verde" : "amarelo";
  if (erroTecnico) cor = "vermelho";
  const resumo = String(j.resumo ?? "").trim().slice(0, 600);
  if (!resumo) return null;
  return {
    cor,
    erroTecnico,
    resumo,
    bloqueia: lista(j.bloqueia),
    sugestoes: lista(j.sugestoes),
    confirmar: lista(j.confirmar ?? j.confirmar_com_tecnico),
    confere: lista(j.confere),
    alternativa: lerAlternativa(j.alternativa),
  };
}

/** Alternativa da IA: precisa de descrição e de ao menos um código a remover ou serviço novo. */
export function lerAlternativa(v: unknown): AlternativaIA | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const descricao = String(o.descricao ?? "").trim().slice(0, 300);
  const remover = Array.isArray(o.remover) ? o.remover.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 20) : [];
  const sv = o.servico == null || o.servico === "" ? null : Number(o.servico);
  const servico = sv != null && Number.isFinite(sv) && sv >= 0 && sv < 100000 ? Math.round(sv * 100) / 100 : null;
  if (!descricao || (!remover.length && servico == null)) return null;
  return { descricao, remover, servico, condicao: String(o.condicao ?? "").trim().slice(0, 300) };
}

// ───────────────────────── Modelo da máquina ─────────────────────────

const PALAVRAS_PECA = /\b(INDUZID|ROTOR|ESTATOR|CARCA|ESCOVA|ROLAMENT|ENGRENAG|INTERRUPTOR|CABO|PARAFUSO|MOLA|ANEL|RETENTOR|TAMPA|PUNHO|MAN[IÍ]PULO|BUCHA|EIXO|FLANGE|PROTE[CÇ]|CARV|KIT|JOGO|DISCO|BROCA|BATERIA|CARREGADOR|CHAVE|L[AÂ]MINA|SERRA COPO|BOLSA|MALETA|ACESS)/;

/** Nome de produto do Bling que parece MÁQUINA (não peça nem acessório). */
export function pareceMaquina(nome: string): boolean {
  const t = nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  return !PALAVRAS_PECA.test(t);
}

/** Tensão escrita num nome: "127V" | "220V" | null. 110 conta como 127. */
export function tensaoDoNome(nome: string): "127V" | "220V" | null {
  const t = nome.toUpperCase();
  if (/(^|[^0-9])220\s?V?([^0-9]|$)/.test(t)) return "220V";
  if (/(^|[^0-9])(110|127)\s?V?([^0-9]|$)/.test(t)) return "127V";
  return null;
}

/**
 * Escolhe a máquina nova igual: nome com o modelo, sem palavra de peça, mesma tensão
 * (quando os dois dizem), preço a partir de R$ 100. Prefere a que tem estoque e o nome mais curto.
 */
export function escolherMaquinaNova(candidatas: MaquinaNova[], chaveDoModelo: string, tensao: "127V" | "220V" | null): MaquinaNova | null {
  const chave = chaveDoModelo.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (chave.length < 3) return null;
  const boas = candidatas.filter((m) => {
    const k = m.nome.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!k.includes(chave) || !pareceMaquina(m.nome) || !(m.preco >= 100)) return false;
    const t = tensaoDoNome(m.nome);
    return !tensao || !t || t === tensao;
  });
  boas.sort((a, b) => Number((b.saldo ?? 0) > 0) - Number((a.saldo ?? 0) > 0) || a.nome.length - b.nome.length);
  return boas[0] ?? null;
}

/** Faixa de valor da OS nas faixas da estimativa por modelo. */
export function faixaDaOs(total: number, faixas: { rotulo: string; n: number; aprovacao: number }[]): { rotulo: string; n: number; aprovacao: number } | null {
  const rotulo = total < 200 ? "até R$ 200" : total < 400 ? "R$ 200 a 400" : total < 700 ? "R$ 400 a 700" : "acima de R$ 700";
  return faixas.find((f) => f.rotulo === rotulo) ?? null;
}

// ───────────────────────── Pacote para a IA ─────────────────────────

export const INSTRUCOES_REVISAO = [
  "Você é o revisor de orçamentos da BSH Norte, assistência técnica Makita e Bosch em Manaus.",
  "Quem lê é o CONSULTOR da loja (não o cliente). Português do Brasil, frases curtas e diretas.",
  "Use SOMENTE os dados enviados. Nunca invente código, preço, estoque ou especificação.",
  "Os números de custo, lucro, estoque, máquina nova e aprovação histórica já foram calculados pelo sistema: use-os como estão, não refaça as contas.",
  "",
  "Separe dois tipos de problema:",
  "1. ERRO TÉCNICO (cor vermelho, erro_tecnico true): peça que não serve no modelo ou na tensão, peça de outra versão da máquina, mesma peça lançada duas vezes, quantidade estranha, código antigo/substituído sem trocar, defeito relatado sem a peça correspondente orçada.",
  "2. RISCO COMERCIAL (cor amarelo): conserto perto ou acima da máquina nova, aprovação histórica baixa, margem baixa ou peça abaixo do custo, muitas peças sem estoque, peça sem cadastro.",
  "Sem nenhum dos dois: verde.",
  "OS DE GARANTIA (quando o pacote disser; gestor, 18/12/2026): a regra da loja é o CONSULTOR zerar no Bling as peças que a garantia cobre e a mão de obra. NÃO avalie preço, margem, custo, estoque, máquina nova nem quem paga: valor cheio numa OS de garantia NÃO é erro técnico nem bloqueio (o sistema já manda o consultor zerar). Nunca ponha \"confirmar quem paga\" em bloqueia. Confira só o técnico: peça que serve no modelo e na tensão, código antigo/atual, peça repetida, defeito sem peça.",
  "CÓDIGO ANTIGO COM ESTOQUE (gestor, 18/12/2026): se a peça lançada tem código antigo/substituído mas a LOJA TEM ESTOQUE desse código (a linha diz \"código antigo COM estoque na loja\"), o procedimento está CERTO: usar o estoque antigo evita cemitério de peças. Não é erro técnico, não é atenção e não é sugestão: ponha só em confere (\"código antigo com estoque: baixa do estoque existente\"). Código antigo SEM estoque na loja continua erro técnico: pedir para lançar o código atual.",
  "FONTE: termine cada item de bloqueia e de sugestoes com a fonte entre colchetes, uma destas: [fonte: de/para no nome do Bling], [fonte: tabela de/para], [fonte: planilha Makita], [fonte: vista explodida], [fonte: cadastro do Bling], [fonte: anotação da OS], [fonte: histórico de OS], [fonte: análise da IA]. Use a que veio no dado (ex.: a nota [De/para] diz de onde veio).",
  "ROLAMENTOS PADRÃO (17/12/2026): rolamento de série padrão (608, 607, 629, 6000, 6001, 6200, 6201, 6202, 6300, 6301 etc., com 2RS/ZZ) é peça de mercado: o mesmo número tem a mesma medida, seja qual for o código do fabricante. Se o código ou o nome do Bling traz o número do rolamento e a vista usa um código de fabricante de rolamento, NÃO é erro técnico nem \"outra versão\": no máximo ponha em \"confirmar\" que o número bate com a medida da vista. Só é erro técnico se o número for de outra medida que a da vista ou se a vista não tiver rolamento nessa posição.",
  "Quando uma peça vier com [De/para], diga o código atual. Quando vier [Vista ...] dizendo que não está na vista, avise que pode ser de outra versão.",
  "Estoque: \"loja\" é o saldo do Bling; \"Makita\" é o saldo da Makita na planilha de segunda. Faltou na loja mas a Makita tem: dá para pedir. Faltou nos dois: avise o prazo. Peça sem cadastro com preço sugerido Makita: compare com o valor cobrado.",
  "Doadoras: máquinas iguais paradas na loja onde a peça NÃO foi orçada para troca; o técnico confere a peça.",
  "",
  "Responda SOMENTE com um JSON, sem texto fora dele, neste formato:",
  '{"cor":"verde|amarelo|vermelho","erro_tecnico":true|false,"resumo":"2 frases no máximo","bloqueia":["..."],"sugestoes":["..."],"confirmar":["pontos para confirmar com o técnico"],"confere":["o que está certo"],"alternativa":null}',
  "ALTERNATIVA (BSH Flow, 20/12/2026): só quando os dados indicarem que um conserto MENOR resolve (ex.: peça cara sem relação com o defeito relatado), preencha \"alternativa\" com {\"descricao\":\"1 frase\",\"remover\":[\"CÓDIGOS das peças que sairiam, exatamente como na OS\"],\"servico\":valor da mão de obra na alternativa ou null para manter,\"condicao\":\"o que o técnico precisa confirmar\"}. Não invente peça nova nem preço. Sem indício: null. Em garantia: sempre null.",
  "Cada lista com no máximo 5 itens curtos (uma linha cada). Não repita o mesmo ponto em duas listas.",
].join("\n");

export type Ensinamento = { tipo: string; escopo: string; modelo: string | null; decisao: string; motivo: string; recomendacao: string | null };

/**
 * Ensinar à IA (BSH Flow, 20/12/2026): decisões humanas VALIDADAS pelo gestor entram depois das
 * instruções (e do documento mestre). Não valem mais que o documento mestre nem mudam o formato.
 */
export function instrucoesComEnsinamentos(base: string, lista: Ensinamento[]): string {
  if (!lista.length) return base;
  const linhas = lista.slice(0, 15).map((e) => `- [${e.tipo}${e.escopo === "modelo" && e.modelo ? `, modelo ${e.modelo}` : ", regra geral"}] ${e.recomendacao ? `IA tinha dito: ${e.recomendacao.slice(0, 200)}. ` : ""}Decisão da loja: ${e.decisao}. Motivo: ${e.motivo}`);
  return [
    base, "",
    "===== ENSINAMENTOS VALIDADOS PELA LOJA =====",
    "Decisões humanas anteriores, validadas pelo gestor. Aplique quando o caso for parecido (mesmo modelo ou regra geral). Não valem mais que o documento mestre nem mudam o formato da resposta.",
    ...linhas,
    "===== FIM DOS ENSINAMENTOS =====",
  ].join("\n");
}

/**
 * Documento mestre do gestor (20/12/2026) junto das instruções fixas. O documento vale mais que
 * as instruções acima, menos o formato da resposta (JSON) e a proteção de dados pessoais; a IA
 * aplica só o que os dados do pacote permitem. Sem documento, devolve as instruções de sempre.
 */
export function instrucoesComDocumento(base: string, doc: { versao: number; texto: string } | null): string {
  const texto = doc?.texto.trim();
  if (!doc || !texto) return base;
  return [
    base,
    "",
    `===== DOCUMENTO MESTRE DA LOJA (versão ${doc.versao}, escrito pelo gestor) =====`,
    "Regras e princípios da loja para esta revisão. Onde ele divergir das instruções acima, vale o documento,",
    "EXCETO: o formato da resposta (o JSON acima, com os mesmos campos e limites) e a proteção de dados pessoais.",
    "Aplique só o que os dados enviados no pacote permitem. Quando o documento pedir algo que não veio no pacote",
    "(ex.: histórico do cliente, custo de logística, fotos, vista explodida marcada), não invente nem cobre como erro:",
    "se for importante para a decisão, diga em \"confirmar\" que o dado não está disponível.",
    "",
    texto,
    "===== FIM DO DOCUMENTO MESTRE =====",
  ].join("\n");
}

const num = (v: number | null | undefined) => (v == null ? "?" : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** Texto com os dados da OS para a IA. Sem nome, celular, CPF nem endereço do cliente. */
export function textoParaIA(c: Calculo, limpar: (t: string) => string): string {
  const l: string[] = [];
  const o = c.os;
  l.push(`[OS ${o.numero}] situação ${o.situacao} | entrada ${o.entrada ?? "?"}`);
  l.push(`Equipamento: ${limpar(o.equipamento)}`);
  if (o.garantia) l.push(`OS DE ${o.garantiaFabricante ? "GARANTIA DE FABRICANTE" : "GARANTIA"} (escrito na OS): o consultor zera no Bling as peças cobertas e a mão de obra. Não avalie preço, margem, estoque nem quem paga; confira só se as peças e os códigos estão certos.`);
  l.push(`Problema relatado: ${limpar(o.problema) || "—"}`);
  l.push(`Anotação do técnico: ${limpar(o.obsServico) || "—"}`);
  if (c.vista) l.push(`[Vista ${c.vista}]: vista explodida usada para conferir as peças.`);
  l.push(`Serviços: ${c.servicos.map((s) => `${s.nome} R$ ${num(s.valor)}`).join("; ") || "nenhum"}`);
  l.push(o.garantia ? "Peças lançadas:" : "Peças orçadas (cobrado | custo | lucro | margem | estoque):");
  if (!c.pecas.length) l.push("- nenhuma");
  for (const p of c.pecas) {
    const antigoComEstoque = p.codigoAtual && (p.saldo ?? 0) >= p.quantidade ? " | código antigo COM estoque na loja (procedimento certo: baixa do estoque existente)" : "";
    const est = `estoque ${textoEstoque(p)}${antigoComEstoque}${p.origemCusto === "makita" ? " | custo pela planilha Makita" : ""}${p.makita?.precoSugerido ? ` | preço sugerido Makita R$ ${num(p.makita.precoSugerido)}` : ""}`;
    if (o.garantia) {
      l.push(`- ${p.codigo || "(sem código)"} ${p.nome} | qtd ${p.quantidade} | lançado R$ ${num(p.cobrado)} | ${p.cadastrada ? "cadastrada" : "SEM cadastro"}${p.codigoAtual ? ` | código atual ${p.codigoAtual}` : ""}${p.notas.length ? ` | ${p.notas.join(" | ")}` : ""}`);
      continue;
    }
    const pc = p.precoCadastro != null && Math.abs(p.precoCadastro - p.unitario) > 0.01 ? ` | preço do cadastro R$ ${num(p.precoCadastro)}` : "";
    l.push(`- ${p.codigo || "(sem código)"} ${p.nome} | qtd ${p.quantidade} | R$ ${num(p.cobrado)} | custo ${p.custo == null ? "sem custo" : `R$ ${num(p.custo)}`} | lucro ${p.lucro == null ? "?" : `R$ ${num(p.lucro)}`} | ${p.margem == null ? "?" : `${p.margem}%`} | ${est}${pc}${p.notas.length ? ` | ${p.notas.join(" | ")}` : ""}`);
  }
  const t = c.totais;
  if (o.garantia) {
    l.push(`Total lançado na OS: R$ ${num(t.total)} (será zerado no que a garantia cobre).`);
    return l.join("\n");
  }
  l.push(`Totais: OS R$ ${num(t.total)} | peças R$ ${num(t.cobradoPecas)} (custo R$ ${num(t.custoPecas)}, margem ${t.margemPecas ?? "?"}%) | serviço R$ ${num(t.servicos)} | lucro bruto da OS R$ ${num(t.lucroOs)} (${t.margemOs ?? "?"}%) | no Pix ${t.pixPercentual ? `(${t.pixPercentual}%)` : "(desconto da OS)"} paga R$ ${num(t.pixPaga)} | ${t.semEstoque} peças sem estoque na loja${c.pecas.some((p) => p.makita) ? ` (a Makita tem ${t.makitaTem})` : ""}`);
  l.push(c.maquinaNova
    ? `Máquina nova igual no Bling: ${c.maquinaNova.nome} R$ ${num(c.maquinaNova.preco)} (estoque ${c.maquinaNova.saldo ?? "?"})`
    : `Máquina nova igual no Bling: não achei${c.candidatasNova.length ? ` (parecidas: ${c.candidatasNova.slice(0, 3).map((m) => `${m.nome} R$ ${num(m.preco)}`).join("; ")})` : ""}`);
  const h = c.historico;
  l.push(h
    ? `Aprovação histórica do modelo ${h.modelo} (24 meses): ${h.aprovacao}% (${h.aprovadas} aprovadas, ${h.recusadas} recusadas; mediana das aprovadas R$ ${num(h.mediana)}). Por faixa: ${h.faixas.map((f) => `${f.rotulo} ${f.aprovacao}% de ${f.n}`).join("; ") || "—"}.${h.faixaDaOs ? ` Faixa desta OS: ${h.faixaDaOs.rotulo}, ${h.faixaDaOs.aprovacao}% de ${h.faixaDaOs.n}.` : ""}`
    : "Aprovação histórica do modelo: sem dados suficientes.");
  if (c.doadoras.length) {
    l.push("Máquinas iguais paradas na loja (doadoras possíveis) e o que foi orçado para troca em cada uma:");
    l.push(...c.doadoras.slice(0, 8));
  }
  if (c.alertas.length) l.push(`Alertas do cálculo fixo: ${c.alertas.join(" ")}`);
  return l.join("\n");
}

// ───────────────────────── resultado e trava do REPROVADO (17/12/2026) ─────────────────────────
// Marcus: REPROVADO (erro técnico) NÃO vai ao cliente. Para liberar, o consultor justifica CADA
// ponto bloqueado; a IA avalia cada justificativa. Todas aceitas: o consultor libera e o gestor é
// avisado. Alguma não procede (ou a IA não respondeu): só o gestor libera.

/** Nome do resultado na tela e no PDF (a linha das observações do Bling segue com a cor). */
export const NOME_RESULTADO: Record<Cor, string> = { verde: "APROVADO", amarelo: "ATENÇÃO", vermelho: "REPROVADO" };
export const MIN_JUSTIFICATIVA = 10;

/** Pontos que o consultor precisa justificar: o que a IA bloqueou (ou o resumo, se ela não listou). */
export function pontosBloqueio(p: Pick<Parecer, "bloqueia" | "resumo"> | null): string[] {
  const l = (p?.bloqueia ?? []).map((x) => String(x).trim()).filter(Boolean).slice(0, 12);
  if (l.length) return l;
  return [`A revisão saiu REPROVADO${p?.resumo ? `: ${p.resumo}` : " (erro técnico)"}`];
}

export type ItemJustificativa = { ponto: string; resposta: string; procede: boolean | null; comentario: string };
export type Justificativa = {
  itens: ItemJustificativa[];
  por: { id: string; nome: string };
  em: string;
  /** aceita = a IA aceitou todas; recusada = alguma não procede; sem_ia = a IA não respondeu. */
  resultado: "aceita" | "recusada" | "sem_ia";
  modelo?: string | null;
  custoUSD?: number | null;
  erroIA?: string | null;
};

export const INSTRUCOES_JUSTIFICATIVA = [
  "Você é o revisor técnico de orçamentos de conserto de ferramentas elétricas (Bosch, Makita) da BSH Norte, em Manaus.",
  "A revisão anterior saiu REPROVADO (erro técnico) e o orçamento NÃO pode ir ao cliente assim.",
  "O consultor técnico quer liberar mesmo assim e escreveu uma justificativa para CADA ponto bloqueado.",
  "Avalie cada justificativa com rigor, usando os dados da OS abaixo:",
  "- procede = a justificativa explica de forma concreta e plausível por que o ponto não é um erro, ou mostra que já foi corrigido.",
  "- não procede = é vaga (ex.: \"ok\", \"cliente quer\", \"está certo\"), contradiz os dados, não responde ao ponto, ou o erro continua e chegaria ao cliente.",
  "Rolamento de série padrão (608, 607, 6201 2RS etc.): o número define a medida. Justificativa de que o rolamento padrão tem o mesmo número/medida do da vista PROCEDE, mesmo sem citar o código do fabricante.",
  "Na dúvida, não procede: o gestor decide depois.",
  "Responda SÓ com JSON, sem texto fora dele:",
  '{"itens":[{"n":1,"procede":true|false,"motivo":"1 frase curta em português"}]}',
  "Um item por ponto, na mesma ordem e com o mesmo número.",
].join("\n");

/** Texto para a IA: os dados da OS (sem dados pessoais) e cada ponto com a justificativa. */
export function textoJustificativa(dadosOs: string, itens: { ponto: string; resposta: string }[]): string {
  const l = [dadosOs, "", "PONTOS BLOQUEADOS E JUSTIFICATIVAS DO CONSULTOR:"];
  itens.forEach((it, i) => {
    l.push(`${i + 1}. Ponto: ${it.ponto.replace(/\s+/g, " ").trim()}`);
    l.push(`   Justificativa: ${it.resposta.replace(/\s+/g, " ").trim()}`);
  });
  return l.join("\n");
}

/** Lê a avaliação da IA. Exige exatamente um item por ponto; senão null (conta como "sem IA"). */
export function lerAvaliacao(texto: string, n: number): { procede: boolean; comentario: string }[] | null {
  const t = String(texto ?? "");
  const ini = t.indexOf("{");
  const fim = t.lastIndexOf("}");
  if (ini < 0 || fim <= ini) return null;
  let j: unknown;
  try {
    j = JSON.parse(t.slice(ini, fim + 1));
  } catch {
    return null;
  }
  const lista = (j as { itens?: unknown })?.itens;
  if (!Array.isArray(lista)) return null;
  const saida: ({ procede: boolean; comentario: string } | undefined)[] = new Array(n).fill(undefined);
  lista.forEach((x, i) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const k = Number.isInteger(Number(o.n)) && Number(o.n) >= 1 && Number(o.n) <= n ? Number(o.n) - 1 : i;
    if (k >= n || saida[k]) return;
    saida[k] = { procede: o.procede === true, comentario: String(o.motivo ?? o.comentario ?? "").replace(/\s+/g, " ").trim().slice(0, 300) };
  });
  return saida.every(Boolean) ? (saida as { procede: boolean; comentario: string }[]) : null;
}

export function resultadoDaAvaliacao(av: { procede: boolean }[] | null): Justificativa["resultado"] {
  if (!av) return "sem_ia";
  return av.every((a) => a.procede) ? "aceita" : "recusada";
}

/** Quem pode liberar. Fora do REPROVADO, todos (como antes). */
export function podeLiberar(cor: Cor | null, j: Justificativa | null, perfil: string): { pode: boolean; motivo?: string } {
  if (cor !== "vermelho") return { pode: true };
  if (!j) return { pode: false, motivo: "REPROVADO não vai ao cliente: justifique cada ponto bloqueado antes de liberar." };
  if (j.resultado === "aceita") return { pode: true };
  if (perfil === "gestor") return { pode: true };
  return {
    pode: false,
    motivo: j.resultado === "sem_ia"
      ? "A IA não conseguiu avaliar a justificativa: só o gestor pode liberar (ele já foi avisado)."
      : "A IA não aceitou todas as justificativas: só o gestor pode liberar (ele já foi avisado).",
  };
}

/** Linha das observações internas quando um REPROVADO é liberado. */
export function linhaLiberadaComJustificativa(nome: string, quando: string, j: Justificativa, peloGestor: boolean): string {
  const ia = j.resultado === "aceita" ? "IA aceitou" : j.resultado === "sem_ia" ? "IA não avaliou" : "IA não aceitou";
  return limparLinhaObs(`REPROVADO LIBERADO COM JUSTIFICATIVA ${quando} (${nome.split(" ")[0]}) · ${ia}${peloGestor && j.resultado !== "aceita" ? " · liberado pelo gestor" : ""}`);
}

/** Linha das observações quando o GESTOR libera um REPROVADO sem justificar ponto a ponto (gestor, 22/12/2026). */
export function linhaLiberadaPeloGestor(nome: string, quando: string, motivo: string): string {
  return limparLinhaObs(`REPROVADO LIBERADO PELO GESTOR ${quando} (${nome.split(" ")[0]}) · motivo: ${motivo.replace(/\s+/g, " ").trim()}`);
}
export const MIN_MOTIVO_GESTOR = 5;

/**
 * Bloco "O que corrigir": os pontos fixos do sistema (ex.: zerar a garantia) e o que a IA bloqueou,
 * numerado, pronto para o técnico.
 */
export function oQueCorrigir(p: Pick<Parecer, "bloqueia"> | null, k?: Pick<Calculo, "os" | "pecas" | "servicos"> | null): string[] {
  const ia = (p?.bloqueia ?? []).map((x) => String(x).replace(/\s+/g, " ").trim()).filter(Boolean);
  return [...(k ? corrigirFixos(k) : []), ...ia];
}

/** Motivo sugerido para o Devolver (cabe nos 300 caracteres das observações). */
export function motivoDevolverSugerido(itens: string[]): string {
  let s = "";
  for (let i = 0; i < itens.length; i++) {
    const parte = `${i + 1}. ${itens[i]}`;
    const novo = s ? `${s} ${parte}` : parte;
    if (novo.length > 300) return s || parte.slice(0, 297) + "...";
    s = novo;
  }
  return s;
}


// ───────────────────────── relatório no desenho aprovado (gestor, 18/12/2026) ─────────────────────────
// Ordem: cabeçalho, resultado, o que corrigir, logística de peças, Hunter, lucratividade (OS inteira
// primeiro, depois por item) e observações da IA no fim. Em OS de garantia: só o técnico e o aviso de zerar.

const reais2 = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Peças e serviços com valor cheio numa OS de garantia (o consultor zera no Bling o que a garantia cobre). */
export function itensCobradosNaGarantia(pecas: Pick<PecaCalc, "nome" | "codigo" | "unitario" | "cobrado">[], servicos: ServicoCalc[]): string[] {
  return [
    ...pecas.filter((p) => !coberto(p.unitario)).map((p) => `${p.nome || p.codigo} ${reais2(p.cobrado)}`),
    ...servicos.filter((s) => s.valor > VALOR_COBERTO + 1e-9).map((s) => `mão de obra ${reais2(s.valor)}`),
  ];
}

/** Pontos que o próprio sistema manda corrigir (vêm antes dos da IA). */
export function corrigirFixos(k: Pick<Calculo, "os" | "pecas" | "servicos">): string[] {
  if (!k.os.garantia) return [];
  const cobrados = itensCobradosNaGarantia(k.pecas, k.servicos ?? []);
  if (!cobrados.length) return [];
  const nome = k.os.garantiaFabricante ? "Garantia de fabricante" : "Garantia";
  return [`${nome}: zerar no Bling as peças que a garantia cobre e a mão de obra (hoje com valor: ${cobrados.join(", ")}). Peça que a garantia não cobre continua cobrada. [fonte: anotação da OS]`];
}

const chave = (c: string | null | undefined) => String(c ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");

/** Fornecedor local mais barato (Bosch e Makita diretas ficam só de referência). Empate: o padrão. */
export function melhorFornecedor(p: Pick<PecaCalc, "fornecedores">): FornecedorPeca | null {
  const locais = (p.fornecedores ?? []).filter((f) => f.preco != null && f.preco > 0 && !/\b(BOSCH|MAKITA)\b/i.test(f.nome));
  locais.sort((a, b) => (a.preco! - b.preco!) || Number(b.padrao) - Number(a.padrao));
  return locais[0] ?? null;
}

export type OndeComprar = { fonte: "loja" | "makita" | "local" | "cotar"; texto: string };
/** De onde sai a peça, na ordem do gestor: Loja (Bling) > Makita > fornecedor local. */
export function ondeComprar(p: PecaCalc): OndeComprar {
  if (p.saldo != null && p.saldo >= p.quantidade) return { fonte: "loja", texto: "Loja" };
  if (p.codigoAtual && (p.saldoAtual ?? 0) >= p.quantidade) return { fonte: "loja", texto: `Loja (código atual ${p.codigoAtual})` };
  if ((p.makita?.saldo ?? 0) >= p.quantidade) return { fonte: "makita", texto: "Makita" };
  const f = melhorFornecedor(p);
  if (f) return { fonte: "local", texto: `Local: ${f.nome}` };
  return { fonte: "cotar", texto: "Cotar local" };
}

/** Texto dos fornecedores locais da peça ("JT R$ 12,00 · Gama R$ 13,50"). */
export function textoFornecedores(p: Pick<PecaCalc, "fornecedores">): string {
  const l = (p.fornecedores ?? []).filter((f) => f.preco != null && f.preco > 0);
  if (!l.length) return "—";
  return l.sort((a, b) => a.preco! - b.preco!).slice(0, 4).map((f) => `${f.nome} ${reais2(f.preco!)}${f.padrao ? " (padrão)" : ""}`).join(" · ");
}

/** Preço certo de venda por unidade: sugerido pela planilha Makita, senão o preço do cadastro do Bling. */
export function precoCerto(p: Pick<PecaCalc, "makita" | "precoCadastro">): number | null {
  if (p.makita?.precoSugerido) return p.makita.precoSugerido;
  return p.precoCadastro != null && p.precoCadastro > 0 ? p.precoCadastro : null;
}

/** De onde veio o custo da peça. */
export function fonteCusto(p: Pick<PecaCalc, "origemCusto" | "custo">): string {
  if (p.custo == null) return "sem custo";
  return p.origemCusto === "makita" ? "planilha Makita" : "fornecedor padrão (Bling)";
}

export type Coluna = { total: number; custo: number; lucro: number; margem: number | null; pix: number; pixLucro: number };
/**
 * Lucratividade da OS inteira em duas colunas: como está e com o preço certo em cada peça.
 * Peça sem custo fica fora do custo e da margem (como na tabela antiga).
 */
export function lucratividadeGeral(k: Pick<Calculo, "pecas" | "totais">): { comoEsta: Coluna; comPrecoCerto: Coluna; muda: boolean } {
  const t = k.totais;
  const col = (valorPeca: (p: PecaCalc) => number): Coluna => {
    const pecasV = r2(k.pecas.reduce((s, p) => s + valorPeca(p), 0));
    const total = r2(t.total - t.cobradoPecas + pecasV);
    const semCusto = k.pecas.filter((p) => p.custo == null).reduce((s, p) => s + valorPeca(p), 0);
    const lucro = r2(total - t.custoPecas - semCusto);
    const pix = r2(total * (1 - t.pixPercentual / 100));
    return { total, custo: t.custoPecas, lucro, margem: pct(lucro, total - semCusto), pix, pixLucro: r2(lucro - (total - pix)) };
  };
  const comoEsta = col((p) => p.cobrado);
  const comPrecoCerto = col((p) => { const pc = precoCerto(p); return pc != null ? r2(pc * p.quantidade) : p.cobrado; });
  return { comoEsta, comPrecoCerto, muda: Math.abs(comoEsta.total - comPrecoCerto.total) >= 0.01 };
}

/** Máquina igual parada na loja (Hunter): o que foi orçado para troca nela. */
export type Doadora = { os: number; numero: string; modelo: string; tensao: string; situacao: string; dias: number | null; trocas: string[] };

/** Peça que falta na loja e na Makita e as máquinas paradas onde ela NÃO foi orçada para troca. */
export function hunterPorPeca(k: Pick<Calculo, "pecas" | "doadorasInfo">): { peca: string; codigo: string; doadoras: Doadora[] }[] {
  const ds = k.doadorasInfo ?? [];
  if (!ds.length) return [];
  return k.pecas.filter((p) => { const f = ondeComprar(p).fonte; return f === "local" || f === "cotar"; }).map((p) => {
    const cods = [chave(p.codigo), chave(p.codigoAtual)].filter((x) => x.length >= 3);
    const doadoras = ds.filter((d) => !d.trocas.some((t) => cods.includes(chave(t))));
    return { peca: p.nome || p.codigo, codigo: p.codigo, doadoras };
  }).filter((x) => x.doadoras.length > 0);
}

/**
 * Síntese de 5 segundos do relatório (gestor, 20/12/2026): uma linha por assunto, para o topo da
 * tela e do PDF. O detalhe fica nos blocos recolhidos (tela) ou nas seções (PDF).
 */
export function sinteseRevisao(k: Pick<Calculo, "os" | "pecas" | "totais" | "doadorasInfo"> & Partial<Pick<Calculo, "maquinaNova" | "historico">>): { texto: string; alerta: boolean }[] {
  if (k.os.garantia) return [];
  const linhas: { texto: string; alerta: boolean }[] = [];
  const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const h = k.pecas.length ? hunterPorPeca(k) : [];

  // Risco financeiro (documento mestre, seções 7 e 12): margem, venda abaixo do custo, custo
  // ausente (indeterminado), peso frente à máquina nova e chance de aprovação do modelo na faixa.
  const fin: string[] = [];
  let alertaFin = false;
  const m = lucratividadeGeral(k).comoEsta.margem;
  if (m != null) { fin.push(`margem ${num(m)}%${m < MARGEM_MINIMA ? ` (abaixo de ${MARGEM_MINIMA}%)` : ""}`); if (m < MARGEM_MINIMA) alertaFin = true; }
  else fin.push("margem indeterminada (sem custo)");
  const abaixo = k.pecas.filter((p) => p.lucro != null && p.lucro < 0).length;
  if (abaixo) { fin.push(`${abaixo} peça${abaixo > 1 ? "s" : ""} abaixo do custo`); alertaFin = true; }
  const semCusto = k.pecas.filter((p) => p.custo == null).length;
  if (semCusto && m != null) fin.push(`${semCusto} sem custo (lucro indeterminado nelas)`);
  const nova = k.maquinaNova?.preco;
  if (nova && nova > 0 && k.totais.total > 0) {
    const pn = Math.round((k.totais.total / nova) * 100);
    fin.push(`${pn}% da máquina nova`);
    if (pn >= 70) alertaFin = true;
  }
  const ap = k.historico?.faixaDaOs?.aprovacao ?? null;
  if (ap != null && ap < 30) { fin.push(`só ${ap}% aprovam nesta faixa de valor`); alertaFin = true; }
  linhas.push({ texto: `Risco financeiro: ${alertaFin ? "" : "baixo · "}${fin.join(" · ")}`, alerta: alertaFin });

  // Risco de prazo (seção 9): loja = sem espera; Makita Manaus ≈ 24 h; fornecedor local e
  // sem fornecedor = prazo indeterminado (não inventar). Hunter pode encurtar.
  if (k.pecas.length) {
    const fontes = k.pecas.map((p) => ondeComprar(p).fonte);
    const n = (f: string) => fontes.filter((x) => x === f).length;
    const mk = n("makita"), local = n("local"), cotar = n("cotar");
    const partes: string[] = [];
    if (!mk && !local && !cotar) partes.push(k.pecas.length === 1 ? "a peça está na loja, sem espera" : `todas as ${k.pecas.length} peças na loja, sem espera`);
    if (mk) partes.push(`${mk} da Makita (cerca de 24 h)`);
    if (local) partes.push(`${local} de fornecedor local (prazo indeterminado)`);
    if (cotar) partes.push(`${cotar} sem fornecedor, cotar (prazo indeterminado)`);
    if (h.length) partes.push(`Hunter pode cobrir ${h.length}`);
    linhas.push({ texto: `Risco de prazo: ${partes.join(" · ")}`, alerta: cotar > 0 });
  }
  return linhas;
}

/**
 * Ajustes fixos no parecer da IA (gestor, 18/12/2026), para a regra não depender só do texto da IA:
 *  - garantia: "quem paga"/zerar não bloqueia (vai como ponto fixo do sistema);
 *  - código antigo COM estoque na loja está CERTO (evita cemitério de peças): sai de bloqueia e de
 *    sugestões e vai para "o que confere".
 * Se não sobrar bloqueio, deixa de ser erro técnico (o cálculo fixo ainda pode impor ATENÇÃO).
 */
export function ajustarParecer(p: Parecer, k: Pick<Calculo, "os" | "pecas">): Parecer {
  const confere = [...p.confere];
  const comEstoque = k.pecas.filter((x) => x.codigoAtual && (x.saldo ?? 0) >= x.quantidade);
  const semEstoqueAntigo = k.pecas.filter((x) => x.codigoAtual && (x.saldo ?? 0) < x.quantidade);
  const ehAntigoComEstoque = (b: string) => {
    if (!/(antig|substitu|atual|de\/para|de-para)/i.test(b)) return false;
    const cita = (x: PecaCalc) => [x.codigo, x.codigoAtual].some((c) => c && b.toUpperCase().includes(String(c).toUpperCase()));
    return comEstoque.some(cita) && !semEstoqueAntigo.some(cita);
  };
  const jaDito = new Set<string>();
  const anotar = () => {
    for (const x of comEstoque) {
      const t = `${x.nome || x.codigo}: código antigo ${x.codigo} com estoque na loja (${x.saldo}); baixa do estoque existente está certa.`;
      if (!jaDito.has(t)) { jaDito.add(t); confere.push(t); }
    }
  };
  let mudou = false;
  const bloqueia = p.bloqueia.filter((b) => {
    if (k.os.garantia && /(quem paga|garantia|cobran[cç]a|cobrad[oa] do cliente|zerar|zerad)/i.test(b) && !/(n[aã]o serve|outra vers|tens[aã]o|repetid|duplicad)/i.test(b)) { mudou = true; return false; }
    if (ehAntigoComEstoque(b)) { mudou = true; anotar(); return false; }
    return true;
  });
  const sugestoes = p.sugestoes.filter((b) => {
    if (ehAntigoComEstoque(b)) { mudou = true; anotar(); return false; }
    return true;
  });
  if (!mudou) return p;
  const erroTecnico = p.erroTecnico && bloqueia.length > 0;
  const sobrouAlgo = bloqueia.length > 0 || sugestoes.length > 0;
  const cor: Cor = erroTecnico ? "vermelho" : p.cor === "verde" ? "verde" : sobrouAlgo ? "amarelo" : "verde";
  return { ...p, bloqueia, sugestoes, confere: confere.slice(0, 8), erroTecnico, cor };
}

const RE_CODIGO = /\b[A-Z0-9][A-Z0-9.\-/]{4,}[A-Z0-9]\b/g;
/**
 * Códigos para os botões "Copiar" do balão: em "A→B" vale o B (o novo); sem seta, o último código.
 * Só tokens com dígito (evita palavras em maiúsculas).
 */
export function codigosParaCopiar(texto: string): string[] {
  const t = String(texto ?? "").replace(/\[fonte:[^\]]*\]/gi, "");
  const novos = [...t.matchAll(/(?:→|->|=>|\bpelo\b|\bpor\b)\s*(?:o\s+|código\s+(?:atual\s+)?)?([A-Z0-9][A-Z0-9.\-/]{4,}[A-Z0-9])/g)].map((m) => m[1]).filter((c) => /\d/.test(c));
  if (novos.length) return [...new Set(novos)];
  const todos = (t.match(RE_CODIGO) ?? []).filter((c) => /\d/.test(c));
  return todos.length ? [todos[todos.length - 1]] : [];
}

/** Página de edição da OS no Bling web (conferida em 18/12/2026): ordem.servicos.php#edit/<id do Bling>. */
export const linkBling = (blingId: number) => `https://www.bling.com.br/ordem.servicos.php#edit/${blingId}`;
