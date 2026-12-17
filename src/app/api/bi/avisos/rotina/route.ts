import { rodadaAvisos } from "@/lib/bi/avisos-servidor";
import { segredoDaRotinaConfere } from "@/lib/estimativa-servidor";

// Avisos críticos do Mapa vivo pela Chavinha (BSH Pulse, gestor, 17/12/2026).
// Quem chama é a rotina do banco (pg_cron + pg_net) nos minutos 4, 9, 14..., com o mesmo
// segredo da atualização das OS.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const segredo = req.headers.get("x-atualizacao-segredo") ?? "";
  if (!(await segredoDaRotinaConfere(segredo))) return Response.json({ msg: "negado" }, { status: 403 });
  try {
    return Response.json({ msg: await rodadaAvisos() });
  } catch {
    return Response.json({ msg: "erro" }, { status: 500 });
  }
}
