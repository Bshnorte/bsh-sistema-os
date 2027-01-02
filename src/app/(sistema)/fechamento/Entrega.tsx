"use client";

import { useEffect, useState } from "react";
import { diaBr } from "@/lib/painel-filtros";
import { recomendar, type Condicao, type EntregaDaOs } from "@/lib/recomendacao-entrega";
import { recomendarData } from "./decisao-acoes";

// Data de entrega a propor, já ao abrir a OS (gestor, 01/01/2027, item 2). Trocar a condição não lê nada de novo: as
// contas vieram prontas. A data só vale quando o cliente aceita e a aprovação é registrada.

const NOMES: [Condicao, string][] = [["normal", "Sem pressa"], ["pressa", "Tem pressa"], ["adiantado", "Paga adiantado e pode esperar"]];

export function Recomendada({ x, condicao, mudar, hoje }: { x: EntregaDaOs; condicao: Condicao; mudar: (c: Condicao) => void; hoje: string }) {
  const r = recomendar(x, condicao, (iso) => diaBr(iso, hoje)), e = x.entrega;
  return (
    <>
      <p><strong data-teste="recomendada">{r.dia ? `Entrega recomendada: ${diaBr(r.dia, hoje)}` : "Sem data para recomendar"}</strong>{e?.primeira && e.primeira !== r.dia && <> · primeira data possível: <b data-teste="primeira">{diaBr(e.primeira, hoje)}</b></>}</p>
      <p data-teste="porque">{r.porque}{x.adianta && condicao !== "adiantado" && " Este cliente costuma pagar antes: ofereça."}</p>
      {e?.sugerida && <div className="pn-l fc-op" role="group" aria-label="O cliente">{NOMES.map(([c, t]) => <button type="button" key={c} className={condicao === c ? "on" : ""} aria-pressed={condicao === c} onClick={() => mudar(c)} data-val={c}>{t}</button>)}</div>}
    </>
  );
}

/** Na OS em negociação. Sem a resposta do servidor, some: a janela de aprovação confere de novo. */
export function EntregaDaOsAberta({ blingId, hoje }: { blingId: number; hoje: string }) {
  const [x, setX] = useState<EntregaDaOs | null | "lendo">("lendo"), [c, setC] = useState<Condicao>("normal");
  useEffect(() => {
    let vale = true;
    recomendarData(blingId).catch(() => null).then((r) => { if (vale) setX(r); });
    return () => { vale = false; };
  }, [blingId]);
  if (!x) return null;
  return <div className="fc-faixa fc-entrega" data-teste="entrega">{x === "lendo" ? <p role="status">Vendo a data de entrega na programação da oficina…</p> : <Recomendada x={x} condicao={c} mudar={setC} hoje={hoje} />}</div>;
}
