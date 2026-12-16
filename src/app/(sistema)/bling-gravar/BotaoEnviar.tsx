"use client";

import { useFormStatus } from "react-dom";

/** Botão que trava enquanto envia (evita clique duplo = OS duplicada). */
export default function BotaoEnviar({ texto, enviando, teste, secundario }: { texto: string; enviando: string; teste: string; secundario?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} data-teste={teste} className={secundario ? "secundario" : undefined}>
      {pending ? enviando : texto}
    </button>
  );
}
