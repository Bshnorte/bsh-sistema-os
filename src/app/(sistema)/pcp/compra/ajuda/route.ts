import { exigirOficina } from "@/lib/usuario";
import { ajudaDoLote, sugestoesEstoque } from "../ajuda-servidor";

// Só leitura. ?lote=1 → Hunter, Manaus e compatíveis do lote; sem lote → sugestões para o estoque.
export async function GET(req: Request) {
  await exigirOficina();
  const pedido = new URL(req.url).searchParams.get("lote"), lote = Number(pedido);
  if (pedido != null && !(Number.isSafeInteger(lote) && lote > 0)) return Response.json({ erro: "Lote inválido." }, { status: 400 });
  try {
    return Response.json(pedido == null ? await sugestoesEstoque() : await ajudaDoLote(lote), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ erro: "Não consegui ler agora." }, { status: 503 });
  }
}
