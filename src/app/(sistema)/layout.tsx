import Link from "next/link";
import { headers } from "next/headers";
import { usuarioAtual, NOME_PERFIL, TELAS_PCP } from "@/lib/usuario";
import { podeInventario } from "@/lib/inventario-servidor";
import { podeUsarHunter } from "@/lib/hunter-acesso";
import { sair } from "@/app/login/acoes";
import { Suspense } from "react";
import { GuardaPcp } from "@/componentes/GuardaPcp";
import { MenuPrincipal } from "@/componentes/MenuPrincipal";
import { Chavinha } from "@/componentes/Chavinha";
import { VersaoNova } from "@/componentes/VersaoNova";

// Tudo aqui depende de quem está logado: nunca pré-gerar no build.
export const dynamic = "force-dynamic";

export default async function LayoutSistema({ children }: { children: React.ReactNode }) {
  const usuario = await usuarioAtual();
  const gestor = usuario.perfil === "gestor";
  const pcp = usuario.perfil === "pcp";
  // Inventário (29/12/2026): o gestor e quem ele liberou.
  const inventario = (await podeInventario(usuario)) ? [{ href: "/inventario", rotulo: "Inventário" }] : [];
  // Hunter (29/12/2026): o gestor e os vendedores que ele liberou.
  const hunter = !gestor && (await podeUsarHunter(usuario)) ? [{ href: "/hunter", rotulo: "Hunter" }] : [];
  const caminho = (await headers()).get("x-caminho") ?? "/";
  const telaLiberada = !pcp || TELAS_PCP.some((t) => caminho === t || caminho.startsWith(`${t}/`));
  return (
    <>
      <VersaoNova />
      <header className="topo">
        <Link href="/" className="marca">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-bshnorte.png" alt="BSH Norte" width={355} height={79} />
          <span>Sistema de OS</span>
        </Link>
        <MenuPrincipal
          itens={pcp ? [{ href: "/", rotulo: "Início" }, { href: "/pcp", rotulo: "PCP" }, { href: "/oficina", rotulo: "Oficina" }, ...inventario, { href: "/conta", rotulo: "Minha conta" }] : [
            { href: "/", rotulo: "Atendimento" },
            { href: "/painel", rotulo: "Painel" },
            { href: "/fechamento", rotulo: "Fechamento" },
            { href: "/consultor", rotulo: "Consultor" },
            { href: "/bling-gravar", rotulo: "Gravar no Bling" },
            { href: "/clientes", rotulo: "Clientes" },
            ...(gestor ? [] : [{ href: "/agenda-oficina", rotulo: "Agenda da oficina" }]),
            { href: "/cotacao", rotulo: "Cotação rápida" },
            { href: "/makita", rotulo: "Makita / Bling" },
            ...(gestor ? [{ href: "/pcp", rotulo: "PCP" }, { href: "/oficina", rotulo: "Oficina" }, { href: "/gerencia", rotulo: "Gerência" }, { href: "/mapa-vivo", rotulo: "Mapa vivo" }, { href: "/assistente", rotulo: "Assistente" }, { href: "/hunter", rotulo: "Hunter" }, { href: "/biblioteca", rotulo: "Biblioteca" }, { href: "/ia", rotulo: "IA" }, { href: "/usuarios", rotulo: "Usuários" }, { href: "/diagnostico", rotulo: "Diagnóstico" }] : []),
            ...hunter,
            ...inventario,
            { href: "/conta", rotulo: "Minha conta" },
          ]}
        >
          <span className="quem" title={`${usuario.nome} · ${NOME_PERFIL[usuario.perfil]}`}>{usuario.nome} · {NOME_PERFIL[usuario.perfil]}</span>
          <form action={sair}>
            <button type="submit" title={`Sair (${usuario.nome})`}>Sair</button>
          </form>
        </MenuPrincipal>
      </header>
      <main>{pcp ? <GuardaPcp telas={TELAS_PCP} liberada={telaLiberada} inicio={<InicioPcp nome={usuario.nome} />}>{telaLiberada ? children : null}</GuardaPcp> : children}</main>
      {/* Chavinha: mascote e comunicação interna, em todas as telas (gestor, 16/12/2026). */}
      <Suspense fallback={null}>
        <Chavinha eu={{ id: usuario.id, nome: usuario.nome }} gestor={gestor} />
      </Suspense>
    </>
  );
}

// Perfil PCP (16/12/2026): Chavinha e, desde 25/12/2026, o PCP e a Oficina. As outras telas não abrem.
function InicioPcp({ nome }: { nome: string }) {
  return (
    <div className="cartao" data-teste="inicio-pcp">
      <h1>Olá, {nome.split(" ")[0]}</h1>
      <p><Link href="/pcp" className="botao">Abrir o PCP</Link> <Link href="/oficina" className="botao secundario">Abrir a Oficina</Link></p>
      <p>Aqui você também conversa com a loja pela <strong>Chavinha</strong>: toque no mascote no canto de baixo, à direita.</p>
      <ul>
        <li>Mande mensagem para uma pessoa ou um setor (Oficina, Vendas, Gestor…), cole prints com Ctrl+V.</li>
        <li>Mensagem <strong>crítica</strong> trava a tela até você responder; as outras ficam lembrando até a resposta.</li>
      </ul>
      <p className="suave pequeno">Deixe esta aba aberta para receber os avisos. As telas com valores de venda não abrem para o perfil PCP.</p>
    </div>
  );
}
