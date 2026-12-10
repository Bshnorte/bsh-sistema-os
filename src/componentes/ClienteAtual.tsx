"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Cliente atual (gestor, 10/12): o cliente que está sendo atendido fica
// lembrado entre as telas (Atendimento e Clientes) até alguém limpar.
// Fica só nesta aba do navegador (sessionStorage): nada vai para o banco.

export type ClienteLembrado = { id: string; nome: string };

const CHAVE = "bsh:cliente-atual";
export const EVENTO_CLIENTE_ATUAL = "bsh:cliente-atual";

export function lerClienteAtual(): ClienteLembrado | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(CHAVE) ?? "null");
    return v && typeof v.id === "string" && typeof v.nome === "string" ? v : null;
  } catch {
    return null;
  }
}

function avisar() {
  window.dispatchEvent(new Event(EVENTO_CLIENTE_ATUAL));
}

export function guardarClienteAtual(c: ClienteLembrado) {
  const atual = lerClienteAtual();
  if (atual?.id === c.id && atual.nome === c.nome) return;
  try { sessionStorage.setItem(CHAVE, JSON.stringify(c)); } catch { /* navegador sem armazenamento: segue sem lembrar */ }
  avisar();
}

export function esquecerClienteAtual() {
  if (!lerClienteAtual()) return;
  try { sessionStorage.removeItem(CHAVE); } catch { /* idem */ }
  avisar();
}

/** Marca o cliente mostrado nesta tela como o cliente atual. */
export function LembrarCliente({ id, nome }: ClienteLembrado) {
  useEffect(() => { guardarClienteAtual({ id, nome }); }, [id, nome]);
  return <span hidden data-cliente-atual={id} />;
}

/** Atendimento terminou (OS salva): a próxima tela começa sem cliente. */
export function EsquecerCliente() {
  useEffect(() => { esquecerClienteAtual(); }, []);
  return null;
}

/**
 * Tela vazia (Atendimento ou Clientes sem busca) com um cliente lembrado:
 * volta direto para esse cliente.
 */
export function VoltarAoCliente({ para }: { para: "atendimento" | "clientes" }) {
  const router = useRouter();
  useEffect(() => {
    const c = lerClienteAtual();
    if (c) router.replace(para === "clientes" ? `/clientes/${c.id}` : `/?cliente=${c.id}`);
  }, [para, router]);
  return null;
}

/** Link que limpa o cliente atual antes de ir (Trocar cliente, Novo atendimento, Buscar outro). */
export function LinkLimparCliente({ href, className, children, teste }: { href: string; className?: string; children: React.ReactNode; teste?: string }) {
  return (
    <Link href={href} className={className} data-teste={teste} onClick={() => esquecerClienteAtual()}>
      {children}
    </Link>
  );
}
