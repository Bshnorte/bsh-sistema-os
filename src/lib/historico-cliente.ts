// Regras do histórico do cliente (OS lidas do Bling), usadas na tela de Atendimento.
// Sem dependência de servidor: roda no navegador e nos testes.

import { classeSituacao } from "./atendimento";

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
 * - aprovada: Aprovada, Montar equipamento, Finalizada, Entregue, Concluída, Pronto
 * - recusada: Recusado, Desistiu, Cancelada, Rascunho descartado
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
