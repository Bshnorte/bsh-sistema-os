"use client";

import { useActionState } from "react";
import { gravarLocais } from "../acoes";

export default function Gravar() {
  const [r, gravar, gravando] = useActionState(gravarLocais, null);
  return (
    <form action={gravar}>
      <label htmlFor="copia">Uma linha por prateleira, no formato <strong>b-04=95019,95002</strong></label>
      <textarea id="copia" name="copia" rows={8} required />
      <p><button type="submit" disabled={gravando}>{gravando ? "Gravando…" : "Gravar localizações"}</button></p>
      {r && <p role="status" data-teste="resultado-locais">{r.erro ?? `${r.gravadas} OS gravadas${r.fora ? `; ${r.fora} ficaram de fora (OS não encontrada ou número repetido)` : ""}.`}</p>}
    </form>
  );
}
