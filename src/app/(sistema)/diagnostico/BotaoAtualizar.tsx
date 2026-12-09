"use client";

import { useFormStatus } from "react-dom";

export default function BotaoAtualizar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} data-teste="atualizar-agora">
      {pending ? "Atualizando… (alguns segundos)" : "Atualizar agora"}
    </button>
  );
}
