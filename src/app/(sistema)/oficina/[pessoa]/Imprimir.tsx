"use client";

import { useState } from "react";
import { imprimirOrcamento } from "../../pcp/termica-acoes";

/** 80 mm na térmica ou A4. Salva antes, para o papel sair igual à tela. Não finaliza nem muda a OS. */
export function Imprimir({ id, antes }: { id: number; antes?: () => Promise<boolean> }) {
  const [abre, setAbre] = useState(false), [texto, setTexto] = useState(""), [ocupado, setOcupado] = useState(false);
  const termica = async () => { setOcupado(true); setTexto(""); await antes?.(); const r = await imprimirOrcamento(id).catch(() => ({ texto: "Sem resposta do sistema. Tente de novo." })); setTexto(r.texto); setOcupado(false); };
  return <span className="orc-imp"><button type="button" className="of-b gd" aria-expanded={abre} onClick={() => { setAbre(!abre); setTexto(""); void antes?.(); }} data-teste="orc-imprimir">Imprimir</button>
    {abre && <span className="orc-imp-op"><button type="button" className="of-b gd" disabled={ocupado} onClick={() => void termica()} data-teste="orc-imp-80">Térmica 80 mm</button><a className="of-b gd" href={`/oficina/papel/${id}`} target="_blank" rel="noreferrer" data-teste="orc-imp-a4">Folha A4</a>{texto && <span role="status">{texto}</span>}</span>}</span>;
}
