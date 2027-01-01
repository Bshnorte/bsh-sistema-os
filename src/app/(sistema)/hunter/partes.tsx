"use client";

import Link from "next/link";
import { chaveSituacao } from "@/lib/padronizacao";
import { linkBling } from "@/lib/revisao-ia";
import type { Parada } from "./dados";

/** O nome padrão é do gestor: quem só usa o Hunter não recebe o link. */
export const NomePadrao = ({ gestor }: { gestor: boolean }) => (gestor ? <Link href="/hunter/padronizar">Nome padrão</Link> : <>Nome padrão (com o gestor)</>);

// Pedaços usados nos 4 jeitos de buscar do Hunter.
export const situacao = (s: string) => { const t = s.trim().toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
export const dias = (m: Pick<Parada, "dias">) => (m.dias == null ? "—" : `${m.dias.toLocaleString("pt-BR")} dias`);

export function contar<T>(lista: T[], chave: (x: T) => string, nome: (x: T) => string) {
  const g = new Map<string, { chave: string; nome: string; qtd: number }>();
  for (const x of lista) {
    const a = g.get(chave(x)) ?? { chave: chave(x), nome: nome(x), qtd: 0 };
    a.qtd += 1;
    g.set(a.chave, a);
  }
  return [...g.values()].sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome));
}

export function Opcao({ ativo, onClick, children, qtd, desligada, teste }: { ativo: boolean; onClick: () => void; children: React.ReactNode; qtd?: number; desligada?: boolean; teste?: string }) {
  return (
    <button type="button" className="hopcao" aria-pressed={ativo} onClick={onClick} disabled={desligada} data-opcao={teste}>
      {children}{qtd != null && <small> {qtd}</small>}
    </button>
  );
}

/** Situações com máquina na loja, na ordem das doadoras (Sucata e Teste separadas, como no Bling). */
export function situacoesDe(maquinas: Parada[]) {
  const ordem = new Map(maquinas.map((m) => [chaveSituacao(m.situacao), m.prioridade]));
  return contar(maquinas, (m) => chaveSituacao(m.situacao), (m) => situacao(m.situacao)).sort((a, b) => ordem.get(a.chave)! - ordem.get(b.chave)! || b.qtd - a.qtd);
}

/** O Bling não envia o campo Localização ao sistema (conferido em 22/12/2026): o local vem da cópia; o link abre a OS lá. */
export function Localizacao({ os, local }: { os: number; local: string }) {
  return <p className="hlocal"><strong>Localização:</strong> <Local local={local} /> <a href={linkBling(os)} target="bling-os" data-teste="ver-local">{local ? "conferir" : "ver"} na OS do Bling</a></p>;
}

/** Prateleira da máquina, sempre visível: sem local cadastrado, avisa. */
export function Local({ local }: { local: string }) {
  return <span className={`hprateleira${local ? "" : " vazia"}`} data-teste="local">{local || "sem local"}</span>;
}
