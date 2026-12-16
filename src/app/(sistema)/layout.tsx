import Link from "next/link";
import { usuarioAtual, NOME_PERFIL } from "@/lib/usuario";
import { sair } from "@/app/login/acoes";
import { Suspense } from "react";
import { MenuPrincipal } from "@/componentes/MenuPrincipal";
import { Chavinha } from "@/componentes/Chavinha";

// Tudo aqui depende de quem está logado: nunca pré-gerar no build.
export const dynamic = "force-dynamic";

export default async function LayoutSistema({ children }: { children: React.ReactNode }) {
  const usuario = await usuarioAtual();
  const gestor = usuario.perfil === "gestor";
  return (
    <>
      <header className="topo">
        <Link href="/" className="marca">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-bshnorte.png" alt="BSH Norte" width={355} height={79} />
          <span>Sistema de OS</span>
        </Link>
        <MenuPrincipal
          itens={[
            { href: "/", rotulo: "Atendimento" },
            { href: "/painel", rotulo: "Painel" },
            { href: "/bling-gravar", rotulo: "Gravar no Bling" },
            { href: "/clientes", rotulo: "Clientes" },
            { href: "/makita", rotulo: "Makita / Bling" },
            ...(gestor ? [{ href: "/hunter", rotulo: "Hunter" }, { href: "/biblioteca", rotulo: "Biblioteca" }, { href: "/ia", rotulo: "IA" }, { href: "/usuarios", rotulo: "Usuários" }, { href: "/diagnostico", rotulo: "Diagnóstico" }] : []),
            { href: "/conta", rotulo: "Minha conta" },
          ]}
        >
          <span className="quem" title={`${usuario.nome} · ${NOME_PERFIL[usuario.perfil]}`}>{usuario.nome} · {NOME_PERFIL[usuario.perfil]}</span>
          <form action={sair}>
            <button type="submit" title={`Sair (${usuario.nome})`}>Sair</button>
          </form>
        </MenuPrincipal>
      </header>
      <main>{children}</main>
      {/* Chavinha: mascote e comunicação interna, em todas as telas (gestor, 16/12/2026). */}
      <Suspense fallback={null}>
        <Chavinha eu={{ id: usuario.id, nome: usuario.nome }} gestor={gestor} />
      </Suspense>
    </>
  );
}
