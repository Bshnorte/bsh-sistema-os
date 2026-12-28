"use client";

import { useState } from "react";
import { useAcao } from "../../pcp/ui";
import { salvarCondicao } from "./acoes";

export type CondicaoSalva = { nome: string; condicao: string | null; dias: number | null };

/** Condição de pagamento de cada fornecedor (gestor, 28/12/2026): separa o que sai do caixa hoje do que vence depois. */
export function Condicoes({ lista }: { lista: CondicaoSalva[] }) {
  const faltam = lista.filter((f) => f.dias == null);
  return (
    <details className="of-cx" data-teste="condicoes"><summary>Condição de pagamento de cada fornecedor{faltam.length > 0 && <span className="of-tg a">falta em {faltam.length}</span>}</summary>
      <p className="of-s">Escreva como a loja paga e em quantos dias vence. Pago na hora é 0.</p>
      {lista.map((f) => <Linha key={`${f.nome}|${f.condicao}|${f.dias}`} f={f} />)}
    </details>
  );
}
function Linha({ f }: { f: CondicaoSalva }) {
  const { rodar, ocupado, balao } = useAcao(), [c, setC] = useState(f.condicao ?? ""), [d, setD] = useState(f.dias == null ? "" : String(f.dias));
  const mudou = c.trim() !== (f.condicao ?? "") || d.trim() !== (f.dias == null ? "" : String(f.dias));
  return (
    <form className="av-cond" onSubmit={(e) => { e.preventDefault(); rodar(() => salvarCondicao(f.nome, c, d.trim() ? Number(d) : null)); }}>
      <b>{f.nome}</b>
      <label>Como paga<input value={c} maxLength={60} placeholder="Ex.: Pix na retirada" onChange={(e) => setC(e.target.value)} data-teste={`condicao-${f.nome}`} /></label>
      <label>Vence em dias<input inputMode="numeric" value={d} placeholder="0" onChange={(e) => setD(e.target.value.replace(/\D/g, ""))} data-teste={`dias-${f.nome}`} /></label>
      <button className="of-b" disabled={ocupado || !mudou} data-teste={`salvar-condicao-${f.nome}`}>Salvar</button>{balao}
    </form>
  );
}
