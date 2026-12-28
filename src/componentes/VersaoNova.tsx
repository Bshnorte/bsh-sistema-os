"use client";

import { useEffect, useState } from "react";

/**
 * Tela aberta de uma versão anterior do sistema: o servidor não reconhece mais o clique e o Next
 * marca a resposta com este cabeçalho. Vale para todas as telas. Não recarrega sozinho para não
 * perder o que a pessoa está escrevendo.
 */
const NAO_RECONHECIDA = "x-nextjs-action-not-found";

export function VersaoNova() {
  const [antiga, setAntiga] = useState(false);
  useEffect(() => {
    const original = window.fetch;
    const vigiado: typeof window.fetch = async (...args) => {
      const r = await original.apply(window, args);
      if (r.headers.get(NAO_RECONHECIDA) === "1") setAntiga(true);
      return r;
    };
    window.fetch = vigiado;
    return () => { if (window.fetch === vigiado) window.fetch = original; };
  }, []);
  if (!antiga) return null;
  return (
    <div className="versao-nova" role="alert" data-teste="versao-nova">
      <span><strong>O sistema foi atualizado e esta tela ficou antiga.</strong> O último clique pode não ter funcionado. Se estiver escrevendo algo, copie antes de atualizar.</span>
      <button type="button" onClick={() => window.location.reload()} data-teste="atualizar-versao">Atualizar a página</button>
    </div>
  );
}
