// Botão "Máquinas anteriores" no Atendimento (gestor, 24/12/2026): relação das máquinas do cliente, sem
// presumir que modelo igual é a mesma máquina (o cliente pode ter várias). Só a série ou o próprio
// cadastro provam que é a mesma; o resto aparece uma a uma, com a data, para o atendente decidir.
// Funções puras: valem no navegador e nos testes (testes/maquinas-ja-trouxe.mts).

import { chaveBusca } from "./busca-maquina.ts";
import type { MaquinaDoCatalogo } from "./catalogo-maquinas.ts";
import { lerServico } from "./catalogo-maquinas.ts";
import { modeloSemTensao } from "./estimativa-modelo.ts";
import { etapaDaOs, primeiraLinha } from "./ficha-cliente.ts";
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

/** OS do Bling do cliente (histórico inteiro, também de antes do sistema novo). */
export type OsDoCliente = {
  bling_id: number | string;
  numero: string;
  data: string | null;
  data_conclusao: string | null;
  situacao_nome: string | null;
  equipamento: string | null;
  numero_serie: string | null;
};

/** Máquina que só existe numa OS do Bling: não tem cadastro no sistema, os dados preenchem a máquina nova. */
export type MaquinaDaOs = {
  /** "bling:<id da OS>". */
  id: string;
  marca: string;
  modelo: string;
  tipo: string;
  tensao: string;
  numero_serie: string | null;
  sem_serie: boolean;
  servico_bling_id: number | null;
  criado_em: string;
  /** Nome como está na OS, para quando o modelo não foi reconhecido. */
  descricao: string;
  os: string;
};
export const soNoBling = (id: string) => id.startsWith("bling:");

/** Garantia do serviço confirmada: a OS é desta máquina (pelo cadastro ou pela série). */
export type GarantiaServico = { /** Último dia (aaaa-mm-dd): 90 dias da conclusão. */ ate: string; numero: string };

/** Uma máquina que se sabe ser a mesma: um cadastro, ou cadastros com a mesma série. */
export type Unidade<M> = {
  /** O cadastro trazido por último. */
  maquina: M;
  ids: string[];
  /** Dia de Manaus e OS do Bling (id) de cada vez que entrou, da última para a primeira. */
  entradas: { data: string; blingId: string }[];
  garantia: GarantiaServico | null;
};

/** Clique numa máquina anterior: o histórico da esquerda destaca as OS dela. */
export const EVENTO_VER_MAQUINA = "bsh:ver-maquina";
export type VerMaquina = { id: string; nome: string; osBling: string[] };

export const DIAS_GARANTIA_SERVICO = 90;

/** Soma dias corridos a uma data aaaa-mm-dd. */
export function somarDias(iso: string, dias: number): string {
  const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Série que identifica a máquina: "0000", "ilegível" e pedaços curtos não provam nada. */
function serieValida(texto: string | null | undefined): string {
  const s = chaveBusca(texto);
  return s.length >= (/^\d+$/.test(s) ? 3 : 4) && /\d/.test(s) && !/^(.)\1+$/.test(s) && !s.startsWith("SEM") ? s : "";
}

const VOLTAGEM = /(^|[^0-9]|\d{3,})(110|127|220)\s?V(OLTS?)?(?![A-Z]*AGEM)/gi;
// Uma remessa ou nota traz várias máquinas: o número dela não identifica nenhuma.
const REMESSA = /\b(REMESSA|NF-?E?|NOTA( FISCAL)?)\b[\s:.#-]*(N\s?[º°.]?\s*)?\S*\d\S*/gi;
const NUMERO = /\bN(?:\s?[º°]\s*|\s+(?=\d{3}))([A-Z]{0,2}\d[\dA-Z-]*)/i;

/**
 * Nome da máquina na OS do Bling sem o que a loja escreve junto, e o número de identificação dela:
 * "ESMERILHADEIRA GWS 28-180 220V Nº 2725 BOSCH REMESSA 7305" → "ESMERILHADEIRA GWS 28-180 BOSCH", "2725".
 */
export function lerNomeDaOs(texto: string | null | undefined): { nome: string; numero: string } {
  const t = primeiraLinha(texto).replace(REMESSA, " ").replace(VOLTAGEM, "$1 ");
  const nome = t.replace(NUMERO, " ").replace(/\bN\s?[º°](\s*S[/-]?N\b)?|\bS[/-]N\b\s*[º°]?/gi, " ")
    .replace(/\bVERIF\w*\s+VOL\w*/gi, " ").replace(/\b(SEM|COM)\s+(ACESS|DISCO|MALETA|PUNHO|FLANGE|CAIXA).*$/i, " ");
  return { nome: nome.replace(/\s+/g, " ").trim(), numero: NUMERO.exec(t)?.[1] ?? "" };
}

/** Série da OS do Bling. O campo às vezes repete o nome da máquina; aí vale o Nº escrito no nome. */
function serieDaOs(o: { numero_serie: string | null; equipamento: string | null }, modelo: string): string {
  const campo = String(o.numero_serie ?? "").replace(REMESSA, " ").replace(/\s+/g, " ").trim();
  const s = serieValida(campo);
  const m = chaveBusca(modelo);
  const repeteNome = chaveBusca(o.equipamento).includes(s) || (m.length > 3 && s.includes(m)) || /BOSCH|MAKITA/.test(s);
  if (s && !repeteNome) return campo;
  return lerNomeDaOs(o.equipamento).numero || (repeteNome ? lerNomeDaOs(o.numero_serie).numero : "");
}
const serieDa = (m: MaquinaTrazida) => (m.sem_serie ? "" : serieValida(m.numero_serie));
const diaManaus = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Manaus" }) : "");

/**
 * As máquinas das OS do Bling que ainda não têm cadastro no sistema (quase todas as de antes dele),
 * uma por OS. Marca, modelo, tensão e serviço são lidos do nome do equipamento, para o atendente conferir.
 */
export function maquinasDasOs(os: OsDoCliente[], entradas: EntradaDaMaquina[], catalogo: MaquinaDoCatalogo[]): MaquinaDaOs[] {
  const noSistema = new Set(entradas.map((e) => String(e.bling_os_id ?? "")));
  return os.filter((o) => !noSistema.has(String(o.bling_id)) && primeiraLinha(o.equipamento) && !/^(teste|dummy)/i.test(o.situacao_nome ?? "")).map((o) => {
    const descricao = primeiraLinha(o.equipamento);
    const lido = lerServico(lerNomeDaOs(descricao).nome);
    const marca = lido?.marca ?? lerServico(descricao)?.marca ?? "";
    const modelo = modeloSemTensao(lido?.modelo ?? "").replace(/\s+(A )?BATERIA$/i, "");
    const tensao = (tensaoDoTexto(descricao) ?? new RegExp(VOLTAGEM, "i").exec(descricao)?.[2].replace("110", "127").concat("V") ?? "").replace(/v$/, "V");
    // Serviço do Bling só quando não há dúvida: mesma marca e modelo, e um só com a tensão da máquina.
    const servicos = modelo ? catalogo.filter((c) => c.marca && c.marca === marca && familiaModelo(c.modelo) === familiaModelo(modelo)
      && (!tensao || !tensaoDoTexto(c.modelo) || tensaoDoTexto(c.modelo) === tensao.toLowerCase())) : [];
    // "GBH 2-24" e "GBH 2-24 D" são da mesma família: havendo mais de um, vale o de nome idêntico.
    const identicos = servicos.filter((c) => chaveBusca(modeloSemTensao(c.modelo)) === chaveBusca(modelo));
    const servico = servicos.length === 1 ? servicos[0] : identicos.length === 1 ? identicos[0] : null;
    const serie = serieDaOs(o, modelo) || null;
    return {
      id: `bling:${o.bling_id}`, marca, modelo: servico?.modelo ?? modelo, tipo: servico?.tipo || (lido?.tipo ?? ""), tensao,
      numero_serie: serie, sem_serie: !serie, servico_bling_id: servico?.servicoId ?? null,
      criado_em: o.data ? `${o.data.slice(0, 10)}T12:00:00Z` : "", descricao, os: o.numero,
    };
  });
}

/** As máquinas do cliente, da trazida por último para a mais antiga. */
export function unidadesTrazidas<M extends MaquinaTrazida>(
  maquinas: M[], entradas: EntradaDaMaquina[], os: OsDoCliente[], hoje: string,
): Unidade<M>[] {
  const valem = entradas.filter((e) => !/rascunho|descartado/.test(e.situacao));

  const porMaquina = new Map<string, M[]>();
  for (const m of maquinas) {
    const serie = serieDa(m);
    const chave = serie ? `${familiaModelo(m.modelo)}|${serie}` : `id:${m.id}`;
    porMaquina.set(chave, [...(porMaquina.get(chave) ?? []), m]);
  }
  const unidades = [...porMaquina.values()].map((grupo) => {
    const vindas = grupo.flatMap((m) => {
      const dela = valem.filter((e) => e.maquina_id === m.id).map((e) => ({ quando: e.criado_em, blingId: String(e.bling_os_id ?? ""), m }));
      return dela.length ? dela : [{ quando: m.criado_em ?? "", blingId: soNoBling(m.id) ? m.id.slice(6) : "", m }];
    }).sort((a, b) => b.quando.localeCompare(a.quando));
    const unidade: Unidade<M> = {
      // O cadastro do sistema vale mais que o nome escrito na OS do Bling.
      maquina: (vindas.find((v) => !soNoBling(v.m.id)) ?? vindas[0]).m, ids: grupo.map((m) => m.id), garantia: null,
      entradas: vindas.map((v) => ({ data: diaManaus(v.quando), blingId: v.blingId })),
    };
    return { unidade, ultima: vindas[0].quando };
  }).sort((a, b) => b.ultima.localeCompare(a.ultima)).map((x) => x.unidade);

  for (const o of os) {
    const etapa = etapaDaOs(o.situacao_nome);
    if (!o.data_conclusao || (etapa !== "concluida" && etapa !== "pronta")) continue;
    const ate = somarDias(o.data_conclusao, DIAS_GARANTIA_SERVICO);
    if (ate < hoje) continue;
    const dona = unidades.find((u) => u.entradas.some((e) => e.blingId === String(o.bling_id)));
    if (dona && (!dona.garantia || ate > dona.garantia.ate)) dona.garantia = { ate, numero: o.numero };
  }
  return unidades;
}
