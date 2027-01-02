"use client";

import { useEffect, useRef, useState } from "react";
import { Desenho } from "../../[pessoa]/EscolherNoDesenho";
import { canalDaVista, type Recado } from "../../[pessoa]/OrcVista";

export function VistaNaJanela({ id, versao, n }: { id: number; versao: string; n: string }) {
  const [v, setV] = useState(versao), [marcadas, setMarcadas] = useState<string[]>([]), [ligada, setLigada] = useState(false), canal = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    const c = new BroadcastChannel(canalDaVista(id)); canal.current = c;
    c.onmessage = (e: MessageEvent<Recado>) => { if (e.data.tipo === "estado") { setLigada(true); setMarcadas(e.data.marcadas); if (e.data.versao) setV(e.data.versao); } };
    c.postMessage({ tipo: "oi" } satisfies Recado);
    return () => { c.close(); canal.current = null; };
  }, [id]);
  return (
    <div className="of orc-janela" data-teste="vista-janela">
      <p><b>OS {n}</b> <span className={ligada ? "of-s" : "of-am"}>{ligada ? "Toque na peça: ela entra no orçamento aberto na outra janela." : "O orçamento desta OS não está aberto neste computador. Aqui dá só para consultar."}</span></p>
      <Desenho key={v} versao={v} marcadas={marcadas} escolher={(peca) => canal.current?.postMessage({ tipo: "peca", peca } satisfies Recado)} cheio />
    </div>
  );
}
