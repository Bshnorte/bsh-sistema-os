"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { marcarPecaUsada } from "./acoes";

/** Botão "Usei esta peça" / "Desfazer". */
export default function BotaoUsei({ os, codigo, usada, destino = null, aoMarcar }: { os: number; codigo: string; usada: boolean; destino?: number | null; aoMarcar?: () => void }) {
  const router = useRouter();
  const [enviando, iniciar] = useTransition();
  const [erro, setErro] = useState("");
  const [anotar, setAnotar] = useState("");
  const concluir = () => {
    setAnotar("");
    router.refresh();
    aoMarcar?.();
  };
  // Enquanto o Bling não é escrito sozinho, a tela espera a pessoa anotar na OS doadora.
  if (anotar)
    return (
      <span className="botao-usei">
        <span className="mensagem aviso pequeno" role="status">{anotar}</span>
        <button type="button" className="secundario pequeno" onClick={concluir}>Já anotei</button>
      </span>
    );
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
            else if (r.anotar) setAnotar(r.anotar);
            else concluir();
          })
        }
      >
        {enviando ? "…" : usada ? "Desfazer" : "Usei esta peça"}
      </button>
      {erro && <span className="mensagem erro pequeno" role="alert">{erro}</span>}
    </span>
  );
}
