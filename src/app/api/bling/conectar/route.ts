import { NextResponse } from "next/server";
import { exigirGestor } from "@/lib/usuario";
import { BLING_AUTORIZAR, blingConfigurado, novoEstado } from "@/lib/bling";

// Gestor clica "Conectar ao Bling": vai para a tela de autorização do
// Bling. Quem entra no Bling e autoriza é o próprio gestor.
export async function GET() {
  await exigirGestor();
  if (!blingConfigurado()) {
    return new NextResponse(null, { status: 303, headers: { Location: "/diagnostico?bling=sem-app#bling" } });
  }
  const estado = novoEstado();
  const destino = new URL(BLING_AUTORIZAR);
  destino.searchParams.set("response_type", "code");
  destino.searchParams.set("client_id", process.env.BLING_CLIENT_ID!);
  destino.searchParams.set("state", estado);
  const resposta = NextResponse.redirect(destino);
  resposta.cookies.set("bling_estado", estado, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/bling",
    maxAge: 600,
  });
  return resposta;
}
