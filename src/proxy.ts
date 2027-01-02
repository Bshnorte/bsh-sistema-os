import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Roda antes de cada tela: renova a sessão do Supabase e manda quem
// não está logado para /login. A conferência definitiva (perfil e
// cadastro ativo) acontece de novo no servidor, em cada tela e ação.

// /api/importacao: chamada pela rotina do banco; confere o segredo da carga ela mesma.
// /api/revisao-ia/rotina: idem (revisão da IA das OS orçadas, mesmo segredo).
// /api/orcamento-autorizado: o Make pergunta, com chave própria. /api/bling-avisos: o Bling avisa, com assinatura.
// /api/robo-estoque: o robô da baixa nativa, com a chave dele.
const ROTAS_ABERTAS = ["/login", "/api/importacao", "/api/revisao-ia/rotina", "/api/orcamento-autorizado", "/api/bling-avisos", "/api/robo-estoque"];

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const caminho = request.nextUrl.pathname;
  const aberta = ROTAS_ABERTAS.some((r) => caminho === r || caminho.startsWith(`${r}/`));

  if (!url || !chave) {
    // Sem banco configurado, só a tela de login abre (ela explica o motivo).
    if (aberta) return NextResponse.next();
    return NextResponse.redirect(new URL("/login", request.url));
  }

  // O layout precisa saber a tela (perfil PCP só abre algumas).
  request.headers.set("x-caminho", caminho);
  let resposta = NextResponse.next({ request });

  const supabase = createServerClient(url, chave, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(lista) {
        lista.forEach(({ name, value }) => request.cookies.set(name, value));
        resposta = NextResponse.next({ request });
        lista.forEach(({ name, value, options }) => resposta.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const logado = Boolean(data?.claims?.sub);

  if (!logado && !aberta) {
    const destino = new URL("/login", request.url);
    // Link do relatório da IA nas observações do Bling: volta para ele depois do login.
    if (/^\/revisao-ia\/\d+$/.test(caminho)) destino.searchParams.set("volta", caminho);
    return NextResponse.redirect(destino);
  }

  return resposta;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
