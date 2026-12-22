"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { marcarPecaUsada } from "./acoes";

/** Botão "Usei esta peça" / "Desfazer". */
export default function BotaoUsei({ os, codigo, usada, destino = null, aoMarcar }: { os: number; codigo: string; usada: boolean; destino?: number | null; aoMarcar?: () => void }) {
  const router = useRouter();
  const [enviando, iniciar] = useTransition();
  const [erro, setErro] = useState("");
  return (
    <span className="botao-usei">
      <button
        type="button"
        className={usada ? "secundario pequeno" : "pequeno"}
        disabled={enviando}
        data-teste={usada ? "desfazer-usei" : "usei-peca"}
        onClick={() =>
          iniciar(async () => {
            setErro("");
            const r = await marcarPecaUsada(os, codigo, !usada, destino);
            if (r.erro) setErro(r.erro);
            else {
              router.refresh();
              aoMarcar?.();
            }
          })
        }
      >
        {enviando ? "…" : usada ? "Desfazer" : "Usei esta peça"}
      </button>
      {erro && <span className="mensagem erro pequeno" role="alert">{erro}</span>}
    </span>
  );
}
