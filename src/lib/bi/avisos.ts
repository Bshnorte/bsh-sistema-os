// BSH BI · quais acontecimentos viram aviso CRÍTICO pela Chavinha (BSH Pulse, 17/12/2026).
// Puro (sem banco), para testar. Regras aprovadas pelo gestor:
//   * só acontecimento CRÍTICO de PROBLEMA vira aviso; oportunidade nunca (vai no resumo do dia);
//   * na frequência da sincronização (rotina de 5 em 5 min);
//   * cada acontecimento é avisado UMA vez (chave = regra|OS|quando foi visto);
//   * na 1ª rodada o que já existia vira "linha de base" e não é avisado.
import type { Acontecimento } from "./acontecimentos.ts";

/** Máximo de avisos separados numa rodada; acima disso vai um aviso único com a lista. */
export const MAX_AVISOS_POR_RODADA = 5;

export function chaveDoAviso(a: Acontecimento): string {
  const ids = a.os.map((o) => o.bling_id).sort((x, y) => x - y).join(",");
  return `${a.regra}|${ids}|${a.visto_em ?? ""}`.slice(0, 300);
}

export function ehAvisoCritico(a: Acontecimento): boolean {
  return a.lado === "problema" && a.gravidade === "critico";
}

export function textoDoAviso(a: Acontecimento): string {
  return `CRÍTICO · ${a.titulo}. ${a.texto} Responda aqui o motivo (quem mudou e por quê). Detalhes no Mapa vivo.`;
}

export type Plano = {
  /** Linha de base (1ª rodada): registra sem avisar. */
  linhaDeBase: Acontecimento[];
  /** Mensagens a mandar: [texto, OS principal]. */
  mensagens: { texto: string; os: string | null }[];
  /** Acontecimentos que serão registrados como avisados. */
  avisados: Acontecimento[];
};

/**
 * Decide o que avisar. `jaTratados` = chaves já registradas; `primeiraRodada` = tabela vazia.
 */
export function planejarAvisos(lista: Acontecimento[], jaTratados: Set<string>, primeiraRodada: boolean): Plano {
  const vistos = new Set<string>();
  const novos = lista.filter((a) => {
    if (!ehAvisoCritico(a)) return false;
    const k = chaveDoAviso(a);
    if (jaTratados.has(k) || vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
  if (primeiraRodada) return { linhaDeBase: novos, mensagens: [], avisados: [] };
  if (novos.length <= MAX_AVISOS_POR_RODADA) {
    return { linhaDeBase: [], avisados: novos, mensagens: novos.map((a) => ({ texto: textoDoAviso(a), os: a.os[0]?.numero ?? null })) };
  }
  const linhas = novos.map((a) => `• ${a.titulo}`).join("\n");
  return {
    linhaDeBase: [], avisados: novos,
    mensagens: [{ texto: `CRÍTICO · ${novos.length} acontecimentos críticos de uma vez:\n${linhas}\nResponda aqui o que houve. Detalhes no Mapa vivo.`, os: null }],
  };
}
