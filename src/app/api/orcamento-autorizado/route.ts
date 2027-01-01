import { timingSafeEqual } from "node:crypto";
import { verificarAutorizacao } from "@/lib/autorizacao-orcamento";
import { lerConfigOrc } from "@/lib/orcamento-tecnico-servidor";

// Pergunta do robô do Make antes de mandar o orçamento (gestor, 01/01/2027): "esta OS está autorizada, do jeito que está
// no Bling agora?". Só lê no Bling. Chave própria em ORCAMENTO_AUTORIZACAO_CHAVE, mandada no cabeçalho x-chave.
// A resposta é sempre 200 com autorizado true ou false: qualquer erro vira "não", nunca um envio indevido.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function chaveConfere(veio: string): boolean {
  const certa = Buffer.from((process.env.ORCAMENTO_AUTORIZACAO_CHAVE ?? "").trim()), a = Buffer.from(veio);
  return certa.length >= 24 && a.length === certa.length && timingSafeEqual(a, certa);
}

export async function GET(req: Request) {
  if (!chaveConfere(req.headers.get("x-chave") ?? "")) return Response.json({ autorizado: false, motivo: "Chave recusada." }, { status: 403 });
  const id = Number(new URL(req.url).searchParams.get("os"));
  if (!Number.isSafeInteger(id) || id <= 0) return Response.json({ autorizado: false, motivo: "OS inválida." });
  try {
    // Permite pôr a pergunta no Make antes de ligar a proteção: até lá, tudo sai como hoje.
    if (!(await lerConfigOrc()).protecao) return Response.json({ autorizado: true, protecao: false });
    return Response.json({ protecao: true, ...(await verificarAutorizacao(id, true)) });
  } catch (e) {
    console.error("orcamento-autorizado", id, e instanceof Error ? e.message : e);
    return Response.json({ autorizado: false, motivo: "Não consegui conferir agora. Tente na próxima rodada." });
  }
}
