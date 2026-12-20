import "server-only";
import { KOMMO_API } from "@/lib/kommo-api";
import type { PedidoKommo } from "@/lib/kommo-envio-nucleo";

// Pedaço 0 do envio de mensagens pelo Kommo sem o Make: o ENSAIO (autorizado por Marcus em
// 20/12/2026, "pode sim"). Só o gestor, só a OS do cliente TESTE BSH, só para o contato do
// Kommo de Marcus. Clientes reais continuam recebendo pelo botão do Make até novo OK.

/** Contato "Marcus" no Kommo. A OS do ensaio tem de ser de um cliente "TESTE BSH" no Bling
 *  com o MESMO celular deste contato (não há ID fixo no Bling: a OS 95066 usou o 18597773706). */
export const CONTATO_KOMMO_ENSAIO = 24962;

const ESPERA_MS = 10_000;

/** Fala com o Kommo sem lançar erro por status: devolve status, JSON e texto (para mostrar o motivo). */
export const pedidoKommo: PedidoKommo = async (caminho, init) => {
  const token = process.env.KOMMO_TOKEN;
  if (!token) throw new Error("KOMMO_TOKEN não configurado.");
  const r = await fetch(`${KOMMO_API}${caminho}`, {
    method: init?.method ?? "GET",
    body: init?.body,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(ESPERA_MS),
  });
  const texto = r.status === 204 ? "" : await r.text();
  let json: unknown = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = null; }
  return { status: r.status, json, texto };
};

/** Celulares (8 dígitos finais) do contato do Kommo do ensaio. */
export async function finaisDoContatoEnsaio(): Promise<string[]> {
  const r = await pedidoKommo(`/api/v4/contacts/${CONTATO_KOMMO_ENSAIO}`);
  if (r.status !== 200) throw new Error(`Não consegui ler o contato do ensaio no Kommo (HTTP ${r.status}).`);
  const c = r.json as { custom_fields_values?: { field_code?: string | null; values?: { value?: unknown }[] }[] | null };
  return (c.custom_fields_values ?? [])
    .filter((f) => f.field_code === "PHONE")
    .flatMap((f) => (f.values ?? []).map((v) => String(v.value ?? "").replace(/\D/g, "").slice(-8)))
    .filter((d) => d.length === 8);
}
