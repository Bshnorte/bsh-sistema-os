import { contasDasCompras } from "@/lib/compras-contas-servidor";
import { quemVeEntradas } from "@/lib/entradas";
import { podeVerFinanceiro } from "@/lib/financeiro-acesso";
import { usuarioAtual } from "@/lib/usuario";

// Lê o Bling e pode levar segundos. É rota, e não ação do servidor, para não prender as outras ações da Chavinha.
export const maxDuration = 60;
const responder = (corpo: unknown, status = 200) => Response.json(corpo, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET() {
  const eu = await usuarioAtual();
  if (quemVeEntradas(eu) !== "tudo" || !(await podeVerFinanceiro(eu))) return responder({}, 403);
  try {
    return responder(await contasDasCompras());
  } catch (e) {
    console.error("contas das compras", e instanceof Error ? e.message : e);
    return responder({}, 500);
  }
}
