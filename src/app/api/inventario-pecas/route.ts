import { rpc, SemSql } from "@/lib/inventario-servidor";
import { chaveCodigo } from "@/lib/makita";
import { usuarioAtual } from "@/lib/usuario";

// A peça já foi inventariada? Para qualquer pessoa logada, porque aparece na Cotação, na Makita e no Hunter. Só leitura.
export async function GET(req: Request) {
  await usuarioAtual();
  const chaves = [...new Set((new URL(req.url).searchParams.get("c") ?? "").split(",").map((x) => chaveCodigo(x.slice(0, 80))).filter(Boolean))].slice(0, 100);
  const responder = (x: unknown, status = 200) => Response.json(x, { status, headers: { "Cache-Control": "no-store" } });
  if (!chaves.length) return responder({});
  try { return responder(await rpc("pecas", { p_chaves: chaves })); } catch (e) {
    if (e instanceof SemSql) return responder({});
    console.error("inventario pecas", e instanceof Error ? e.message : e);
    return responder({ erro: "Não consegui ler o inventário agora." }, 503);
  }
}
