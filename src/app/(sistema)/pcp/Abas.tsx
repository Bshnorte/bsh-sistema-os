"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type Aba = { href: string; nome: string; n?: number };

export function Abas({ abas }: { abas: Aba[] }) {
  const caminho = usePathname();
  if (!abas.length) return null;
  return (
    <nav className="of-abas" aria-label="Telas do setor">
      {abas.map((a) => <Link key={a.href} href={a.href} aria-current={caminho === a.href ? "page" : undefined}>{a.nome}{a.n ? <i>{a.n}</i> : null}</Link>)}
    </nav>
  );
}
