"use client";

import { useFormStatus } from "react-dom";

export default function BotaoImportar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} data-teste="importar-teste">
      {pending ? "Importando e medindo… (pode levar 1 minuto)" : "Importar 10 OS do Bling (teste)"}
    </button>
  );
}
