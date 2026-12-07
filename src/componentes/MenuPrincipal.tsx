"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; rotulo: string };

// Abas do topo no estilo do protótipo aprovado: a aba da tela atual fica destacada.
export function MenuPrincipal({ itens }: { itens: Item[] }) {
  const caminho = usePathname();
  const ativo = (href: string) =>
    href === "/" ? caminho === "/" || caminho.startsWith("/atendimentos") : caminho.startsWith(href);
  return (
    <nav aria-label="Menu principal" className="abas">
      {itens.map((i) => (
        <Link key={i.href} href={i.href} className={ativo(i.href) ? "ativa" : undefined} aria-current={ativo(i.href) ? "page" : undefined}>
          {i.rotulo}
        </Link>
      ))}
    </nav>
  );
}
