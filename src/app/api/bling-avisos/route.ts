import { createHmac, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { avisoDoBling } from "@/lib/pecas-base";

// Avisos do Bling sobre produto e estoque (gestor, 01/01/2027), para a cópia local das peças. Só atualiza a nossa cópia.
// O Bling assina cada aviso com o segredo do aplicativo e espera a resposta em 5 segundos: responde e grava depois.
// Regras do Bling (01/01/2027): developer.bling.com.br/webhooks. A ordem não é garantida: vale a data do aviso.
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const corpo = await req.text(), segredo = process.env.BLING_CLIENT_SECRET;
  if (!segredo || corpo.length > 500_000) return new Response(null, { status: 403 });
  const certa = Buffer.from(`sha256=${createHmac("sha256", segredo).update(corpo, "utf8").digest("hex")}`), veio = Buffer.from(req.headers.get("x-bling-signature-256") ?? "");
  if (veio.length !== certa.length || !timingSafeEqual(veio, certa)) return new Response(null, { status: 403 });
  let aviso: Parameters<typeof avisoDoBling>[0];
  try { aviso = JSON.parse(corpo); } catch { return new Response(null, { status: 400 }); }
  after(() => avisoDoBling(aviso).catch((e) => console.error("aviso do Bling", e instanceof Error ? e.message : e)));
  return new Response(null, { status: 204 });
}
