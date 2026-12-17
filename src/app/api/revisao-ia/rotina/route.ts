import { rodadaAutomatica } from "@/lib/revisao-ia-servidor";
import { segredoDaRotinaConfere } from "@/lib/estimativa-servidor";

// Revisão da IA das OS que entraram em Orçada (gestor, 17/12/2026).
// Quem chama é a rotina do banco (pg_cron + pg_net) nos minutos 1, 6, 11..., com o
// mesmo segredo da atualização das OS.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const segredo = req.headers.get("x-atualizacao-segredo") ?? "";
  if (!(await segredoDaRotinaConfere(segredo))) return Response.json({ msg: "negado" }, { status: 403 });
  try {
    return Response.json({ msg: await rodadaAutomatica() });
  } catch {
    return Response.json({ msg: "erro" }, { status: 500 });
  }
}
