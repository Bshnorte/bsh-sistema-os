import { loteClientes } from "@/lib/bling-importacao";

// Um lote da carga de clientes das OS do Bling (só leitura no Bling).
// Quem chama é a rotina do banco (pg_cron + pg_net), com o segredo da carga.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const segredo = req.headers.get("x-carga-segredo") ?? "";
  if (!segredo) return Response.json({ msg: "negado" }, { status: 403 });
  try {
    const r = await loteClientes(segredo);
    return Response.json({ msg: r.msg }, { status: r.status });
  } catch {
    return Response.json({ msg: "erro" }, { status: 500 });
  }
}
