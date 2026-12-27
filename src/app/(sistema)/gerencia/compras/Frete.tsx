"use client";

import { useState } from "react";
import { reais } from "@/lib/compras";
import { useAcao } from "../../pcp/ui";
import { salvarFrete } from "./acoes";

export function Frete({ frete }: { frete: number }) {
  const { rodar, ocupado, balao } = useAcao(), [v, setV] = useState(String(frete).replace(".", ","));
  const n = Number(v.trim().replace(",", "."));
  return (
    <details className="of-cx" data-teste="frete"><summary>Custo de cada busca de peça: {reais(frete)}</summary>
      <p className="of-s">O sistema soma este valor para cada fornecedor da compra. Só vale a pena ir a mais um lugar quando a economia passa disso.</p>
      <form className="of-acoes" onSubmit={(e) => { e.preventDefault(); rodar(() => salvarFrete(n)); }}>
        <label htmlFor="av-frete">R$ por busca</label><input id="av-frete" inputMode="decimal" style={{ width: 90 }} value={v} onChange={(e) => setV(e.target.value)} />
        <button className="of-b p" disabled={ocupado || !v.trim() || !(n >= 0)} data-teste="salvar-frete">Salvar</button></form>{balao}
    </details>
  );
}
