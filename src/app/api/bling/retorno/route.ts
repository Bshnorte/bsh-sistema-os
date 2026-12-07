import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { exigirGestor } from "@/lib/usuario";
import { conectarComCodigo, ErroBling } from "@/lib/bling";

// Endereço de retorno cadastrado no app "BSH Painel OS" do Bling.
export async function GET(request: NextRequest) {
  const gestor = await exigirGestor();
  const p = request.nextUrl.searchParams;
  const codigo = p.get("code");
  const estado = p.get("state") ?? "";
  const esperado = request.cookies.get("bling_estado")?.value ?? "";

  const ir = (resultado: string) => {
    // Endereço relativo: volta sempre para o mesmo domínio em que a pessoa está.
    const r = new NextResponse(null, { status: 303, headers: { Location: `/diagnostico?bling=${resultado}#bling` } });
    r.cookies.set("bling_estado", "", { path: "/api/bling", maxAge: 0 });
    return r;
  };

  const confere =
    estado.length > 0 &&
    estado.length === esperado.length &&
    timingSafeEqual(Buffer.from(estado), Buffer.from(esperado));
  if (!confere) return ir("estado-invalido");
  if (!codigo) return ir(p.get("error") ? "recusado" : "sem-codigo");

  try {
    await conectarComCodigo(codigo, gestor.id);
  } catch (e) {
    return ir(e instanceof ErroBling ? `erro-${e.codigo.toLowerCase()}` : "erro");
  }
  return ir("conectado");
}
