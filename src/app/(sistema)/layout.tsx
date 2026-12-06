import Link from "next/link";
import { usuarioAtual, NOME_PERFIL } from "@/lib/usuario";
import { sair } from "@/app/login/acoes";

export default async function LayoutSistema({ children }: { children: React.ReactNode }) {
  const usuario = await usuarioAtual();
  const gestor = usuario.perfil === "gestor";
  return (
    <>
      <header className="topo">
        <Link href="/" className="marca">Sistema de OS · BSH Norte</Link>
        <nav aria-label="Menu principal">
          <Link href="/">Início</Link>
          {gestor && <Link href="/usuarios">Usuários</Link>}
          {gestor && <Link href="/diagnostico">Diagnóstico</Link>}
          <Link href="/conta">Minha conta</Link>
        </nav>
        <span className="quem">{usuario.nome} · {NOME_PERFIL[usuario.perfil]}</span>
        <form action={sair}>
          <button type="submit">Sair</button>
        </form>
      </header>
      <main>{children}</main>
    </>
  );
}
