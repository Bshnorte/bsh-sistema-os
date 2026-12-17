// Página Gerência, pedaço 1 (proposta "IA gerencial e Página Gerência" v0.1, aprovada pelo
// gestor em 17/12/2026). Só contas, sem banco e sem tela, para testar.
// Uso nos testes: node --experimental-strip-types testes/gerencia.mts
//
// O fluxo final aprovado é o MAPA: cada OS anda estação por estação. As regras aqui
// só leem e apontam; nada muda no Bling e nenhuma mensagem é enviada.

import { semAcento, lojaAberta, diaManaus, type Faixa } from "./painel.ts";

export type ChaveEstacao =
  | "entrada" | "orcamento" | "consultor" | "negociacao" | "pecas" | "oficina" | "pronta" | "sem_conserto" | "saida";

export type Estacao = {
  chave: ChaveEstacao;
  numero: number;
  rotulo: string;
  dono: string;
  prazo: string;
  /** Situações do Bling (nome sem acento, minúsculo) que pertencem à estação. */
  re: RegExp;
  /** Para onde a OS pode ir a partir daqui (ficar na mesma estação é sempre permitido). */
  proximas: ChaveEstacao[];
};

/** Mapa v1 (17/12/2026). Só o gestor muda o mapa; cada mudança é uma versão nova. */
export const MAPA_VERSAO = "v1 · 17/12/2026";
export const ESTACOES: Estacao[] = [
  { chave: "entrada", numero: 1, rotulo: "Entrada", dono: "Técnico", prazo: "1 dia útil para orçar", re: /^em aberto$/, proximas: ["orcamento"] },
  { chave: "orcamento", numero: 2, rotulo: "Orçamento", dono: "Técnico", prazo: "revisão da IA e segue ao consultor", re: /^orcad[ao]s?$/, proximas: ["consultor"] },
  {
    chave: "consultor", numero: 3, rotulo: "Consultor", dono: "Consultor técnico", prazo: "mesmo dia útil",
    re: /^aguardando consultor$/, proximas: ["negociacao", "pecas", "sem_conserto", "oficina", "orcamento"],
  },
  {
    chave: "negociacao", numero: 4, rotulo: "Negociação", dono: "Vendedor / consultor", prazo: "Pix 24 h; e-mail a cada 3 dias",
    re: /liberad[ao] (para|p\/) negocia|aguardando aprovac/, proximas: ["pecas", "sem_conserto"],
  },
  {
    chave: "pecas", numero: 5, rotulo: "Peças", dono: "PCP", prazo: "4 dias úteis da aprovação; componentes até 7 dias",
    re: /^aprovad[ao]s?$|picking|aguardando (componente|peca|fabricante)/, proximas: ["oficina", "sem_conserto"],
  },
  {
    chave: "oficina", numero: 6, rotulo: "Oficina", dono: "Técnico", prazo: "4 dias úteis da aprovação",
    re: /consertar (o )?equipamento|em andamento/, proximas: ["pronta", "pecas"],
  },
  { chave: "pronta", numero: 7, rotulo: "Pronta", dono: "Consultor / atendente", prazo: "data combinada; estadia após 7 dias", re: /servico conclu/, proximas: ["saida"] },
  {
    chave: "sem_conserto", numero: 8, rotulo: "Sem conserto", dono: "Consultor", prazo: "aviso de abandono aos 30 dias",
    re: /nao aprovad|montar (o )?equipamento|remontad/, proximas: ["saida"],
  },
  { chave: "saida", numero: 9, rotulo: "Saída", dono: "Gestor", prazo: "—", re: /^finalizad[ao]s?$|sem con[cs]erto|^sucata$/, proximas: [] },
];

const normal = (t: string | null | undefined) => semAcento(String(t ?? "")).toLowerCase().replace(/\s+/g, " ").trim();

/** Estação da situação do Bling; null = situação fora do mapa (teste, DUMMY, outras). */
export function estacaoDe(situacao: string | null | undefined): Estacao | null {
  const t = normal(situacao);
  if (!t) return null;
  return ESTACOES.find((e) => e.re.test(t)) ?? null;
}

export function estacao(chave: ChaveEstacao): Estacao {
  return ESTACOES.find((e) => e.chave === chave)!;
}

// ───────────────────────── Fora do mapa ─────────────────────────

/** Alertas do mapa só para OS que entraram a partir desta data (gestor, 17/12/2026). */
export const ALERTAS_DESDE = "2026-12-14";
/** Caminhos entre estações só são conferidos a partir daqui (estação Consultor nasceu em 17/12/2026). */
export const CAMINHOS_DESDE = "2026-12-17";
/** Aguardando componentes: cobra o PCP depois destes dias corridos, mesmo sem data combinada. */
export const COMPONENTES_DIAS = 7;

export type TipoDesvio = "pulou" | "voltou" | "fora" | "prazo" | "data_cliente" | "registro";
export type Desvio = { tipo: TipoDesvio; texto: string };

export const ROTULO_DESVIO: Record<TipoDesvio, string> = {
  pulou: "Pulou estação",
  voltou: "Caminho não permitido",
  fora: "Situação fora do mapa",
  prazo: "Parada além do prazo",
  data_cliente: "Data do cliente",
  registro: "Faltou registro",
};

export type MudancaMapa = { situacao_nome: string | null; visto_em: string; origem: "inicio_registro" | "nova" | "mudanca" };

const nDias = (n: number | null) => `${n ?? 0} ${n === 1 ? "dia" : "dias"}`;
const dataBr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * Desvios do mapa de uma OS aberta.
 * - pulou/voltou: mudanças vistas a partir de CAMINHOS_DESDE que o mapa não permite;
 * - fora: está numa situação que não pertence a nenhuma estação;
 * - prazo: faixa vermelha do Painel, ou Aguardando componentes há 7 dias ou mais;
 * - data_cliente: data combinada (Data prevista do Bling) já passou e a máquina ainda não está pronta;
 * - registro: pronta (concluída a partir de CAMINHOS_DESDE) sem a linha "PAGAMENTO:" nas Observações internas.
 */
export function desviosDaOs(
  os: {
    situacao: string | null; data: string | null; data_prevista: string | null; data_conclusao: string | null;
    obs: string | null; dias: number | null; faixa: Faixa;
  },
  historico: MudancaMapa[],
  hoje: string,
): Desvio[] {
  if (!os.data || os.data.slice(0, 10) < ALERTAS_DESDE) return [];
  const r: Desvio[] = [];
  const agora = estacaoDe(os.situacao);

  // Caminhos: compara cada mudança com a situação anterior.
  for (let i = 1; i < historico.length; i++) {
    const h = historico[i];
    if (h.origem !== "mudanca" || h.visto_em.slice(0, 10) < CAMINHOS_DESDE) continue;
    const de = estacaoDe(historico[i - 1].situacao_nome);
    const para = estacaoDe(h.situacao_nome);
    if (!de || !para || de.chave === para.chave || de.proximas.includes(para.chave)) continue;
    const pulou = para.numero > de.numero;
    r.push({
      tipo: pulou ? "pulou" : "voltou",
      texto: `${pulou ? "Pulou" : "Foi"} de ${de.rotulo} (${historico[i - 1].situacao_nome}) para ${para.rotulo} (${h.situacao_nome}) em ${dataBr(h.visto_em.slice(0, 10))}`,
    });
  }

  if (!agora) {
    r.push({ tipo: "fora", texto: `Situação "${os.situacao ?? "—"}" não faz parte do mapa` });
    return r;
  }

  const componentes = /componente/.test(normal(os.situacao));
  if (componentes && (os.dias ?? 0) >= COMPONENTES_DIAS) {
    r.push({ tipo: "prazo", texto: `Esperando componentes há ${nDias(os.dias)} (limite ${COMPONENTES_DIAS})` });
  } else if (os.faixa === "vermelho" && agora.chave !== "sem_conserto") {
    r.push({ tipo: "prazo", texto: `Parada há ${nDias(os.dias)} em ${agora.rotulo} (prazo: ${agora.prazo})` });
  }

  const prevista = os.data_prevista && !os.data_prevista.startsWith("0000") ? os.data_prevista.slice(0, 10) : null;
  if (prevista && prevista < hoje && (agora.chave === "pecas" || agora.chave === "oficina")) {
    r.push({ tipo: "data_cliente", texto: `Passou da data combinada (${dataBr(prevista)}) e ainda não está pronta` });
  }

  const conclusao = os.data_conclusao && !os.data_conclusao.startsWith("0000") ? os.data_conclusao.slice(0, 10) : null;
  if (agora.chave === "pronta" && conclusao && conclusao >= CAMINHOS_DESDE && !/pagamento\s*:/.test(normal(os.obs))) {
    r.push({ tipo: "registro", texto: "Pronta sem a linha PAGAMENTO: nas Observações internas" });
  }
  return r;
}

// ───────────────────────── Metas do mês ─────────────────────────

export type Metas = {
  /** Máquinas que entram (todas orçadas) por mês. */
  entrada: number;
  /** Fração das orçadas que é aprovada (0,9 = 90%). */
  aprovacao: number;
  /** Ticket médio da OS aprovada, em R$. */
  ticket: number;
  /** Das não aprovadas: fração devolvida ao cliente (paga taxa de análise). */
  devolvidas: number;
  /** Das não aprovadas: fração que vira repositório (doadora do Hunter). */
  repositorio: number;
};

/** Metas ditas pelo gestor em 17/12/2026. */
export const METAS_INICIAIS: Metas = { entrada: 300, aprovacao: 0.9, ticket: 350, devolvidas: 0.9, repositorio: 0.1 };

const fracao = (v: unknown, padrao: number) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return padrao;
  return n > 1 ? Math.min(1, n / 100) : n;
};
const positivo = (v: unknown, padrao: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : padrao;
};

export function lerMetas(valor: unknown): Metas {
  const v = (valor && typeof valor === "object" ? valor : {}) as Partial<Record<keyof Metas, unknown>>;
  return {
    entrada: Math.round(positivo(v.entrada, METAS_INICIAIS.entrada)),
    aprovacao: fracao(v.aprovacao, METAS_INICIAIS.aprovacao),
    ticket: positivo(v.ticket, METAS_INICIAIS.ticket),
    devolvidas: fracao(v.devolvidas, METAS_INICIAIS.devolvidas),
    repositorio: fracao(v.repositorio, METAS_INICIAIS.repositorio),
  };
}

/** Meta de faturamento das OS aprovadas no mês: entrada × aprovação × ticket. */
export const metaFaturamento = (m: Metas) => Math.round(m.entrada * m.aprovacao * m.ticket);

function diasAbertos(de: string, ate: string, feriados: ReadonlySet<string>): number {
  let n = 0;
  for (const d = new Date(`${de}T12:00:00Z`); d.toISOString().slice(0, 10) <= ate; d.setUTCDate(d.getUTCDate() + 1)) {
    if (lojaAberta(d.toISOString().slice(0, 10), feriados)) n++;
  }
  return n;
}

export type Ritmo = { realizado: number; meta: number; esperadoAteHoje: number; projecao: number; razao: number | null; faixa: "verde" | "amarelo" | "vermelho" | "sem" };

/**
 * Realizado do mês contra a meta, pelo ritmo de dias de loja aberta (segunda a sábado,
 * sem feriados): esperado até hoje, projeção do mês e selo 🟢 ≥100% / 🟡 90-99% / 🔴 <90%.
 */
export function ritmoDaMeta(realizado: number, meta: number, hoje: string, feriados: ReadonlySet<string>): Ritmo {
  const inicio = `${hoje.slice(0, 7)}-01`;
  const fim = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const passados = diasAbertos(inicio, hoje, feriados);
  const doMes = diasAbertos(inicio, fim, feriados);
  const esperado = doMes > 0 ? (meta * passados) / doMes : 0;
  const razao = esperado > 0 ? realizado / esperado : null;
  return {
    realizado,
    meta,
    esperadoAteHoje: Math.round(esperado),
    projecao: passados > 0 ? Math.round((realizado / passados) * doMes) : realizado,
    razao,
    faixa: razao == null ? "sem" : razao >= 1 ? "verde" : razao >= 0.9 ? "amarelo" : "vermelho",
  };
}

/** Destino das não aprovadas: devolvida (saiu sem conserto), repositório (sucata) ou ainda na loja. */
export function destinoRecusada(situacao: string | null | undefined): "devolvida" | "repositorio" | "na_loja" | null {
  const t = normal(situacao);
  if (/sem con[cs]erto/.test(t) && /finalizad/.test(t)) return "devolvida";
  if (/^sucata$/.test(t)) return "repositorio";
  if (/nao aprovad|montar (o )?equipamento|remontad/.test(t)) return "na_loja";
  return null;
}

/** Mediana de uma lista de números (null se vazia). */
export function mediana(v: number[]): number | null {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ───────────────────── Central Gerencial: G1 Onde estamos (17/12/2026) ─────────────────────
// Decisão do gestor (17/12/2026): para a meta do mês, a OS conta no MÊS EM QUE FOI APROVADA.
// O Bling não informa a data da aprovação; o sistema grava cada mudança de situação desde
// 11/12/2026 (os_bling_situacoes). Antes disso só a data de entrada (safra) é conhecida.

/** Estações que já são "aprovado": Peças, Oficina e Pronta (a Saída aprovada é "Finalizada"). */
const ESTACOES_APROVADAS: ReadonlySet<ChaveEstacao> = new Set(["pecas", "oficina", "pronta"]);

/** A situação já é de OS aprovada (Peças, Oficina, Pronta ou Finalizada com conserto)? */
export function situacaoAprovada(situacao: string | null | undefined): boolean {
  const e = estacaoDe(situacao)?.chave;
  if (e && ESTACOES_APROVADAS.has(e)) return true;
  return /^finalizad[ao]s?$/.test(normal(situacao));
}

/** Situação de quem não foi consertado (não aprovada, remontar, sem conserto, sucata). */
export function situacaoSemConserto(situacao: string | null | undefined): boolean {
  const t = normal(situacao);
  return estacaoDe(t)?.chave === "sem_conserto" || /sem con[cs]erto|^sucata$/.test(t);
}

export type RegistroSituacao = {
  bling_id: number;
  situacao_nome: string | null;
  situacao_anterior_nome: string | null;
  visto_em: string;
  origem: "inicio_registro" | "nova" | "mudanca";
};

export type AprovacaoNoMes = { bling_id: number; dia: string; estimada: boolean };

/**
 * OS aprovadas no mês, pelo histórico de situações:
 * - mudança para situação aprovada vinda de situação NÃO aprovada (vale a 1ª no mês);
 * - OS que já nasceu aprovada na cópia ("nova");
 * - início do registro (11/12/2026) já aprovada, para OS que ENTRARAM no próprio mês
 *   (aprovada entre a entrada e o início do registro, data exata desconhecida: estimada).
 * entradas = data de entrada de cada OS (para a regra do início do registro).
 */
export function aprovacoesNoMes(
  registros: RegistroSituacao[], inicioMes: string, hoje: string, entradas: ReadonlyMap<number, string | null>,
): AprovacaoNoMes[] {
  const vistas = new Map<number, AprovacaoNoMes>();
  const ordenados = [...registros].sort((a, b) => a.visto_em.localeCompare(b.visto_em));
  for (const r of ordenados) {
    if (vistas.has(r.bling_id)) continue;
    const dia = diaManaus(r.visto_em);
    if (dia < inicioMes || dia > hoje || !situacaoAprovada(r.situacao_nome)) continue;
    if (r.origem === "mudanca" && situacaoAprovada(r.situacao_anterior_nome)) continue;
    if (r.origem === "inicio_registro") {
      const entrada = entradas.get(r.bling_id);
      if (!entrada || entrada.slice(0, 10) < inicioMes) continue;
      vistas.set(r.bling_id, { bling_id: r.bling_id, dia: entrada.slice(0, 10), estimada: true });
      continue;
    }
    vistas.set(r.bling_id, { bling_id: r.bling_id, dia, estimada: false });
  }
  return [...vistas.values()];
}

export type Alavanca = { real: number | null; ritmo: number; razao: number | null };
export type ParteCascata = { chave: "sem_decisao" | "entradas" | "aprovacao" | "ticket" | "outros_meses"; rotulo: string; valor: number; detalhe: string };
export type Cascata = { diferenca: number; partes: ParteCascata[] };

/**
 * Quebra a diferença entre o ritmo esperado hoje e o aprovado no mês em partes que somam
 * exatamente a diferença (troca uma alavanca por vez, as outras ficam como estão):
 *   ritmo hoje = entradas esperadas × aprovação meta × ticket meta
 *   1 Entradas:          (esperadas − entraram) × aprovação meta × ticket meta
 *   2 Sem decisão ainda: (entraram − decididas) × aprovação meta × ticket meta
 *   3 Aprovação:         decididas × (aprovação meta − real) × ticket meta
 *   4 Ticket:            aprovadas × (ticket meta − real)
 *   5 Outros meses:      aprovadas da safra do mês − aprovado no mês (OS que entraram antes e foram aprovadas agora)
 * Positivo = falta (atrapalhou); negativo = ajudou.
 */
export function cascataDaDiferenca(x: {
  entradasEsperadas: number; entraram: number; decididas: number; aprovadasSafra: number; valorSafra: number;
  aprovadoNoMes: number; metas: Pick<Metas, "aprovacao" | "ticket">;
}): Cascata {
  const { aprovacao: am, ticket: tm } = x.metas;
  const v0 = x.entradasEsperadas * am * tm;
  const v1 = x.entraram * am * tm;
  const v2 = x.decididas * am * tm;
  const v3 = x.aprovadasSafra * tm;
  const v4 = x.valorSafra;
  const real = x.decididas ? x.aprovadasSafra / x.decididas : null;
  const ticket = x.aprovadasSafra ? x.valorSafra / x.aprovadasSafra : null;
  const n = (v: number) => Math.round(v).toLocaleString("pt-BR");
  const partes: ParteCascata[] = [
    { chave: "sem_decisao", rotulo: "Sem decisão ainda", valor: v1 - v2, detalhe: `${n(x.entraram - x.decididas)} OS do mês esperando o cliente decidir` },
    { chave: "entradas", rotulo: "Entradas", valor: v0 - v1, detalhe: `${n(x.entraram)} de ${n(x.entradasEsperadas)} esperadas até hoje` },
    { chave: "aprovacao", rotulo: "Aprovação", valor: v2 - v3, detalhe: real == null ? "nenhuma OS do mês decidida" : `${Math.round(real * 100)}% de ${Math.round(am * 100)}% nas decididas` },
    { chave: "ticket", rotulo: "Ticket médio", valor: v3 - v4, detalhe: ticket == null ? "sem aprovadas do mês" : `R$ ${n(ticket)} de R$ ${n(tm)} por OS` },
    { chave: "outros_meses", rotulo: "Entradas de outros meses", valor: v4 - x.aprovadoNoMes, detalhe: "aprovadas agora, mas que entraram antes" },
  ];
  return { diferenca: v0 - x.aprovadoNoMes, partes: partes.map((p) => ({ ...p, valor: Math.round(p.valor) })) };
}

// ───────────────────── Central Gerencial: G2 Onde o dinheiro está preso ─────────────────────

/** Gargalo da semana: entraram pelo menos este número de OS a mais do que saíram. */
export const GARGALO_SALDO = 6;
/** Passivo antigo: OS aberta no caminho aprovado (Peças, Oficina, Pronta) há mais de N dias. */
export const PASSIVO_DIAS = 90;

export type FluxoEstacao = { entrou: number; saiu: number };

/**
 * Entradas e saídas de cada estação num período, pelas mudanças de situação gravadas
 * (só mudanças entre estações diferentes; ficar na mesma estação não conta).
 */
export function fluxoDasEstacoes(registros: RegistroSituacao[], desde: string, ate: string): Map<ChaveEstacao, FluxoEstacao> {
  const f = new Map<ChaveEstacao, FluxoEstacao>(ESTACOES.map((e) => [e.chave, { entrou: 0, saiu: 0 }]));
  for (const r of registros) {
    if (r.origem === "inicio_registro") continue;
    const dia = diaManaus(r.visto_em);
    if (dia < desde || dia > ate) continue;
    const para = estacaoDe(r.situacao_nome)?.chave ?? null;
    const de = r.origem === "mudanca" ? estacaoDe(r.situacao_anterior_nome)?.chave ?? null : null;
    if (para && para === de) continue;
    if (para) f.get(para)!.entrou++;
    if (de) f.get(de)!.saiu++;
  }
  return f;
}

/** Passivo antigo: aberta no caminho aprovado e entrou há mais de PASSIVO_DIAS dias. */
export function ehPassivo(o: { estacao: ChaveEstacao | null; data: string | null }, hoje: string): boolean {
  if (!o.estacao || !ESTACOES_APROVADAS.has(o.estacao) || !o.data) return false;
  const limite = new Date(`${hoje}T12:00:00Z`);
  limite.setUTCDate(limite.getUTCDate() - PASSIVO_DIAS);
  return o.data.slice(0, 10) < limite.toISOString().slice(0, 10);
}
