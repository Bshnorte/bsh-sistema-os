// Exemplos de problemas (gestor, 27/12/2026): fotos e vídeos curtos de OUTRAS máquinas, para explicar o defeito ao
// cliente. Só regras, sem banco e sem tela. Uso nos testes: node --experimental-strip-types testes/exemplos-problemas.mts
import { chaveBusca } from "./busca-maquina.ts";

export const TIPOS_ARQUIVO: Record<string, { tipo: "foto" | "video"; ext: string }> = {
  "image/jpeg": { tipo: "foto", ext: "jpg" }, "image/png": { tipo: "foto", ext: "png" }, "image/webp": { tipo: "foto", ext: "webp" }, "video/mp4": { tipo: "video", ext: "mp4" },
};
/** Limite de vídeo do WhatsApp. */
export const MAX_ARQUIVO = 16 * 1024 * 1024;
export type NovoExemplo = { titulo: string; explicacao: string; modelos: string };
export type Exemplo = NovoExemplo & { id: number; tipo: "foto" | "video"; url: string; liberado: boolean; quem: string; meu: boolean };

export function conferirArquivo(a: { type: string; size: number }): string | null {
  if (!Object.hasOwn(TIPOS_ARQUIVO, a.type)) return a.type.startsWith("video/") ? "Use vídeo em MP4. No iPhone: Ajustes, Câmera, Formatos, Mais Compatível." : "Use foto em JPG, PNG ou WEBP, ou vídeo em MP4.";
  if (a.size > MAX_ARQUIVO) return "O arquivo passa de 16 MB, o limite do WhatsApp. Corte o vídeo para uns 20 segundos.";
  return a.size > 0 ? null : "O arquivo está vazio.";
}
const linha = (t: unknown, max: number) => String(t ?? "").trim().replace(/\s+/g, " ").slice(0, max);
export function conferirExemplo(p: Partial<NovoExemplo> | null | undefined): { ok: true; exemplo: NovoExemplo } | { ok: false; erro: string } {
  const e = { titulo: linha(p?.titulo, 80), explicacao: linha(p?.explicacao, 500), modelos: listaDeModelos(linha(p?.modelos, 200)).join(", ") };
  if (e.titulo.length < 3) return { ok: false, erro: "Escreva o nome do problema." };
  if (e.explicacao.length < 3) return { ok: false, erro: "Escreva a explicação que vai ao cliente." };
  if (listaDeModelos(e.modelos).some((m) => chaveBusca(m).length < 3)) return { ok: false, erro: "Escreva o modelo por inteiro, como GBH 2-24 ou 4100NH." };
  return { ok: true, exemplo: e };
}
export const listaDeModelos = (t: string): string[] => [...new Set(t.split(/[,;\n]/).map((m) => m.trim()).filter(Boolean))];

/** O defeito é o mesmo em 127 e 220 V: "GBH 2-24 D 220V" vira "GBH 2-24 D". */
export const semTensao = (modelo: string | null | undefined): string => (modelo ?? "").replace(/\s*\b(110|127|220|230)\s*V?\b.*$/i, "").trim();

/** O exemplo serve para esta máquina? Compara sem espaço nem hífen. Sem modelo escrito, serve para todas. */
export function serveParaMaquina(e: Pick<Exemplo, "modelos">, maquina: string): boolean {
  const l = listaDeModelos(e.modelos), alvo = chaveBusca(maquina);
  return !l.length || l.some((m) => alvo.includes(chaveBusca(m)));
}
/** Desta máquina primeiro, com o vídeo na frente; os outros, à parte. */
export function separarExemplos<T extends Pick<Exemplo, "modelos" | "tipo" | "titulo">>(l: T[], maquina: string): { desta: T[]; outros: T[] } {
  const nota = (e: T) => (e.modelos ? 0 : 2) + (e.tipo === "video" ? 0 : 1);
  const ordem = [...l].sort((a, b) => nota(a) - nota(b) || a.titulo.localeCompare(b.titulo, "pt-BR"));
  return { desta: ordem.filter((e) => serveParaMaquina(e, maquina)), outros: ordem.filter((e) => !serveParaMaquina(e, maquina)) };
}
/** Texto que vai junto: o cliente tem de saber que não é a máquina dele. */
export const legendaDoExemplo = (e: Pick<Exemplo, "explicacao" | "tipo">): string => `${e.explicacao}\n(${e.tipo === "video" ? "Vídeo" : "Foto"} de exemplo, de outra máquina com o mesmo problema.)`;
