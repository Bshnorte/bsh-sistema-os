"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { EVENTO_CLIENTE_ATUAL, esquecerClienteAtual, lerClienteAtual, type ClienteLembrado } from "./ClienteAtual";

type Item = { href: string; rotulo: string };

// Abas do topo no estilo do protótipo aprovado: a aba da tela atual fica destacada.
// Gestor, 10/12: o cliente em atendimento fica lembrado entre Atendimento e
// Clientes; o topo mostra quem é e tem o botão para limpar e buscar outro.
// Gestor, 14/12: cliente, usuário e Sair ficam juntos à direita (nada se sobrepõe às abas).
export function MenuPrincipal({ itens, children }: { itens: Item[]; children?: React.ReactNode }) {
  const caminho = usePathname();
  const router = useRouter();
  const [cliente, setCliente] = useState<ClienteLembrado | null>(null);
  useEffect(() => {
    const ler = () => setCliente(lerClienteAtual());
    ler();
    window.addEventListener(EVENTO_CLIENTE_ATUAL, ler);
    return () => window.removeEventListener(EVENTO_CLIENTE_ATUAL, ler);
  }, [caminho]);

  const destino = (href: string) => {
    if (!cliente) return href;
    if (href === "/clientes") return `/clientes/${cliente.id}`;
    if (href === "/") return `/?cliente=${cliente.id}`;
    return href;
  };
  const ativo = (href: string) =>
    href === "/" ? caminho === "/" || caminho.startsWith("/atendimentos") : caminho.startsWith(href);
  const limpar = () => {
    esquecerClienteAtual();
    if (caminho.startsWith("/clientes")) router.push("/clientes");
    else if (caminho === "/" || caminho.startsWith("/atendimentos")) router.push("/");
  };
  // prefetch={false}: as telas são todas dinâmicas e a pré-carga não traz nada pronto; eram ~30 pedidos por página aberta.
  return (
    <>
      <nav aria-label="Menu principal" className="abas">
        {itens.map((i) => (
          <Link key={i.href} href={destino(i.href)} prefetch={false} className={ativo(i.href) ? "ativa" : undefined} aria-current={ativo(i.href) ? "page" : undefined}>
            {i.rotulo}
          </Link>
        ))}
      </nav>
      <div className="topo-direita">
        {cliente && (
          <span className="cliente-atual" data-teste="cliente-atual">
            <span className="rotulo">Cliente:</span>
            <Link href={`/clientes/${cliente.id}`} prefetch={false} title={`${cliente.nome} (abrir a ficha)`}>{cliente.nome}</Link>
            <button type="button" onClick={limpar} title="Limpar o cliente e buscar outro" data-teste="limpar-cliente">✕ Limpar</button>
          </span>
        )}
        {children}
      </div>
    </>
  );
}
