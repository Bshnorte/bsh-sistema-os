// Regras do Painel de OS, visão operacional (pedaço 2; spec v0.3, valores iniciais
// aprovados pelo gestor em 11/12/2026). Só contas: sem banco e sem tela, para testar.
// Uso nos testes: node --experimental-strip-types testes/painel.mts

export type GrupoOp = "receber" | "faturar" | "negociacao" | "orcar" | "recusadas" | "outras" | "encerradas";
export type ChaveLimite =
  | "em_aberto" | "orcada" | "aguardando_aprovacao" | "conserto" | "aguardando_peca"
  | "aguardando_componentes" | "servico_concluido" | "nao_aprovada" | "remontado";
export type Limite = { amarelo: number; vermelho: number; uteis?: boolean };
export type Limites = Record<ChaveLimite, Limite>;
export type Estadia = { valor_dia: number; a_partir_do_dia: number };
export type Faixa = "ok" | "amarelo" | "vermelho" | "sem";

/** Situações abertas na ordem da faixa: mais perto do dinheiro primeiro; recusadas no fim. */
export const SITUACOES_PAINEL: {
  chave: string; rotulo: string; grupo: GrupoOp; limite: ChaveLimite | null; selo: string; re: RegExp;
}[] = [
  { chave: "servico_concluido", rotulo: "Serviço concluído", grupo: "receber", limite: "servico_concluido", selo: "s-final", re: /servico conclu/ },
  { chave: "aprovada", rotulo: "Aprovada", grupo: "faturar", limite: "conserto", selo: "s-aprov", re: /^aprovad[ao]s?$/ },
  { chave: "em_andamento", rotulo: "Em andamento", grupo: "faturar", limite: "conserto", selo: "s-aprov", re: /em andamento/ },
  { chave: "aguardando_peca", rotulo: "Aguardando peça", grupo: "faturar", limite: "aguardando_peca", selo: "s-orcada", re: /aguardando peca/ },
  { chave: "aguardando_componentes", rotulo: "Aguardando componentes", grupo: "faturar", limite: "aguardando_componentes", selo: "s-orcada", re: /aguardando (componente|fabricante)/ },
  { chave: "aguardando_aprovacao", rotulo: "Aguardando aprovação", grupo: "negociacao", limite: "aguardando_aprovacao", selo: "s-lib", re: /aguardando aprovac/ },
  // Gestor (valor inicial 8): "Liberado para negociação" conta junto com Orçada.
  // Gestor (17/12/2026): "Aguardando consultor" (Bling 968721, baseada em Orçada) também.
  { chave: "orcada", rotulo: "Orçada", grupo: "negociacao", limite: "orcada", selo: "s-lib", re: /^orcad[ao]s?$|liberad[ao] (para|p\/) negocia|^aguardando consultor$/ },
  { chave: "em_aberto", rotulo: "Em aberto", grupo: "orcar", limite: "em_aberto", selo: "s-aberto", re: /^em aberto$/ },
  { chave: "nao_aprovada", rotulo: "Não aprovada", grupo: "recusadas", limite: "nao_aprovada", selo: "s-recus", re: /nao aprovad/ },
  // "remontado" antes de "montar": as duas palavras casam com /montar/.
  { chave: "remontado", rotulo: "Remontado sem conserto", grupo: "recusadas", limite: "remontado", selo: "s-recus", re: /remontad/ },
  { chave: "montar", rotulo: "Montar equipamento", grupo: "recusadas", limite: "nao_aprovada", selo: "s-recus", re: /(montar|consertar) (o )?equipamento/ },
];
/** OS com a marca CONSERTO INVIAVEL: linha própria, fora das somas de negociação; valor = taxa de análise a receber. */
export const SITUACAO_INVIAVEL = { chave: "inviavel", rotulo: "Manutenção inviável", grupo: "recusadas" as GrupoOp, limite: null, selo: "s-recus", re: /$^/ };
const OUTRA = { chave: "outra", rotulo: "Outra situação", grupo: "outras" as GrupoOp, limite: null, selo: "s-aberto", re: /$^/ };

export const GRUPOS_OP: { grupo: GrupoOp; rotulo: string; explica: string }[] = [
  { grupo: "receber", rotulo: "Para receber agora", explica: "Serviço concluído: só falta o cliente retirar e pagar" },
  { grupo: "faturar", rotulo: "Vai faturar", explica: "Aprovadas, em andamento ou aguardando peça/componentes" },
  { grupo: "negociacao", rotulo: "Em negociação", explica: "Orçadas ou aguardando a aprovação do cliente" },
  { grupo: "orcar", rotulo: "A orçar", explica: "Em aberto: a oficina ainda não orçou" },
];

/** Marca do consultor "CONSERTO INVIAVEL: motivo" nas observações internas (gestor, 18/12/2026). */
export function ehManutencaoInviavel(obsInternas: string | null | undefined): boolean {
  return /^\s*CONSERTO INVI[AÁ]VEL\s*:/im.test(String(obsInternas ?? ""));
}

/** Taxa de análise: 70% da mão de obra, arredondada para cima de R$ 5 em R$ 5 (mesma conta do robô do Make). */
export function taxaAnalise(totalServicos: number | string | null | undefined): number {
  const n = Number(totalServicos ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.ceil(Math.round(n * 70) / 100 / 5) * 5;
}

/** OS com total a partir deste valor ficam fora das somas (peças marcadoras de R$ 100 mil etc.). */
export const TETO_VALOR = 20000;

/** "1 peça" / "3 peças". */
export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function semAcento(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "");
}
const normal = (t: string | null | undefined) => semAcento(String(t ?? "")).toLowerCase().replace(/\s+/g, " ").trim();

export function situacaoDoPainel(nome: string | null | undefined) {
  const t = normal(nome);
  return SITUACOES_PAINEL.find((s) => s.re.test(t)) ?? OUTRA;
}

/** Valor que entra nas somas: total da OS, menos os marcadores de R$ 20 mil ou mais. */
export function valorDaOs(total: number | string | null | undefined): number | null {
  if (total == null || total === "") return null;
  const n = Number(total);
  return Number.isFinite(n) && n < TETO_VALOR ? n : null;
}

/** Data aaaa-mm-dd (Manaus) de um instante. */
export function diaManaus(instante: string | Date): string {
  return new Date(instante).toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
}

const paraDia = (aaaammdd: string) => new Date(aaaammdd.slice(0, 10) + "T12:00:00Z");

/** Dias corridos de "desde" até "hoje" (datas aaaa-mm-dd). */
export function diasCorridos(desde: string, hoje: string): number {
  return Math.max(0, Math.round((paraDia(hoje).getTime() - paraDia(desde).getTime()) / 86400000));
}

/** Dias úteis depois de "desde" até "hoje" inclusive: segunda a sexta, menos feriados. */
export function diasUteis(desde: string, hoje: string, feriados: ReadonlySet<string>): number {
  const d = paraDia(desde);
  const fim = paraDia(hoje).getTime();
  let n = 0;
  while (d.getTime() < fim) {
    d.setUTCDate(d.getUTCDate() + 1);
    const s = d.getUTCDay();
    if (s !== 0 && s !== 6 && !feriados.has(d.toISOString().slice(0, 10))) n++;
  }
  return n;
}

/** Linha do histórico de situações (os_bling_situacoes), da mais antiga para a mais nova. */
export type Mudanca = { situacao_nome: string | null; visto_em: string; origem: "inicio_registro" | "nova" | "mudanca" };

/**
 * Desde quando a OS está na situação de agora.
 * - Aprovada e Em andamento contam juntas desde a aprovação (prazo de 4 dias úteis).
 * - Serviço concluído conta da data de conclusão do Bling (estadia).
 * - Sem registro exato (OS que já estava na situação quando o registro começou),
 *   usa a data de entrada (ou da conclusão) e marca "estimado": tempo real é pelo menos esse.
 */
export function desdeQuando(
  os: { situacao_nome: string | null; data: string | null; data_conclusao: string | null },
  historico: Mudanca[],
): { desde: string | null; estimado: boolean; inicioRegistro: string | null } {
  const sit = situacaoDoPainel(os.situacao_nome);
  const conclusao = os.data_conclusao && !os.data_conclusao.startsWith("0000") ? os.data_conclusao : null;
  if (sit.chave === "servico_concluido" && conclusao) return { desde: conclusao, estimado: false, inicioRegistro: null };

  const mesmoBloco = (nome: string | null) => {
    const s = situacaoDoPainel(nome);
    return sit.limite === "conserto" ? s.limite === "conserto" : s.chave === sit.chave;
  };
  // Volta no histórico enquanto a OS estava no mesmo bloco de situação.
  let inicio: Mudanca | null = null;
  for (let i = historico.length - 1; i >= 0; i--) {
    if (!mesmoBloco(historico[i].situacao_nome)) break;
    inicio = historico[i];
  }
  if (inicio && inicio.origem !== "inicio_registro") return { desde: diaManaus(inicio.visto_em), estimado: false, inicioRegistro: null };
  const inicioRegistro = inicio ? diaManaus(inicio.visto_em) : null;
  const reserva = (sit.chave === "remontado" ? conclusao : null) ?? os.data ?? inicioRegistro;
  return { desde: reserva, estimado: true, inicioRegistro };
}

export function faixaDe(dias: number | null, limite: Limite | null): Faixa {
  if (dias == null || !limite) return "sem";
  if (dias >= limite.vermelho) return "vermelho";
  if (dias >= limite.amarelo) return "amarelo";
  return "ok";
}

/** Estadia da OS pronta: R$ por dia a partir do dia indicado (dia 8 = 1ª diária). */
export function valorEstadia(dias: number, estadia: Estadia): number {
  return Math.max(0, dias - (estadia.a_partir_do_dia - 1)) * estadia.valor_dia;
}

const reaisCurto = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Próxima ação sugerida (spec v0.3). O painel só sugere: não manda mensagem. */
export function proximaAcao(chave: string, dias: number | null, limite: Limite | null, estadia: Estadia): string {
  const d = dias ?? 0;
  const f = faixaDe(dias, limite);
  switch (chave) {
    case "servico_concluido": {
      if (d >= estadia.a_partir_do_dia) return `Cobrar retirada: estadia ${reaisCurto(valorEstadia(d, estadia))}`;
      if (f !== "ok") {
        const faltam = estadia.a_partir_do_dia - d;
        return `Lembrar retirada (estadia em ${faltam} ${faltam === 1 ? "dia" : "dias"})`;
      }
      return "Aguardar retirada";
    }
    case "aprovada":
    case "em_andamento":
      if (f === "vermelho") return "Conserto passou do prazo: checar bancada";
      if (f === "amarelo") return "Prazo do conserto vence logo: checar bancada";
      return "Em conserto, no prazo";
    case "aguardando_peca":
      return f === "vermelho" ? "Peça atrasada: cobrar fornecedor e avisar cliente" : "Acompanhar a peça";
    case "aguardando_componentes":
      return f === "ok" ? "Acompanhar componentes" : "Cobrar retorno do fabricante";
    case "inviavel":
      return "Manutenção inviável: receber a taxa ou aguardar o descarte";
    case "aguardando_aprovacao":
      if (f === "vermelho") return `Ligar: sem resposta há ${d} dias`;
      if (f === "amarelo") return "Make enviando lembretes: acompanhar";
      return "Aguardar resposta do cliente";
    case "orcada":
      return "Enviar o orçamento ao cliente";
    case "em_aberto":
      return f === "ok" ? "Aguardar orçamento da oficina" : "Cobrar o orçamento da oficina";
    case "nao_aprovada":
    case "montar":
      return "Remontar para devolver (oficina)";
    case "remontado":
      return "Avisar o cliente para retirar";
    default:
      return "Conferir a situação no Bling";
  }
}

export type LinhaPainel = {
  bling_id: number;
  chave: string;
  grupo: GrupoOp;
  faixa: Faixa;
  dias: number | null;
  valor: number | null;
};

/** Ordem da lista (valor inicial 14): atrasadas primeiro, depois valor × dias parada. */
export function ordenar<T extends LinhaPainel>(linhas: T[]): T[] {
  const peso = (l: T) => (l.valor ?? 0) * Math.max(1, l.dias ?? 0);
  return [...linhas].sort((a, b) =>
    Number(b.faixa === "vermelho") - Number(a.faixa === "vermelho") || peso(b) - peso(a) || b.bling_id - a.bling_id,
  );
}

/** Totais dos cartões: quantidade e soma por grupo, e atrasadas (sem as recusadas). */
export function totais(linhas: LinhaPainel[]) {
  const porGrupo = new Map<GrupoOp, { qtd: number; soma: number }>();
  let atrasadas = 0;
  let atrasadasValor = 0;
  for (const l of linhas) {
    const g = porGrupo.get(l.grupo) ?? { qtd: 0, soma: 0 };
    g.qtd += 1;
    g.soma += l.valor ?? 0;
    porGrupo.set(l.grupo, g);
    if (l.faixa === "vermelho" && l.grupo !== "recusadas") {
      atrasadas += 1;
      atrasadasValor += l.valor ?? 0;
    }
  }
  return { porGrupo, atrasadas, atrasadasValor };
}

/** Limites que vieram do banco, completando com os valores iniciais o que faltar. */
export const LIMITES_INICIAIS: Limites = {
  em_aberto: { amarelo: 1, vermelho: 2 },
  orcada: { amarelo: 1, vermelho: 1 },
  aguardando_aprovacao: { amarelo: 2, vermelho: 5 },
  conserto: { amarelo: 3, vermelho: 4, uteis: true },
  aguardando_peca: { amarelo: 7, vermelho: 10 },
  aguardando_componentes: { amarelo: 10, vermelho: 15 },
  servico_concluido: { amarelo: 5, vermelho: 7 },
  nao_aprovada: { amarelo: 3, vermelho: 5 },
  remontado: { amarelo: 5, vermelho: 7 },
};
export const ESTADIA_INICIAL: Estadia = { valor_dia: 2, a_partir_do_dia: 8 };

export function lerLimites(valor: unknown): Limites {
  const r = { ...LIMITES_INICIAIS };
  if (valor && typeof valor === "object") {
    for (const k of Object.keys(r) as ChaveLimite[]) {
      const v = (valor as Record<string, Partial<Limite>>)[k];
      if (v && Number.isFinite(Number(v.amarelo)) && Number.isFinite(Number(v.vermelho))) {
        r[k] = { amarelo: Number(v.amarelo), vermelho: Number(v.vermelho), ...(v.uteis ? { uteis: true } : {}) };
      }
    }
  }
  return r;
}

export function lerEstadia(valor: unknown): Estadia {
  const v = (valor ?? {}) as Partial<Estadia>;
  const dia = Number(v.valor_dia);
  const a = Number(v.a_partir_do_dia);
  return {
    valor_dia: Number.isFinite(dia) && dia >= 0 ? dia : ESTADIA_INICIAL.valor_dia,
    a_partir_do_dia: Number.isFinite(a) && a >= 1 ? a : ESTADIA_INICIAL.a_partir_do_dia,
  };
}

/** Dias na situação: úteis quando o limite pede (conserto), senão corridos. */
export function diasNaSituacao(desde: string | null, limite: Limite | null, hoje: string, feriados: ReadonlySet<string>): number | null {
  if (!desde) return null;
  return limite?.uteis ? diasUteis(desde, hoje, feriados) : diasCorridos(desde, hoje);
}

// ───────────────────────── Pagamentos (resumo aprovado em 11/12/2026) ─────────────────────────
// O valor do painel é gerencial. Só abate o que está escrito como pago nas Observações
// internas da OS: "PG R$ 500,00", "PAGOU R$ 300", "PAGO RS 1.200,50" (soma todos).
// Fala em pagamento sem valor = selo "conferir pagamento" e não abate nada.

const RE_PAGO = /\b(?:PG|PAG|PAGO|PAGOU)\b\.?\s*[-:]?\s*(?:R\s?\$|RS)\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/gi;
const RE_FALA_PAGAMENTO = /\b(?:PG|PAGO|PAGOU|PAGAMENTO|SINAL|ENTRADA|ADIANTAMENTO|ADIANTOU)\b/i;
/** Remontagem liberada sem pagamento (gestor, 25/12/2026): não é pagamento e não pede conferência. */
const RE_LIBERADO = /\bLIBERAD[OA] SEM PAGAMENTO\b/i;
export const linhaLiberado = (quem: string, quando: string, naRetirada: boolean): string =>
  `LIBERADO SEM PAGAMENTO POR ${quem.trim().split(/\s+/)[0].toUpperCase()} em ${quando}${naRetirada ? ", VAI PAGAR NA RETIRADA" : ""}`;
/** Taxa de análise recebida, marcada pelo gestor ou vendedor (gestor, 25/12). Sem valor: o valor pago continua em "PG R$". */
export const linhaTaxaPaga = (forma: "pix" | "dinheiro", quem: string, quando: string): string =>
  `TAXA PAGA ${forma === "pix" ? "NO PIX" : "EM DINHEIRO"} em ${quando}, marcada por ${quem.trim().split(/\s+/)[0].toUpperCase()}`;
/** Máquina que passou para a BSH. A justificativa fica só no sistema: valor ou nº de OS nela confundiria a conta de pagamentos. */
export const MARCA_PASSAGEM = "MAQUINA PASSOU PARA A PP OLYMPIO";
export const linhaPassagem = (quem: string, quando: string): string =>
  `${MARCA_PASSAGEM} em ${quando} por ${quem.trim().split(/\s+/)[0].toUpperCase()}, justificativa e foto da conversa no BSH Flow`;
const RE_OS_CITADA = /\bOS\s*[-:.#nº°]*\s*(\d{4,6})\b/gi;

/** "1.505,99" → 1505.99 · "500,00" → 500 · "500" → 500 · "500.50" → 500.5 · "1.500" → 1500 */
export function lerReais(t: string): number {
  if (t.includes(",")) return Number(t.replace(/\./g, "").replace(",", "."));
  if (/^\d+\.\d{1,2}$/.test(t)) return Number(t);
  return Number(t.replace(/\./g, ""));
}

export type PagamentoLido = { pago: number; conferir: boolean; osCitadas: string[] };

export function lerPagamento(texto: string | null | undefined): PagamentoLido {
  const t = semAcento(String(texto ?? ""));
  let pago = 0;
  let achou = false;
  for (const m of t.matchAll(RE_PAGO)) {
    const v = lerReais(m[1]);
    if (Number.isFinite(v) && v > 0) {
      pago += v;
      achou = true;
    }
  }
  const osCitadas = [...new Set([...t.matchAll(RE_OS_CITADA)].map((m) => m[1]))];
  return { pago: Math.round(pago * 100) / 100, conferir: !achou && t.split("\n").some((l) => !RE_LIBERADO.test(l) && RE_FALA_PAGAMENTO.test(l)), osCitadas };
}

/**
 * A taxa de análise da recusada já está no Bling (gestor, 25/12/2026): valor pago nas Observações internas
 * ("PG R$ 105"), "taxa paga", taxa dispensada ou liberada sem pagamento pelo vendedor. Sem isso a máquina não é remontada.
 */
export function taxaNoBling(texto: string | null | undefined): boolean {
  if (lerPagamento(texto).pago > 0 || RE_LIBERADO.test(semAcento(String(texto ?? "")))) return true;
  return semAcento(String(texto ?? "")).split(/[\n;.]/).some((l) => /\btaxa\b.*\b(paga|pago|pg|dispensada)\b/i.test(l) && !/\b(nao|sem|falta|faltou|se|ser|sera|quando|pendente)\b/i.test(l));
}

/** Taxa de análise que ainda se recebe da recusada: menos o pago; zero se está anotada como paga ou dispensada. */
export function taxaAReceber(totalServicos: number | string | null | undefined, obs: string | null | undefined, pago: number): number {
  const taxa = taxaAnalise(totalServicos);
  if (pago > 0) return Math.max(0, Math.round((taxa - pago) * 100) / 100);
  // Liberada sem pagamento continua devendo (paga na retirada).
  return taxaNoBling(obs) && !RE_LIBERADO.test(semAcento(String(obs ?? ""))) ? 0 : taxa;
}

export type SituacaoPagamento = { pago: number; falta: number | null; conferir: boolean; grupo: string[] };

/**
 * Abate o pago de cada OS. Quando o texto cita várias OS ("OS94631/OS94632"), o pago
 * vale para o grupo e é dividido pelo peso do valor de cada uma. O mesmo pagamento
 * copiado nas várias OS do grupo conta uma vez só (usa o maior valor lido).
 * `totaisFora` = valor das OS citadas que não estão na lista (ex.: já finalizadas).
 */
export function alocarPagamentos(
  oss: { numero: string; valor: number | null; obs: string | null }[],
  totaisFora: ReadonlyMap<string, number> = new Map(),
): Map<string, SituacaoPagamento> {
  const valorDe = new Map<string, number>(totaisFora);
  for (const o of oss) valorDe.set(o.numero, o.valor ?? 0);
  const grupos = new Map<string, { membros: string[]; pago: number }>();
  const conferir = new Set<string>();
  for (const o of oss) {
    const p = lerPagamento(o.obs);
    if (p.conferir) conferir.add(o.numero);
    if (p.pago <= 0) continue;
    const membros = [...new Set([o.numero, ...p.osCitadas])].sort();
    const chave = membros.join("/");
    const g = grupos.get(chave) ?? { membros, pago: 0 };
    g.pago = Math.max(g.pago, p.pago);
    grupos.set(chave, g);
  }
  const pagoDe = new Map<string, number>();
  const grupoDe = new Map<string, string[]>();
  for (const g of grupos.values()) {
    const soma = g.membros.reduce((s, n) => s + (valorDe.get(n) ?? 0), 0);
    for (const n of g.membros) {
      const parte = soma > 0 ? g.pago * ((valorDe.get(n) ?? 0) / soma) : g.pago / g.membros.length;
      pagoDe.set(n, (pagoDe.get(n) ?? 0) + parte);
      if (g.membros.length > 1) grupoDe.set(n, g.membros);
    }
  }
  const r = new Map<string, SituacaoPagamento>();
  for (const o of oss) {
    const pago = Math.round((pagoDe.get(o.numero) ?? 0) * 100) / 100;
    const falta = o.valor == null ? null : Math.max(0, Math.round((o.valor - pago) * 100) / 100);
    const passou = o.valor != null && pago > o.valor + 0.01;
    r.set(o.numero, { pago, falta, conferir: conferir.has(o.numero) || passou, grupo: grupoDe.get(o.numero) ?? [] });
  }
  return r;
}

// ───────────────────────── Chance de fechar (estimada pelo histórico) ─────────────────────────
// Aprovadas e recusadas pelas regras da medição de resultado (resultado-por-os).

const APROVADAS = /^(finalizad[ao]|servico conclu\w*|aprovad[ao]|em andamento|aguardando peca|aguardando componentes?)$/;
const RECUSADAS = /(sem con[cs]erto|nao aprovad|(montar|consertar) (o )?equipamento|remontad)/;

/** "aprovada" | "recusada" | null (ainda não decidida ou outra). */
export function decisaoDaOs(situacao: string | null | undefined): "aprovada" | "recusada" | null {
  const t = normal(situacao);
  if (RECUSADAS.test(t)) return "recusada";
  if (APROVADAS.test(t)) return "aprovada";
  return null;
}

export function faixaDeValor(v: number | null): string {
  if (v == null) return "?";
  return v < 200 ? "ate200" : v < 500 ? "ate500" : v < 1000 ? "ate1000" : "mais1000";
}

type Conta = { a: number; n: number };
export type BaseChance = { geral: Conta; grupo: Record<string, Conta>; grupoFaixa: Record<string, Conta>; cliente: Record<string, Conta> };

export function montarBaseChance(oss: { situacao: string | null; valor: number | null; grupo: string; cliente: string | null }[]): BaseChance {
  const b: BaseChance = { geral: { a: 0, n: 0 }, grupo: {}, grupoFaixa: {}, cliente: {} };
  const somar = (r: Record<string, Conta>, k: string, ap: boolean) => {
    const c = (r[k] ??= { a: 0, n: 0 });
    c.n += 1;
    if (ap) c.a += 1;
  };
  for (const o of oss) {
    const d = decisaoDaOs(o.situacao);
    if (!d || o.valor == null) continue;
    const ap = d === "aprovada";
    b.geral.n += 1;
    if (ap) b.geral.a += 1;
    somar(b.grupo, o.grupo, ap);
    somar(b.grupoFaixa, `${o.grupo}|${faixaDeValor(o.valor)}`, ap);
    if (o.cliente) somar(b.cliente, o.cliente, ap);
  }
  return b;
}

export type Chance = { pct: number; rotulo: "Alta" | "Média" | "Baixa"; base: number };

/** Taxa de aprovação de OS parecidas (máquina, faixa de valor), puxada pelo histórico do cliente. */
export function chanceDeFechar(b: BaseChance, o: { valor: number | null; grupo: string; cliente: string | null }): Chance | null {
  if (b.geral.n === 0) return null;
  const suave = (c: Conta | undefined, pai: number, k: number) => (c ? (c.a + k * pai) / (c.n + k) : pai);
  const geral = b.geral.a / b.geral.n;
  const grupo = suave(b.grupo[o.grupo], geral, 10);
  const gf = b.grupoFaixa[`${o.grupo}|${faixaDeValor(o.valor)}`];
  let taxa = suave(gf, grupo, 10);
  const cli = o.cliente ? b.cliente[o.cliente] : undefined;
  if (cli && cli.n >= 2) taxa = suave(cli, taxa, 5);
  const pct = Math.round(taxa * 100);
  return { pct, rotulo: pct >= 85 ? "Alta" : pct >= 70 ? "Média" : "Baixa", base: (gf?.n ?? 0) + (cli?.n ?? 0) };
}

// ───────────────────────── OS novas do mês (ritmo de entrada) ─────────────────────────
// Esperado por dia = média dos 12 meses completos anteriores por dia de loja aberta
// (segunda a sábado, sem feriados). Selo: 🟢 ≥ 100% do esperado até hoje, 🟡 90-99%, 🔴 < 90%.

export function lojaAberta(dia: string, feriados: ReadonlySet<string>): boolean {
  return paraDia(dia).getUTCDay() !== 0 && !feriados.has(dia.slice(0, 10));
}

function diasAbertos(de: string, ate: string, feriados: ReadonlySet<string>): number {
  let n = 0;
  for (const d = paraDia(de); d.getTime() <= paraDia(ate).getTime(); d.setUTCDate(d.getUTCDate() + 1)) {
    if (lojaAberta(d.toISOString().slice(0, 10), feriados)) n++;
  }
  return n;
}

const mesDe = (dia: string) => dia.slice(0, 7);
function somaMes(aaaamm: string, meses: number): string {
  const [a, m] = aaaamm.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + meses, 1));
  return d.toISOString().slice(0, 7);
}
const ultimoDia = (aaaamm: string) => new Date(Date.UTC(Number(aaaamm.slice(0, 4)), Number(aaaamm.slice(5, 7)), 0)).toISOString().slice(0, 10);

export type MetricaMes = {
  entraram: number; esperadoAteHoje: number; projecao: number; esperadoMes: number; razao: number | null;
  faixa: "verde" | "amarelo" | "vermelho" | "sem"; mediaDia: number | null; mediaMesAnterior: number | null; mediaAno: number | null;
  mediaEsperada: number | null;
};

/** `porDia`: quantas OS entraram em cada dia (aaaa-mm-dd), cobrindo pelo menos os 12 meses anteriores. */
export function metricaDoMes(porDia: ReadonlyMap<string, number>, hoje: string, feriados: ReadonlySet<string>): MetricaMes {
  const mes = mesDe(hoje);
  const soma = (de: string, ate: string) => {
    let s = 0;
    for (const [d, n] of porDia) if (d >= de && d <= ate) s += n;
    return s;
  };
  const media = (de: string, ate: string) => {
    const dias = diasAbertos(de, ate, feriados);
    return dias > 0 ? soma(de, ate) / dias : null;
  };
  const inicioMes = `${mes}-01`;
  const ini12 = `${somaMes(mes, -12)}-01`;
  const fim12 = ultimoDia(somaMes(mes, -1));
  const mediaEsperada = media(ini12, fim12);
  const entraram = soma(inicioMes, hoje);
  const passados = diasAbertos(inicioMes, hoje, feriados);
  const doMes = diasAbertos(inicioMes, ultimoDia(mes), feriados);
  const esperadoAteHoje = mediaEsperada == null ? 0 : Math.round(mediaEsperada * passados);
  const esperadoMes = mediaEsperada == null ? 0 : Math.round(mediaEsperada * doMes);
  const mediaDia = passados > 0 ? entraram / passados : null;
  const razao = esperadoAteHoje > 0 ? entraram / (mediaEsperada! * passados) : null;
  return {
    entraram,
    esperadoAteHoje,
    projecao: mediaDia == null ? entraram : Math.round(mediaDia * doMes),
    esperadoMes,
    razao,
    faixa: razao == null ? "sem" : razao >= 1 ? "verde" : razao >= 0.9 ? "amarelo" : "vermelho",
    mediaDia,
    mediaMesAnterior: media(`${somaMes(mes, -1)}-01`, ultimoDia(somaMes(mes, -1))),
    mediaAno: media(`${hoje.slice(0, 4)}-01-01`, hoje),
    mediaEsperada,
  };
}

// ───────────────────────── Cartões que cada usuário escolhe ─────────────────────────
export const CARTOES_ESCOLHA: { chave: string; rotulo: string }[] = [
  { chave: "atrasadas", rotulo: "Atrasadas" },
  { chave: "em_aberto", rotulo: "Em aberto (a orçar)" },
  { chave: "aguardando_peca", rotulo: "Aguardando peça" },
  { chave: "em_conserto", rotulo: "Em conserto" },
  { chave: "prontas_estadia", rotulo: "Prontas pagando estadia" },
  { chave: "recusadas", rotulo: "Recusadas a devolver" },
  { chave: "hoje", rotulo: "Entraram hoje" },
  { chave: "aprovacao_mes", rotulo: "Aprovação do mês" },
  { chave: "ticket_mes", rotulo: "Ticket médio do mês" },
];
export const CARTOES_PADRAO = ["atrasadas", "em_aberto"];
export function cartoesValidos(v: unknown): string[] {
  const ok = new Set(CARTOES_ESCOLHA.map((c) => c.chave));
  const l = Array.isArray(v) ? v.map(String).filter((c) => ok.has(c)) : [];
  return [l[0] ?? CARTOES_PADRAO[0], l[1] ?? (l[0] === CARTOES_PADRAO[1] ? CARTOES_PADRAO[0] : CARTOES_PADRAO[1])];
}
