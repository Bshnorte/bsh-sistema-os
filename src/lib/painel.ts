// Regras do Painel de OS, visão operacional (pedaço 2; spec v0.3, valores iniciais
// aprovados pelo gestor em 11/12/2026). Só contas: sem banco e sem tela, para testar.
// Uso nos testes: node --experimental-strip-types testes/painel.mts

export type GrupoOp = "receber" | "faturar" | "negociacao" | "orcar" | "recusadas" | "outras";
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
  { chave: "orcada", rotulo: "Orçada", grupo: "negociacao", limite: "orcada", selo: "s-lib", re: /^orcad[ao]s?$|liberad[ao] (para|p\/) negocia/ },
  { chave: "em_aberto", rotulo: "Em aberto", grupo: "orcar", limite: "em_aberto", selo: "s-aberto", re: /^em aberto$/ },
  { chave: "nao_aprovada", rotulo: "Não aprovada", grupo: "recusadas", limite: "nao_aprovada", selo: "s-recus", re: /nao aprovad/ },
  // "remontado" antes de "montar": as duas palavras casam com /montar/.
  { chave: "remontado", rotulo: "Remontado sem conserto", grupo: "recusadas", limite: "remontado", selo: "s-recus", re: /remontad/ },
  { chave: "montar", rotulo: "Montar equipamento", grupo: "recusadas", limite: "nao_aprovada", selo: "s-recus", re: /(montar|consertar) (o )?equipamento/ },
];
const OUTRA = { chave: "outra", rotulo: "Outra situação", grupo: "outras" as GrupoOp, limite: null, selo: "s-aberto", re: /$^/ };

export const GRUPOS_OP: { grupo: GrupoOp; rotulo: string; explica: string }[] = [
  { grupo: "receber", rotulo: "Para receber agora", explica: "Serviço concluído: só falta o cliente retirar e pagar" },
  { grupo: "faturar", rotulo: "Vai faturar", explica: "Aprovadas, em andamento ou aguardando peça/componentes" },
  { grupo: "negociacao", rotulo: "Em negociação", explica: "Orçadas ou aguardando a aprovação do cliente" },
  { grupo: "orcar", rotulo: "A orçar", explica: "Em aberto: a oficina ainda não orçou" },
];

/** OS com total a partir deste valor ficam fora das somas (peças marcadoras de R$ 100 mil etc.). */
export const TETO_VALOR = 20000;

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
