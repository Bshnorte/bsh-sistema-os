import { abrirConversa, lerDestino, mandarMensagem } from "@/lib/conversa-kommo-servidor";
import { exigirComercial } from "@/lib/usuario";

// Conversa do Kommo na Central de Fechamento. GET lê; POST manda, só no clique do vendedor.
export const maxDuration = 120; // vídeo de exemplo sobe em partes

export async function GET(req: Request) {
  const eu = await exigirComercial();
  return Response.json(await abrirConversa(lerDestino(new URL(req.url).searchParams), eu.perfil === "gestor"), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  // Só a nossa tela manda: pedido vindo de outro site é recusado.
  const origem = req.headers.get("origin"), aqui = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origem || new URL(origem).host !== aqui) return new Response("Origem não permitida.", { status: 403 });
  const eu = await exigirComercial();
  return Response.json(await mandarMensagem(await req.formData(), eu.id));
}
