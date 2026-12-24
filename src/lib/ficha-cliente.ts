// Ficha do cliente (visão 360, gestor 09/12/2026): contas feitas a partir das OS.
// Sem dependência de servidor: roda no servidor da página e nos testes.
// Financeiro aqui é só pelas OS do Bling (situação e valores). O financeiro
// real (contas a receber, pagamentos) entra depois.

import { calcularTaxa, classeSituacao } from "./atendimento.ts";

export type OsFicha = {
  bling_id: number;
  numero: string;
  data: string | null;
  data_conclusao: string | null;
  situacao_nome: string | null;
  equipamento: string | null;
  numero_serie: string | null;
  problema: string | null;
  servicos: { nome: string; codigo?: string; quantidade?: number; valor?: number | null }[] | null;
  pecas: { nome: string; codigo?: string; quantidade?: number; valor?: number | null }[] | null;
  total: number | string | null;
};

/**
 * Onde a OS está, para a ficha:
 * - andamento: ainda em análise ou conserto (Em aberto, Orçada, Aguardando aprovação, Aprovada, aguardando peça…)
 * - pronta: consertada, esperando o cliente retirar (serviço concluído)
 * - recusada_loja: recusada e a máquina ainda na loja (Não aprovada, montar equipamento, remontado sem conserto)
 * - concluida: consertada e entregue (Finalizada)
 * - recusada: recusada e já saiu da loja (Finalizada sem conserto) ou desistiu
 * - outra: sucata, vendida, substituída, teste
 */
export type Etapa = "andamento" | "pronta" | "recusada_loja" | "concluida" | "recusada" | "outra";

const sem = (t: string | null | undefined) => (t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function etapaDaOs(situacao: string | null | undefined): Etapa {
  const t = sem(situacao);
  if (/sucata|vendid|usad|substitu|teste|dummy/.test(t)) return "outra";
  if (/finalizada sem con[cs]erto/.test(t)) return "recusada";
  if (/nao aprovad|montar|remontad/.test(t)) return "recusada_loja";
  if (/servico conclu|pronto/.test(t)) return "pronta";
  if (/finaliz|entregue/.test(t)) return "concluida";
  const c = classeSituacao(situacao);
  if (c === "s-recus") return "recusada";
  return "andamento";
}

export const valorDe = (v: number | string | null | undefined) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const arred = (n: number) => Math.round(n * 100) / 100;

/** Mão de obra da OS = soma dos serviços (base da taxa de análise). */
export function maoDeObra(o: OsFicha): number {
  return arred((o.servicos ?? []).reduce((s, i) => s + valorDe(i.valor) * (Number(i.quantidade) > 0 ? Number(i.quantidade) : 1), 0));
}

export const primeiraLinha = (t: string | null | undefined) => (t ?? "").split(/\r?\n/)[0].trim();

function dias(de: string, ate: string): number {
  return Math.max(0, Math.round((Date.parse(ate.slice(0, 10) + "T12:00:00Z") - Date.parse(de.slice(0, 10) + "T12:00:00Z")) / 86_400_000));
}

export type ResumoFicha = {
  total: number;
  aprovadas: number; // consertadas (concluídas + prontas)
  recusadas: number; // recusadas (na loja ou já saíram)
  andamento: number;
  gasto: number; // soma das consertadas
  ticket: number | null;
  primeira: string | null;
  ultima: string | null;
};

export function resumoFicha(lista: OsFicha[], datasSistema: string[] = []): ResumoFicha {
  const r: ResumoFicha = { total: lista.length, aprovadas: 0, recusadas: 0, andamento: 0, gasto: 0, ticket: null, primeira: null, ultima: null };
  const datas: string[] = [...datasSistema.map((d) => d.slice(0, 10))];
  for (const o of lista) {
    const e = etapaDaOs(o.situacao_nome);
    if (e === "concluida" || e === "pronta") { r.aprovadas++; r.gasto += valorDe(o.total); }
    else if (e === "recusada" || e === "recusada_loja") r.recusadas++;
    else if (e === "andamento") r.andamento++;
    if (o.data) datas.push(o.data.slice(0, 10));
  }
  r.total += datasSistema.length;
  r.gasto = arred(r.gasto);
  r.ticket = r.aprovadas ? arred(r.gasto / r.aprovadas) : null;
  datas.sort();
  r.primeira = datas[0] ?? null;
  r.ultima = datas[datas.length - 1] ?? null;
  return r;
}

export type LinhaFinanceira = { os: OsFicha; valor: number; dias: number | null; estadia: number | null; taxa: number | null };
export type Financeiro = {
  andamento: LinhaFinanceira[];
  prontas: LinhaFinanceira[];
  recusadasNaLoja: LinhaFinanceira[];
  totalAndamento: number;
  totalProntas: number;
  totalEstadia: number;
  totalTaxas: number;
};

/** Estadia: R$ 2,00 por dia (regra da loja). Contada aqui desde a conclusão: estimativa. */
export const ESTADIA_POR_DIA = 2;

export function financeiroPelasOs(lista: OsFicha[], hoje: string): Financeiro {
  const f: Financeiro = { andamento: [], prontas: [], recusadasNaLoja: [], totalAndamento: 0, totalProntas: 0, totalEstadia: 0, totalTaxas: 0 };
  for (const o of lista) {
    const e = etapaDaOs(o.situacao_nome);
    if (e === "andamento") {
      f.andamento.push({ os: o, valor: valorDe(o.total), dias: o.data ? dias(o.data, hoje) : null, estadia: null, taxa: null });
      f.totalAndamento += valorDe(o.total);
    } else if (e === "pronta") {
      const d = o.data_conclusao ? dias(o.data_conclusao, hoje) : null;
      const estadia = d !== null ? d * ESTADIA_POR_DIA : null;
      f.prontas.push({ os: o, valor: valorDe(o.total), dias: d, estadia, taxa: null });
      f.totalProntas += valorDe(o.total);
      f.totalEstadia += estadia ?? 0;
    } else if (e === "recusada_loja") {
      const taxa = calcularTaxa(maoDeObra(o));
      f.recusadasNaLoja.push({ os: o, valor: 0, dias: o.data ? dias(o.data, hoje) : null, estadia: null, taxa });
      f.totalTaxas += taxa ?? 0;
    }
  }
  f.totalAndamento = arred(f.totalAndamento);
  f.totalProntas = arred(f.totalProntas);
  return f;
}

export type MaquinaHistorico = { nome: string; os: number; retornos: number; ultima: string | null; numeros: string[] };

const compacto = (t: string) => t.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();

/**
 * Máquinas do cliente pelo histórico de OS (1ª linha do equipamento, sem espaços).
 * Retorno = OS aberta até 90 dias depois da conclusão da OS anterior da mesma máquina.
 */
export function maquinasDoHistorico(lista: OsFicha[]): MaquinaHistorico[] {
  const grupos = new Map<string, OsFicha[]>();
  for (const o of lista) {
    const nome = primeiraLinha(o.equipamento);
    const chave = compacto(nome) || "SEMNOME";
    grupos.set(chave, [...(grupos.get(chave) ?? []), o]);
  }
  const r: MaquinaHistorico[] = [];
  for (const os of grupos.values()) {
    const ordem = [...os].sort((a, b) => String(a.data ?? "").localeCompare(String(b.data ?? "")));
    let retornos = 0;
    for (let i = 1; i < ordem.length; i++) {
      const ant = ordem[i - 1].data_conclusao;
      const at = ordem[i].data;
      if (ant && at && dias(ant, at) <= 90 && at >= ant.slice(0, 10)) retornos++;
    }
    r.push({
      nome: primeiraLinha(ordem[ordem.length - 1].equipamento) || "(sem descrição)",
      os: ordem.length,
      retornos,
      ultima: ordem[ordem.length - 1].data,
      numeros: ordem.map((o) => o.numero).reverse(),
    });
  }
  return r.sort((a, b) => b.os - a.os || String(b.ultima ?? "").localeCompare(String(a.ultima ?? "")));
}
