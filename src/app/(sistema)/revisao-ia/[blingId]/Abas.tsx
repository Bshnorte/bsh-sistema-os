"use client";

import { useState, type ReactNode } from "react";

// Abas do relatório (BSH Flow v1.0, gestor 20/12/2026): Resumo, Financeiro, Prazo, Cliente,
// Técnica e Hunter. O conteúdo de cada aba só é montado na primeira vez que ela abre.
type Aba = { id: string; titulo: string; nivel?: string; contagem?: string; painel: ReactNode };

export function Abas({ abas, inicial }: { abas: Aba[]; inicial: string }) {
  const [atual, setAtual] = useState(abas.some((a) => a.id === inicial) ? inicial : abas[0]?.id);
  const [vistas, setVistas] = useState<string[]>([atual]);
  const abrir = (id: string) => { setAtual(id); setVistas((v) => (v.includes(id) ? v : [...v, id])); };
  return (
    <section className="cartao abas-revisao" data-teste="abas-revisao">
      <div className="abas-botoes" role="tablist">
        {abas.map((a) => (
          <button key={a.id} type="button" role="tab" aria-selected={a.id === atual} data-teste={`aba-${a.id}`}
            className={`aba${a.id === atual ? " ativa" : ""}${a.nivel ? ` aba-nivel-${a.nivel}` : ""}`} onClick={() => abrir(a.id)}>
            {a.nivel && <span className="aba-ponto" aria-hidden />}{a.titulo}{a.contagem ? ` (${a.contagem})` : ""}
          </button>
        ))}
      </div>
      {abas.filter((a) => vistas.includes(a.id)).map((a) => (
        <div key={a.id} role="tabpanel" hidden={a.id !== atual} className="aba-painel">{a.painel}</div>
      ))}
    </section>
  );
}
