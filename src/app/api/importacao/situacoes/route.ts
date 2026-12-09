import { atualizacaoPelaRotina } from "@/lib/bling-situacoes";

// Atualização da situação das OS do Bling (só leitura no Bling).
// Quem chama é a rotina do banco (pg_cron + pg_net) a cada 5 minutos, com o segredo.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const segredo = req.headers.get("x-atualizacao-segredo") ?? "";
  if (!segredo) return Response.json({ msg: "negado" }, { status: 403 });
  try {
    const r = await atualizacaoPelaRotina(segredo);
    return Response.json({ msg: r.msg }, { status: r.status });
  } catch {
    return Response.json({ msg: "erro" }, { status: 500 });
  }
}
