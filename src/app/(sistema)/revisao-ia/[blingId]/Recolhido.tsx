"use client";

import { useState, type ReactNode } from "react";

// Bloco recolhido do relatório (gestor, 20/12/2026): o topo fica com a síntese e cada assunto abre
// com um toque. O conteúdo só é montado ao abrir (a vista explodida só carrega quando pedida).
export function Recolhido({ titulo, contagem, alerta, aberto, teste, children }: {
  titulo: string; contagem?: string; alerta?: boolean; aberto?: boolean; teste?: string; children: ReactNode;
}) {
  const [abriu, setAbriu] = useState(Boolean(aberto));
  return (
    <details className="cartao recolhido" open={aberto} data-teste={teste} onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) setAbriu(true); }}>
      <summary>
        <h2>{titulo}{contagem ? <span className={`recolhido-contagem${alerta ? " alerta" : ""}`}> ({contagem})</span> : null}</h2>
      </summary>
      {abriu && <div className="recolhido-corpo">{children}</div>}
    </details>
  );
}
