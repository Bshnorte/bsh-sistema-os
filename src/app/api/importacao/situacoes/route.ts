import { after } from "next/server";
import { atualizacaoPelaRotina } from "@/lib/bling-situacoes";
import { rodadaAutomatica } from "@/lib/revisao-ia-servidor";

// Atualização da situação das OS do Bling (só leitura no Bling).
// Quem chama é a rotina do banco (pg_cron + pg_net) a cada 5 minutos, com o segredo.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const segredo = req.headers.get("x-atualizacao-segredo") ?? "";
  if (!segredo) return Response.json({ msg: "negado" }, { status: 403 });
  try {
    const r = await atualizacaoPelaRotina(segredo);
    // Revisão da IA logo depois que a releitura viu OS nova em Orçada. A chamada própria da
    // revisão pelo banco (pg_net) falha em ~metade das vezes ("HTTP2 framing layer", conexão
    // velha reaproveitada); esta chamada não passa pelo pg_net. A rotina própria fica de reserva.
    if (r.status === 200) after(async () => { await rodadaAutomatica().catch(() => "erro"); });
    return Response.json({ msg: r.msg }, { status: r.status });
  } catch {
    return Response.json({ msg: "erro" }, { status: 500 });
  }
}
