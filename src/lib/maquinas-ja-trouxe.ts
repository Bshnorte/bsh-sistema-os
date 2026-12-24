// "Máquinas que já trouxe" no Atendimento (gestor, 24/12/2026): repetidas numa linha só,
// retorno na garantia do serviço em destaque e o resto recolhido.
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
  equipamento: string | null;
  numero_serie: string | null;
};

export type GarantiaServico = {
  /** Último dia (aaaa-mm-dd): 90 dias da conclusão. */
  ate: string;
  numero: string;
  /** Achada só pelo modelo e há outra máquina igual deste cliente: não dá para saber de qual é. */
  conferir: boolean;
};

export type LinhaTrazida<M> = { chave: string; maquina: M; ids: string[]; vezes: number; ultima: string; garantia: GarantiaServico | null };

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
const serieDa = (m: MaquinaTrazida) => (m.sem_serie ? "" : chaveBusca(m.numero_serie));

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

/** A OS do Bling pode ser desta máquina? Série dos dois lados decide; senão, modelo e tensão. */
function osPodeSer(o: OsConcluida, m: MaquinaTrazida): "serie" | "modelo" | null {
  const serie = serieDa(m);
  const daOs = chaveBusca(o.numero_serie);
  const temModelo = textoTemModelo(o.equipamento, m.modelo);
  if (serie.length >= 4 && daOs.includes(serie)) return "serie";
  // O campo série do Bling às vezes repete o nome da máquina: aí não vale como série.
  const osTemSerie = daOs.length >= 4 && daOs !== chaveBusca(o.equipamento) && !daOs.includes(familiaModelo(m.modelo));
  if (!temModelo || (serie.length >= 4 && osTemSerie)) return null;
  const t = tensaoDoTexto(o.equipamento);
  const minha = tensaoDa(m);
  return !t || !minha || t === minha ? "modelo" : null;
}

/**
 * Uma linha por máquina: mesma marca, modelo e tensão ficam juntos; só separa se a série for
 * diferente. As sem série entram na linha da série conhecida quando só existe uma.
 * Ordem: na garantia do serviço primeiro, depois a trazida por último.
 */
export function agruparTrazidas<M extends MaquinaTrazida>(
  maquinas: M[], entradas: EntradaDaMaquina[], concluidas: OsConcluida[], hoje: string,
): LinhaTrazida<M>[] {
  const valem = entradas.filter((e) => !/rascunho|descartado/.test(e.situacao));
  const entradasDe = (id: string) => valem.filter((e) => e.maquina_id === id);
  const ultimaDe = (m: M) => [m.criado_em ?? "", ...entradasDe(m.id).map((e) => e.criado_em)].sort().at(-1) ?? "";

  const modelos = new Map<string, M[]>();
  for (const m of maquinas) {
    const chave = [chaveBusca(m.marca), familiaModelo(m.modelo), tensaoDa(m)].join("|");
    modelos.set(chave, [...(modelos.get(chave) ?? []), m]);
  }
  const linhas: LinhaTrazida<M>[] = [];
  for (const [chave, iguais] of modelos) {
    const series = new Set(iguais.map(serieDa).filter(Boolean));
    const unica = series.size === 1 ? [...series][0] : "";
    const porSerie = new Map<string, M[]>();
    for (const m of iguais) {
      const s = serieDa(m) || unica;
      porSerie.set(s, [...(porSerie.get(s) ?? []), m]);
    }
    for (const [serie, grupo] of porSerie) {
      // Quem representa a linha: a que tem série; entre elas, a última trazida.
      const ordem = [...grupo].sort((a, b) => Number(Boolean(serieDa(b))) - Number(Boolean(serieDa(a))) || ultimaDe(b).localeCompare(ultimaDe(a)));
      linhas.push({
        chave: `${chave}|${serie}`, maquina: ordem[0], ids: grupo.map((m) => m.id),
        vezes: grupo.reduce((n, m) => n + Math.max(1, entradasDe(m.id).length), 0),
        ultima: grupo.map(ultimaDe).sort().at(-1) ?? "", garantia: null,
      });
    }
  }

  for (const o of concluidas) {
    const etapa = etapaDaOs(o.situacao_nome);
    if (!o.data_conclusao || (etapa !== "concluida" && etapa !== "pronta")) continue;
    const ate = somarDias(o.data_conclusao, DIAS_GARANTIA_SERVICO);
    if (ate < hoje) continue;
    // Ligação certa: a OS saiu deste sistema para esta máquina. Sem ela: série, depois modelo.
    const dona = valem.find((e) => e.bling_os_id !== null && String(e.bling_os_id) === String(o.bling_id))?.maquina_id;
    let achadas = dona ? linhas.filter((l) => l.ids.includes(dona)) : [];
    if (!achadas.length) {
      const tipos = linhas.map((l) => ({ l, tipo: osPodeSer(o, l.maquina) }));
      const pelaSerie = tipos.filter((x) => x.tipo === "serie");
      achadas = (pelaSerie.length ? pelaSerie : tipos.filter((x) => x.tipo)).map((x) => x.l);
    }
    for (const l of achadas) {
      if (!l.garantia || ate > l.garantia.ate) l.garantia = { ate, numero: o.numero, conferir: achadas.length > 1 };
    }
  }
  return linhas.sort((a, b) => Number(Boolean(b.garantia)) - Number(Boolean(a.garantia)) || b.ultima.localeCompare(a.ultima));
}

/** O que aparece com a lista recolhida: as primeiras e, se ficou de fora, a escolhida. */
export function linhasVisiveis<M>(linhas: LinhaTrazida<M>[], aberta: boolean, escolhida: string): LinhaTrazida<M>[] {
  return aberta ? linhas : linhas.filter((l, i) => i < LINHAS_RECOLHIDA || l.ids.includes(escolhida));
}
