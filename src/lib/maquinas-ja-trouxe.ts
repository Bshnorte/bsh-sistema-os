// "Máquinas que já trouxe" no Atendimento (gestor, 24/12/2026): lista recolhida, sem presumir que
// modelo igual é a mesma máquina (o cliente pode ter várias). Só a série ou o próprio cadastro
// da máquina provam que é a mesma; o resto aparece por entrada, com data e OS, para o atendente decidir.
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
export type EntradaDaMaquina = { maquina_id: string; situacao: string; criado_em: string; bling_os_id: number | string | null; bling_numero?: string | null; codigo?: string | null };

/** OS do Bling concluída nos últimos 90 dias. */
export type OsConcluida = {
  bling_id: number | string;
  numero: string;
  data_conclusao: string | null;
  situacao_nome: string | null;
  equipamento: string | null;
  numero_serie: string | null;
};

/** Garantia do serviço confirmada: a OS é desta máquina (pelo cadastro ou pela série). */
export type GarantiaServico = { /** Último dia (aaaa-mm-dd): 90 dias da conclusão. */ ate: string; numero: string };
/** OS recente do mesmo modelo, sem prova de ser a mesma máquina. */
export type OsParecida = { numero: string; conclusao: string };

/** Uma máquina que se sabe ser a mesma: um cadastro, ou cadastros com a mesma série. */
export type Unidade<M> = {
  maquina: M; ids: string[]; vezes: number; ultima: string;
  /** Datas (dia de Manaus) e OS de cada vez que entrou, da última para a primeira. */
  entradas: { data: string; os: string }[];
  garantia: GarantiaServico | null; parecida: OsParecida | null;
};
/** Linha da lista: uma máquina certa ou, com mais de uma unidade, entradas do mesmo modelo sem série. */
export type LinhaTrazida<M> = { chave: string; unidades: Unidade<M>[]; ultima: string };

export const DIAS_GARANTIA_SERVICO = 90;
export const LINHAS_RECOLHIDA = 3;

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

const NAO_SUFIXO = /^(V|E|COM|SEM|DE|DA|DO|BIV)$/;

/**
 * O texto do equipamento é deste modelo? Compara o código inteiro: "GWS 1" não é
 * "GWS 12-125 S" e "GBH 2-24 D" não é "GBH 2-24 DFR".
 */
export function textoTemModelo(texto: string | null | undefined, modelo: string): boolean {
  const familia = familiaModelo(modelo);
  if (familia.length < 3) return false;
  const p = String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()
    .replace(/(^|[^0-9])(110|127|220) ?V?\b/g, "$1 | ").split(/[^A-Z0-9|]+/).filter(Boolean);
  for (let i = 0; i < p.length; i++) {
    let junto = "";
    for (let j = i; j < Math.min(p.length, i + 6) && p[j] !== "|"; j++) {
      junto += p[j];
      if (junto !== familia && (!/[A-Z]/.test(junto) || familiaModelo(junto) !== familia)) continue;
      const seguinte = p[j + 1] ?? "";
      const continua = /^\d{1,3}[A-Z]*$/.test(seguinte) || (/^[A-Z]{1,3}$/.test(seguinte) && !NAO_SUFIXO.test(seguinte));
      if (!continua) return true;
    }
  }
  return false;
}

/** A OS do Bling é desta máquina? "serie" = provado; "modelo" = só parecida, não confirma nada. */
function osPodeSer(o: OsConcluida, m: MaquinaTrazida): "serie" | "modelo" | null {
  const serie = serieDa(m);
  const daOs = serieValida(o.numero_serie);
  if (serie && daOs === serie) return "serie";
  if (!textoTemModelo(o.equipamento, m.modelo)) return null;
  // O campo série do Bling às vezes repete o nome da máquina: aí não vale como série.
  const osTemSerie = daOs !== "" && daOs !== chaveBusca(o.equipamento) && !daOs.includes(familiaModelo(m.modelo));
  if (serie && osTemSerie) return null;
  const t = tensaoDoTexto(o.equipamento);
  const minha = tensaoDa(m);
  return !t || !minha || t === minha ? "modelo" : null;
}

/**
 * Monta a lista. Mesma série (ou o mesmo cadastro) = uma máquina, "trouxe Nx". Do mesmo modelo
 * e sem série, as entradas dividem uma linha que abre, nunca somadas como uma máquina só.
 * Ordem: garantia do serviço confirmada primeiro, depois a trazida por último.
 */
export function agruparTrazidas<M extends MaquinaTrazida>(
  maquinas: M[], entradas: EntradaDaMaquina[], concluidas: OsConcluida[], hoje: string,
): LinhaTrazida<M>[] {
  const valem = entradas.filter((e) => !/rascunho|descartado/.test(e.situacao));
  const modeloDe = (m: M) => [chaveBusca(m.marca), familiaModelo(m.modelo), tensaoDa(m)].join("|");

  const porMaquina = new Map<string, M[]>();
  for (const m of maquinas) {
    const chave = serieDa(m) ? `${modeloDe(m)}|${serieDa(m)}` : `id:${m.id}`;
    porMaquina.set(chave, [...(porMaquina.get(chave) ?? []), m]);
  }
  const unidades: Unidade<M>[] = [...porMaquina.values()].map((grupo) => {
    const vindas = grupo.flatMap((m) => {
      const dela = valem.filter((e) => e.maquina_id === m.id).map((e) => ({ quando: e.criado_em, os: e.bling_numero || e.codigo || "", m }));
      return dela.length ? dela : [{ quando: m.criado_em ?? "", os: "", m }];
    }).sort((a, b) => b.quando.localeCompare(a.quando));
    return {
      maquina: vindas[0].m, ids: grupo.map((m) => m.id), vezes: vindas.length, ultima: vindas[0].quando,
      entradas: vindas.map((v) => ({ data: diaManaus(v.quando), os: v.os })), garantia: null, parecida: null,
    };
  });

  for (const o of concluidas) {
    const etapa = etapaDaOs(o.situacao_nome);
    if (!o.data_conclusao || (etapa !== "concluida" && etapa !== "pronta")) continue;
    const ate = somarDias(o.data_conclusao, DIAS_GARANTIA_SERVICO);
    if (ate < hoje) continue;
    const dona = valem.find((e) => e.bling_os_id !== null && String(e.bling_os_id) === String(o.bling_id))?.maquina_id;
    const certa = (dona && unidades.find((u) => u.ids.includes(dona))) || unidades.find((u) => osPodeSer(o, u.maquina) === "serie");
    if (certa) {
      if (!certa.garantia || ate > certa.garantia.ate) certa.garantia = { ate, numero: o.numero };
      continue;
    }
    const conclusao = o.data_conclusao.slice(0, 10);
    for (const u of unidades) {
      if (osPodeSer(o, u.maquina) && (!u.parecida || conclusao > u.parecida.conclusao)) u.parecida = { numero: o.numero, conclusao };
    }
  }

  const linhas = new Map<string, Unidade<M>[]>();
  for (const u of unidades) {
    // Com série ou garantia confirmada, a máquina tem a linha dela; sem série, divide a do modelo.
    const chave = serieDa(u.maquina) || u.garantia ? `u:${u.ids[0]}` : `m:${modeloDe(u.maquina)}`;
    linhas.set(chave, [...(linhas.get(chave) ?? []), u]);
  }
  return [...linhas].map(([chave, us]) => {
    const ordem = us.sort((a, b) => b.ultima.localeCompare(a.ultima));
    return { chave, unidades: ordem, ultima: ordem[0].ultima };
  }).sort((a, b) => Number(Boolean(b.unidades[0].garantia)) - Number(Boolean(a.unidades[0].garantia)) || b.ultima.localeCompare(a.ultima));
}

/** A linha tem esta máquina? */
export const linhaTem = <M>(l: LinhaTrazida<M>, id: string) => l.unidades.some((u) => u.ids.includes(id));

/** O que aparece com a lista recolhida: as primeiras e, se ficou de fora, a escolhida. */
export function linhasVisiveis<M>(linhas: LinhaTrazida<M>[], aberta: boolean, escolhida: string): LinhaTrazida<M>[] {
  return aberta ? linhas : linhas.filter((l, i) => i < LINHAS_RECOLHIDA || linhaTem(l, escolhida));
}
