"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

// Busca que roda sozinha enquanto a pessoa digita (pedido do gestor:
// menos cliques). Espera uma pausa curta para não consultar o Bling a
// cada letra (o limite do Bling é dividido com o Make).
export default function BuscaAutomatica({ inicial, placeholder }: { inicial: string; placeholder: string }) {
  const router = useRouter();
  const caminho = usePathname();
  // Depois de salvar uma OS, a confirmação continua na tela enquanto se busca o próximo cliente.
  const salva = useSearchParams().get("salva");
  const [texto, setTexto] = useState(inicial);
  const [buscando, iniciar] = useTransition();
  const ultimo = useRef(inicial.trim());

  useEffect(() => {
    const termo = texto.trim();
    if (termo === ultimo.current) return;
    if (termo.length > 0 && termo.length < 3) return;
    const espera = setTimeout(() => {
      ultimo.current = termo;
      const q = new URLSearchParams();
      if (termo) q.set("termo", termo);
      if (salva) q.set("salva", salva);
      const qs = q.toString();
      iniciar(() => router.replace(qs ? `${caminho}?${qs}` : caminho, { scroll: false }));
    }, 600);
    return () => clearTimeout(espera);
  }, [texto, caminho, router, salva]);

  return (
    <form className="busca" role="search" onSubmit={(e) => e.preventDefault()}>
      <input name="termo" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={placeholder}
        aria-label="Buscar" autoFocus autoComplete="off" />
      <span className="pequeno suave buscando" aria-live="polite">{buscando ? "Buscando…" : ""}</span>
    </form>
  );
}
