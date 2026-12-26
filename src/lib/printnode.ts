import "server-only";
import { VALIDADE_SEGUNDOS } from "@/lib/etiqueta";

// PrintNode (etiqueta na Argox do balcão e picking na térmica MP-4200 TH do PCP). A chave fica só na variável PRINTNODE_API_KEY.
// PRINTNODE_URL só existe para o teste local (PrintNode simulado).

const ARGOX_PADRAO = 76071883;
const PICKING_PADRAO = 76071879;

export function printnodeConfigurado(): boolean {
  return Boolean(process.env.PRINTNODE_API_KEY?.trim());
}

function base(): string {
  return (process.env.PRINTNODE_URL || "https://api.printnode.com").replace(/\/+$/, "");
}

const idOu = (valor: string | undefined, padrao: number) => {
  const n = Number(valor || padrao);
  return Number.isSafeInteger(n) && n > 0 ? n : padrao;
};
export const impressoraArgox = () => idOu(process.env.PRINTNODE_ARGOX_ID, ARGOX_PADRAO);
export const impressoraPicking = () => idOu(process.env.PRINTNODE_PICKING_ID, PICKING_PADRAO);

async function chamar(caminho: string, init?: RequestInit): Promise<Response> {
  // trim: chave colada na Vercel com espaço ou quebra de linha no fim dá 401.
  const chave = (process.env.PRINTNODE_API_KEY ?? "").trim();
  return fetch(`${base()}${caminho}`, {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Basic ${Buffer.from(`${chave}:`).toString("base64")}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
}

export type EstadoImpressora = { conectada: boolean | null; detalhe: string; nome: string | null };

/** Computador da impressora ligado e conectado ao PrintNode? (null = não deu para saber) */
export async function estadoImpressora(id: number): Promise<EstadoImpressora> {
  try {
    const r = await chamar(`/printers/${id}`);
    if (!r.ok) return { conectada: null, nome: null, detalhe: `PrintNode respondeu ${r.status}` };
    const lista = (await r.json()) as Array<{ name?: string; state?: string; computer?: { state?: string; name?: string } }>;
    const p = lista[0];
    if (!p) return { conectada: false, nome: null, detalhe: "Impressora não encontrada no PrintNode" };
    const pc = String(p.computer?.state ?? "").toLowerCase();
    return { conectada: pc === "connected", nome: p.name ?? null, detalhe: `computador ${pc || "?"}, impressora ${p.state ?? "?"}` };
  } catch (e) {
    return { conectada: null, nome: null, detalhe: e instanceof Error ? e.message.slice(0, 200) : "erro" };
  }
}
export const argoxConectada = () => estadoImpressora(impressoraArgox());

/** Manda comandos crus (base64) para uma impressora e devolve o nº do trabalho no PrintNode. */
export async function enviarCru(impressora: number, titulo: string, conteudoBase64: string): Promise<{ trabalho: number | null; erro: string | null }> {
  try {
    const r = await chamar("/printjobs", {
      method: "POST",
      body: JSON.stringify({
        printerId: impressora,
        title: titulo,
        contentType: "raw_base64",
        content: conteudoBase64,
        source: "Sistema de OS BSH",
        expireAfter: VALIDADE_SEGUNDOS,
      }),
    });
    if (r.status === 401) return { trabalho: null, erro: "PrintNode respondeu 401: a chave PRINTNODE_API_KEY na Vercel foi recusada (errada, incompleta ou apagada no PrintNode)." };
    if (!r.ok) return { trabalho: null, erro: `PrintNode respondeu ${r.status}` };
    const id = Number(await r.json());
    return Number.isSafeInteger(id) ? { trabalho: id, erro: null } : { trabalho: null, erro: "PrintNode não devolveu o número do trabalho" };
  } catch (e) {
    return { trabalho: null, erro: e instanceof Error ? e.message.slice(0, 200) : "erro" };
  }
}

export const enviarEtiqueta = (titulo: string, conteudoBase64: string) => enviarCru(impressoraArgox(), titulo, conteudoBase64);

/** Estado atual do trabalho no PrintNode (new, sent_to_client, done, error, expired…). */
export async function estadoNoPrintnode(trabalho: number): Promise<string | null> {
  try {
    const r = await chamar(`/printjobs/${trabalho}`);
    if (!r.ok) return null;
    const lista = (await r.json()) as Array<{ state?: string }>;
    return lista[0]?.state ?? null;
  } catch {
    return null;
  }
}
