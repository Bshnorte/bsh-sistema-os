"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

type Item = { href: string; rotulo: string };

// Abas do topo no estilo do protótipo aprovado: a aba da tela atual fica destacada.
export function MenuPrincipal({ itens }: { itens: Item[] }) {
  const caminho = usePathname();
  const router = useRouter();
  // Gestor, 09/12: indo do Atendimento para Clientes, abre a ficha do cliente que está sendo atendido.
  const aoClicar = (href: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (href !== "/clientes" || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const id = (document.querySelector("[data-cliente-atual]") as HTMLElement | null)?.dataset.clienteAtual;
    if (!id) return;
    e.preventDefault();
    router.push(`/clientes/${id}`);
  };
  const ativo = (href: string) =>
    href === "/" ? caminho === "/" || caminho.startsWith("/atendimentos") : caminho.startsWith(href);
  return (
    <nav aria-label="Menu principal" className="abas">
      {itens.map((i) => (
        <Link key={i.href} href={i.href} onClick={aoClicar(i.href)} className={ativo(i.href) ? "ativa" : undefined} aria-current={ativo(i.href) ? "page" : undefined}>
          {i.rotulo}
        </Link>
      ))}
    </nav>
  );
}
