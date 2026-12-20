"use client";

import { useState } from "react";

// Modo Cliente (BSH Flow v1.0): rascunho para o consultor copiar e ajustar. Nada é enviado
// pelo sistema; o texto não tem custo, margem, fornecedor nem doadoras.
export function ModoCliente({ texto }: { texto: string }) {
  const [aberto, setAberto] = useState(false);
  const [valor, setValor] = useState(texto);
  const [copiado, setCopiado] = useState(false);
  if (!aberto) return <button type="button" className="secundario" onClick={() => setAberto(true)} data-teste="abrir-modo-cliente">💬 Modo Cliente (rascunho)</button>;
  return (
    <div className="modo-cliente" data-teste="modo-cliente">
      <p className="pequeno"><strong>Rascunho para o consultor.</strong> O sistema não envia nada: revise, ajuste e mande você mesmo, se fizer sentido. Sem custos, margens nem doadoras.</p>
      <textarea value={valor} onChange={(e) => setValor(e.target.value)} rows={14} />
      <div className="linha-botoes">
        <button type="button" onClick={async () => { await navigator.clipboard.writeText(valor); setCopiado(true); setTimeout(() => setCopiado(false), 2000); }}>{copiado ? "Copiado ✓" : "📋 Copiar"}</button>
        <button type="button" className="secundario" onClick={() => setValor(texto)}>Voltar ao texto sugerido</button>
        <button type="button" className="secundario" onClick={() => setAberto(false)}>Fechar</button>
      </div>
    </div>
  );
}
