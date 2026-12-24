// Regras do histórico do cliente (OS lidas do Bling), usadas na tela de Atendimento.
// Sem dependência de servidor: roda no navegador e nos testes.

import { classeSituacao, fimGarantia } from "./atendimento.ts";

export type OsHistorico = {
  bling_id: number;
  numero: string;
  data: string | null;
  data_conclusao: string | null;
  situacao_nome: string | null;
  equipamento: string | null;
  numero_serie: string | null;
  problema: string | null;
  observacoes_servico?: string | null;
  servicos?: { nome: string; codigo?: string; quantidade?: number; valor?: number | null }[];
  pecas?: { nome: string; codigo?: string; quantidade?: number; valor?: number | null }[];
  total: number | string | null;
};

export type Grupo = "aprovada" | "recusada" | "andamento";

/**
 * Como cada situação do Bling conta no resumo (para o gestor conferir):
 * - aprovada: Aprovada, Finalizada, Entregue, Concluída, Pronto
 * - recusada também: Não aprovada, Montar equipamento (remontar a recusada, gestor 09/12)
 * - recusada: Recusado, Desistiu, Cancelada, Rascunho descartado, Finalizada sem conserto
 * - em processo: o resto (Em aberto, Orçada, Aguardando aprovação, Liberado para negociação…)
 */
export function grupoSituacao(nome: string | null | undefined): Grupo {
  const c = classeSituacao(nome);
  if (c === "s-aprov" || c === "s-final") return "aprovada";
  if (c === "s-recus") return "recusada";
  return "andamento";
}

export type Resumo = { aprovadas: number; recusadas: number; andamento: number; gasto: number };

/** Valor gasto = soma do total das OS aprovadas/finalizadas. */
export function resumoFinanceiro(lista: OsHistorico[]): Resumo {
  const r: Resumo = { aprovadas: 0, recusadas: 0, andamento: 0, gasto: 0 };
  for (const o of lista) {
    const g = grupoSituacao(o.situacao_nome);
    if (g === "aprovada") {
      r.aprovadas++;
      r.gasto += Number(o.total ?? 0) || 0;
    } else if (g === "recusada") r.recusadas++;
    else r.andamento++;
  }
  r.gasto = Math.round(r.gasto * 100) / 100;
  return r;
}

const compacto = (t: string) => t.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();

/** Tensão escrita no texto do equipamento do Bling ("GWS 26-180 220V", "furadeira - 110v"). */
export function tensaoDoTexto(texto: string | null | undefined): string | null {
  const t = (texto ?? "").toLowerCase();
  if (/bivolt/.test(t)) return "bivolt";
  if (/(^|[^0-9])(110|127)\s*v?\b/.test(t)) return "127v";
  if (/(^|[^0-9])220\s*v?\b/.test(t)) return "220v";
  if (/bateria|\b(12|14,4|14\.4|18|36|40)\s*v\b/.test(t)) return "bateria";
  return null;
}

/** Mesmo modelo (sem espaço/traço) e mesma tensão. Tensão que o Bling não diz não impede. */
export function mesmaMaquina(o: OsHistorico, modelo: string, tensao: string): boolean {
  const m = compacto(modelo);
  if (m.length < 3) return false;
  const alvo = compacto(`${o.equipamento ?? ""} ${o.numero_serie ?? ""}`);
  if (!alvo.includes(m)) return false;
  const t = tensaoDoTexto(o.equipamento);
  return !t || !tensao || tensao === "outra" || t === tensao.toLowerCase();
}

/** Garantia de serviço: 90 dias contados da conclusão (decisão do gestor). */
export function dentroDaGarantia(dataConclusao: string | null | undefined, hoje: string, dias = 90): boolean | null {
  if (!dataConclusao) return null;
  const fim = new Date(dataConclusao.slice(0, 10) + "T12:00:00");
  fim.setDate(fim.getDate() + dias);
  return hoje <= fim.toISOString().slice(0, 10);
}

/** Qual garantia foi escolhida na entrada e os dados que ela pede. */
export type CasoGarantia =
  | { tipo: "loja"; /** Série da máquina na tela. */ serie: string }
  | { tipo: "fabrica"; fabricante: string; linha: string; dataNota: string; serie: string };

export type Avaliacao = { estado: "dentro" | "fora" | "sem-dado"; motivo: string };

const dataBR = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "UTC" });

/**
 * Prazo de garantia de uma máquina do histórico, pelo caso escolhido:
 * - loja: 90 dias da conclusão do serviço (data de conclusão da OS no Bling). Só confirma com a
 *   mesma série: modelo igual pode ser outra máquina do cliente (gestor, 24/12);
 * - fábrica: pela data da nota fiscal (Makita 1 ano; Bosch 1 ano profissional, 2 industrial).
 *   A nota digitada na entrada só vale para a OS antiga da MESMA unidade (mesma série);
 *   para outra unidade o sistema não tem a nota, então não confirma.
 * Sem dado, nunca diz "dentro": devolve "sem-dado" com o motivo.
 */
export function avaliarGarantia(o: OsHistorico, caso: CasoGarantia, hoje: string): Avaliacao {
  if (caso.tipo === "loja") {
    if (!o.data_conclusao) return { estado: "sem-dado", motivo: "sem data de conclusão no Bling: confira" };
    const fim = new Date(o.data_conclusao.slice(0, 10) + "T12:00:00Z");
    fim.setUTCDate(fim.getUTCDate() + 90);
    const dentro = hoje <= fim.toISOString().slice(0, 10);
    const minha = compacto(caso.serie);
    if (dentro && (minha.length < 4 || minha !== compacto(o.numero_serie ?? ""))) {
      return { estado: "sem-dado", motivo: `mesmo modelo, no prazo até ${dataBR(fim)}: confira se é a mesma máquina` };
    }
    return { estado: dentro ? "dentro" : "fora", motivo: `garantia da loja ${dentro ? "até" : "venceu em"} ${dataBR(fim)} (90 dias da conclusão)` };
  }
  const nome = caso.fabricante === "makita" ? "Makita" : "Bosch";
  const serie = compacto(caso.serie);
  if (serie.length < 3 || serie !== compacto(o.numero_serie ?? "")) {
    return { estado: "sem-dado", motivo: `garantia ${nome}: sem nota fiscal desta máquina (série diferente ou não informada)` };
  }
  if (!caso.dataNota) return { estado: "sem-dado", motivo: `garantia ${nome}: mesma série; falta a data da nota fiscal na entrada` };
  if (caso.fabricante === "bosch" && !caso.linha) return { estado: "sem-dado", motivo: "garantia Bosch: mesma série; escolha a linha (industrial ou profissional)" };
  const fim = fimGarantia(caso.fabricante, caso.linha, caso.dataNota);
  if (!fim) return { estado: "sem-dado", motivo: `garantia ${nome}: data da nota inválida` };
  const dentro = hoje <= fim.toISOString().slice(0, 10);
  return { estado: dentro ? "dentro" : "fora", motivo: `garantia ${nome} ${dentro ? "até" : "venceu em"} ${dataBR(fim)} (pela nota fiscal)` };
}
