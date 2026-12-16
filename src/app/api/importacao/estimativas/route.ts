import { recalcularEstimativas, segredoDaRotinaConfere } from "@/lib/estimativa-servidor";

// Recalcula a estimativa de gasto por modelo (1x por dia, de madrugada).
// Quem chama é a rotina do banco (pg_cron + pg_net), com o mesmo segredo da
// atualização das OS. Só lê o nosso banco: nada vai ao Bling.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const segredo = req.headers.get("x-atualizacao-segredo") ?? "";
  if (!(await segredoDaRotinaConfere(segredo))) return Response.json({ msg: "negado" }, { status: 403 });
  try {
    const r = await recalcularEstimativas();
    return Response.json({ msg: `modelos ${r.modelos}, com estimativa ${r.comEstimativa}, OS lidas ${r.os}, ${r.ms} ms` });
  } catch {
    return Response.json({ msg: "erro" }, { status: 500 });
  }
}
