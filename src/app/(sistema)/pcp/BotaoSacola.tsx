"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { PecasDaSacola } from "@/componentes/PecasDaSacola";
import type { SacolaDaOs } from "@/lib/pecas-da-os";
import { verSacola } from "./acoes";
import { Bolsa, Janela } from "./ui";

/** A sacola da OS, clicável em qualquer lista do PCP (gestor, 28/12/2026): abre as peças dela, só para consulta. Sem número, as peças já foram para a oficina. */
export function BotaoSacola({ id, os, n, cheia = false }: { id: number; os: string; n: number | null; cheia?: boolean }) {
  const [aberta, setAberta] = useState(false), [r, setR] = useState<{ dados?: SacolaDaOs; erro?: string } | null>(null);
  const abrir = () => {
    setAberta(true); setR(null);
    verSacola(id).then(setR).catch(() => setR({ erro: "Sem resposta do sistema. Confira a internet e tente de novo." }));
  };
  const nome = n != null ? `Ver as peças da sacola S${n}` : "Ver as peças separadas";
  return (
    <>
      <button type="button" className="of-sq" aria-label={`${nome}, OS ${os}`} title={nome} onClick={abrir} data-teste={`ver-sacola-${os}`}><Bolsa n={n} cheia={cheia} /></button>
      {/* Fora da tabela: cabeçalho preso na rolagem cobriria a janela. */}
      {aberta && createPortal(
        <Janela titulo={n != null ? `Sacola S${n}, OS ${os}` : `Peças separadas, OS ${os}`} fechar={() => setAberta(false)}>
          {!r ? <p className="of-s">Abrindo…</p> : r.dados ? <PecasDaSacola dados={r.dados} /> : <p className="of-r">{r.erro}</p>}
        </Janela>, document.querySelector(".of") ?? document.body)}
    </>
  );
}
