import { after } from "next/server";
import { leituraRapida } from "@/lib/bling-rapida";
import { rodadaDoGelo } from "@/lib/congelamento-servidor";
import { rodadaDaConducao } from "@/lib/conducao-servidor";
import { rodadaDoComercial } from "@/lib/lista-comercial-servidor";
import { segredoDaRotinaConfere } from "@/lib/estimativa-servidor";
import { rodadaDoRisco } from "@/lib/risco-servidor";
import { avisarChegadas } from "@/lib/novidades-servidor";
import { rodadaDoOrcamento } from "@/lib/orcamento-tecnico-servidor";
import { avisarAprovadasSemData } from "@/lib/oficina-servidor";

// Leitura de 1 em 1 minuto das OS da programação (só leitura no Bling). Quem chama é a rotina do banco, com o
// segredo, no horário da migração 20261227010000.
export const maxDuration = 120;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    if (!(await segredoDaRotinaConfere(req.headers.get("x-atualizacao-segredo") ?? ""))) return Response.json({ msg: "negado" }, { status: 403 });
    const r = await leituraRapida();
    if (!r) return Response.json({ msg: "rodada em andamento" }, { status: 202 });
    after(async () => { await rodadaDoGelo(); await rodadaDoOrcamento(); if (r.mudaram || r.regravadas) { await avisarAprovadasSemData(); await avisarChegadas(); } await rodadaDaConducao(); await rodadaDoRisco(); await rodadaDoComercial(); });
    return Response.json({ msg: `conferidas ${r.conferidas}, mudaram ${r.mudaram}, relidas ${r.relidas}, regravadas ${r.regravadas}` });
  } catch {
    return Response.json({ msg: "erro" }, { status: 500 });
  }
}
