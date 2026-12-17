// Informativos técnicos do modelo (manuais, boletins, recomendações, vídeos).
// Ideia do gestor (16/12/2026): um ícone ao lado da vista explodida, que o
// técnico abre na mesma tela. Dados em biblioteca_documentos (texto por página
// em biblioteca_documento_paginas), ligados à versão pela view
// biblioteca_documentos_por_versao. Aqui ficam só regras puras (testáveis).

export type TipoInformativo = "manual" | "boletim" | "manual_servico" | "recomendacao" | "video";
export type Ligacao = "codigo_exato" | "codigo_familia" | "modelo";

export type Informativo = {
  id: string;
  fabricante: string;
  tipo: TipoInformativo;
  titulo: string;
  numero: string;
  ano: number | null;
  url: string;
  paginas: number | null;
  uso: "publico" | "interno";
  observacao: string;
  ligacao: Ligacao;
};

export type TrechoAchado = { documentoId: string; pagina: number; trecho: string };

export const ROTULO_TIPO: Record<TipoInformativo, string> = {
  manual: "Manual de instruções",
  boletim: "Boletim técnico",
  manual_servico: "Manual de serviço",
  recomendacao: "Recomendação",
  video: "Vídeo",
};

export const ROTULO_LIGACAO: Record<Ligacao, string> = {
  codigo_exato: "cita o código desta versão",
  codigo_familia: "cita a família do código",
  modelo: "pelo nome do modelo",
};

const peso: Record<Ligacao, number> = { codigo_exato: 0, codigo_familia: 1, modelo: 2 };

/** Ordem na tela: vídeos à parte; documentos com ligação mais forte e mais novos primeiro. */
export function ordenarInformativos(lista: Informativo[]): Informativo[] {
  return [...lista].sort(
    (a, b) => peso[a.ligacao] - peso[b.ligacao] || (b.ano ?? 0) - (a.ano ?? 0) || a.titulo.localeCompare(b.titulo, "pt-BR"),
  );
}

/** Uma ligação por documento: se a view trouxe mais de uma, fica a mais forte. */
export function ligacaoMaisForte(ligacoes: Ligacao[]): Ligacao {
  return ligacoes.reduce<Ligacao>((m, l) => (peso[l] < peso[m] ? l : m), "modelo");
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Trecho curto da página em volta da 1ª palavra buscada (ou o começo da página).
 * Junta as linhas, corta em ~`tamanho` letras e marca as palavras com [[ ]].
 */
export function trechoDaPagina(texto: string, termo: string, tamanho = 220): string {
  const corrido = texto.replace(/\s+/g, " ").trim();
  const palavras = semAcento(termo).split(/[^a-z0-9]+/).filter((p) => p.length >= 3);
  const base = semAcento(corrido);
  let inicio = 0;
  for (const p of palavras) {
    const i = base.indexOf(p);
    if (i >= 0) { inicio = Math.max(0, i - Math.floor(tamanho / 3)); break; }
  }
  let trecho = corrido.slice(inicio, inicio + tamanho);
  if (inicio > 0) trecho = "…" + trecho.replace(/^\S*\s/, "");
  if (inicio + tamanho < corrido.length) trecho = trecho.replace(/\s\S*$/, "") + "…";
  if (!palavras.length) return trecho;
  // Marca as palavras (sem acento na comparação, mantendo o texto original).
  const alvo = semAcento(trecho);
  const marcas: [number, number][] = [];
  for (const p of palavras) {
    let i = alvo.indexOf(p);
    while (i >= 0) { marcas.push([i, i + p.length]); i = alvo.indexOf(p, i + p.length); }
  }
  marcas.sort((a, b) => a[0] - b[0]);
  let saida = "";
  let pos = 0;
  for (const [a, b] of marcas) {
    if (a < pos) continue;
    saida += trecho.slice(pos, a) + "[[" + trecho.slice(a, b) + "]]";
    pos = b;
  }
  return saida + trecho.slice(pos);
}

/** Link para abrir o PDF já na página (os leitores de PDF aceitam #page=N). */
export function linkNaPagina(url: string, pagina: number): string {
  return /\.pdf$/i.test(url) ? `${url}#page=${pagina}` : url;
}
