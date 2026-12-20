import "server-only";
import { KOMMO_API } from "@/lib/kommo-api";
import type { PedidoKommo } from "@/lib/kommo-envio-nucleo";

// Pedaço 0 do envio de mensagens pelo Kommo sem o Make: o ENSAIO (autorizado por Marcus em
// 20/12/2026, "pode sim"). Só o gestor, só a OS do cliente TESTE BSH, só para o contato do
// Kommo de Marcus. Clientes reais continuam recebendo pelo botão do Make até novo OK.

/** Contato "TESTE BSH" no Bling (celular de Marcus). */
export const CONTATO_BLING_ENSAIO = 25978;
/** Contato "Marcus" no Kommo (mesmo celular). */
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
