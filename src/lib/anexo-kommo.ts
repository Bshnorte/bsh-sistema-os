import "server-only";
import { KOMMO_API } from "@/lib/kommo-api";

// Baixa a foto ou o áudio que veio numa conversa do Kommo, para a IA ler. Só do armazenamento do Kommo e só de GET:
// nada é guardado aqui.
const MAX = 10 * 1024 * 1024;

export async function baixarAnexo(link: string): Promise<Uint8Array | null> {
  try {
    let u = new URL(link);
    if (u.protocol !== "https:" || !u.hostname.endsWith(".kommo.com")) { console.error("anexo do kommo: endereço fora do Kommo", u.hostname); return null; }
    if (KOMMO_API.startsWith("http:")) u = new URL(`/anexo${u.pathname}`, KOMMO_API); // Kommo simulado dos testes.
    const r = await fetch(u, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    if (!r.ok || Number(r.headers.get("content-length") ?? 0) > MAX) { console.error("anexo do kommo: HTTP", r.status); return null; }
    const b = new Uint8Array(await r.arrayBuffer());
    return b.length && b.length <= MAX ? b : null;
  } catch (e) { console.error("anexo do kommo", e instanceof Error ? e.message : e); return null; }
}
