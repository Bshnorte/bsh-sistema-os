// Botão "Máquinas anteriores" no Atendimento (gestor, 24/12/2026): relação das máquinas do cliente, sem
// presumir que modelo igual é a mesma máquina (o cliente pode ter várias). Só a série ou o próprio
// cadastro provam que é a mesma; o resto aparece uma a uma, com a data, para o atendente decidir.
// Funções puras: valem no navegador e nos testes (testes/maquinas-ja-trouxe.mts).

import { chaveBusca } from "./busca-maquina.ts";
import { etapaDaOs } from "./ficha-cliente.ts";
import { familiaModelo } from "./hunter.ts";
import { tensaoDoTexto } from "./historico-cliente.ts";

export type MaquinaTrazida = {
  id: string;
  marca: string;
  modelo: string;
  tensao?: string | null;
  numero_serie: string | null;
  sem_serie: boolean;
  criado_em?: string | null;
};

/** OS do sistema de uma máquina do cliente. */
export type EntradaDaMaquina = { maquina_id: string; situacao: string; criado_em: string; bling_os_id: number | string | null };

/** OS do Bling concluída nos últimos 90 dias. */
export type OsConcluida = {
  bling_id: number | string;
  numero: string;
  data_conclusao: string | null;
  situacao_nome: string | null;
  numero_serie: string | null;
};

/** Garantia do serviço confirmada: a OS é desta máquina (pelo cadastro ou pela série). */
export type GarantiaServico = { /** Último dia (aaaa-mm-dd): 90 dias da conclusão. */ ate: string; numero: string };

/** Uma máquina que se sabe ser a mesma: um cadastro, ou cadastros com a mesma série. */
export type Unidade<M> = {
  /** O cadastro trazido por último. */
  maquina: M;
  ids: string[];
  /** Dia de Manaus e OS do Bling (id) de cada vez que entrou, da última para a primeira. */
  entradas: { data: string; blingId: string }[];
  /** Série que identifica a máquina, já normalizada; vazia quando não há. */
  serie: string;
  garantia: GarantiaServico | null;
};

/** Clique numa máquina anterior: o histórico da esquerda destaca as OS dela. */
export const EVENTO_VER_MAQUINA = "bsh:ver-maquina";
export type VerMaquina = { id: string; nome: string; osBling: string[]; serie: string };

export const DIAS_GARANTIA_SERVICO = 90;

/** Soma dias corridos a uma data aaaa-mm-dd. */
export function somarDias(iso: string, dias: number): string {
  const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

const tensaoDa = (m: MaquinaTrazida) => {
  const t = (m.tensao ?? "").trim().toLowerCase();
  return t && t !== "outra" ? t : tensaoDoTexto(m.modelo) ?? "";
};
/** Série que identifica a máquina: "0000", "xxxx" e pedaços curtos não provam nada. */
function serieValida(texto: string | null | undefined): string {
  const s = chaveBusca(texto);
  return s.length >= 4 && !/^(.)\1+$/.test(s) && !/^SEM(SERIE|NUMERO)?$/.test(s) ? s : "";
}
const serieDa = (m: MaquinaTrazida) => (m.sem_serie ? "" : serieValida(m.numero_serie));
const diaManaus = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Manaus" }) : "");

/** A OS do histórico é desta máquina? Só pela ligação com o sistema ou pela mesma série, nunca pelo modelo. */
export const osDaMaquina = (o: { bling_id: number | string; numero_serie: string | null }, v: VerMaquina) =>
  v.osBling.includes(String(o.bling_id)) || (v.serie !== "" && serieValida(o.numero_serie) === v.serie);

/** As máquinas do cliente, da trazida por último para a mais antiga. */
export function unidadesTrazidas<M extends MaquinaTrazida>(
  maquinas: M[], entradas: EntradaDaMaquina[], concluidas: OsConcluida[], hoje: string,
): Unidade<M>[] {
  const valem = entradas.filter((e) => !/rascunho|descartado/.test(e.situacao));

  const porMaquina = new Map<string, M[]>();
  for (const m of maquinas) {
    const serie = serieDa(m);
    const chave = serie ? [chaveBusca(m.marca), familiaModelo(m.modelo), tensaoDa(m), serie].join("|") : `id:${m.id}`;
    porMaquina.set(chave, [...(porMaquina.get(chave) ?? []), m]);
  }
  const unidades = [...porMaquina.values()].map((grupo) => {
    const vindas = grupo.flatMap((m) => {
      const dela = valem.filter((e) => e.maquina_id === m.id).map((e) => ({ quando: e.criado_em, blingId: String(e.bling_os_id ?? ""), m }));
      return dela.length ? dela : [{ quando: m.criado_em ?? "", blingId: "", m }];
    }).sort((a, b) => b.quando.localeCompare(a.quando));
    const unidade: Unidade<M> = {
      maquina: vindas[0].m, ids: grupo.map((m) => m.id), serie: serieDa(vindas[0].m), garantia: null,
      entradas: vindas.map((v) => ({ data: diaManaus(v.quando), blingId: v.blingId })),
    };
    return { unidade, ultima: vindas[0].quando };
  }).sort((a, b) => b.ultima.localeCompare(a.ultima)).map((x) => x.unidade);

  for (const o of concluidas) {
    const etapa = etapaDaOs(o.situacao_nome);
    if (!o.data_conclusao || (etapa !== "concluida" && etapa !== "pronta")) continue;
    const ate = somarDias(o.data_conclusao, DIAS_GARANTIA_SERVICO);
    if (ate < hoje) continue;
    const serie = serieValida(o.numero_serie);
    const dona = unidades.find((u) => u.entradas.some((e) => e.blingId === String(o.bling_id)))
      ?? unidades.find((u) => serie !== "" && u.serie === serie);
    if (dona && (!dona.garantia || ate > dona.garantia.ate)) dona.garantia = { ate, numero: o.numero };
  }
  return unidades;
}
