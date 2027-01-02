import { after } from "next/server";
import { atualizacaoPelaRotina } from "@/lib/bling-situacoes";
import { avisarAprovadasSemData, avisarEstoqueNaoBate } from "@/lib/oficina-servidor";
import { zelarBaixas } from "@/lib/baixa-nativa-servidor";
import { rodadaDoGelo } from "@/lib/congelamento-servidor";
import { rodadaDaConducao } from "@/lib/conducao-servidor";
import { rodadaDoComercial } from "@/lib/lista-comercial-servidor";
import { avisarChegadas } from "@/lib/novidades-servidor";
import { rodadaDasEntradas } from "@/lib/entradas-servidor";
import { rodadaDoEstoque } from "@/lib/otimizacao-estoque-servidor";
import { rodadaDasRetiradas } from "@/lib/retirada-servidor";
import { rodadaAutomatica } from "@/lib/revisao-ia-servidor";

// Atualização da situação das OS do Bling (só leitura no Bling).
// Quem chama é a rotina do banco (pg_cron + pg_net) com o segredo: a cada 5 min das 7:45 às
// 17:30 e a cada 20 min até as 21:00, hora de Manaus (migração 20261222020000).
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
    // Por último, saldo e localização das peças para o mapa de calor do estoque.
    // OS aprovada sem data prevista: avisa o consultor na Chavinha, uma vez por OS.
    // Peça comprada sem entrada: vê a entrada pelo saldo e cobra do PCP a nota que não vem.
    // Retirada parada há mais de 2 horas: avisa quem pediu e o gestor, uma vez.
    if (r.status === 200) after(async () => { await rodadaDoGelo(); await rodadaDasRetiradas(); await avisarAprovadasSemData(); await avisarChegadas(); await rodadaDaConducao(); await rodadaDoComercial(); await avisarEstoqueNaoBate(); await zelarBaixas(); await rodadaDasEntradas(); await rodadaAutomatica().catch(() => "erro"); await rodadaDoEstoque(); });
    return Response.json({ msg: r.msg }, { status: r.status });
  } catch {
    return Response.json({ msg: "erro" }, { status: 500 });
  }
}
