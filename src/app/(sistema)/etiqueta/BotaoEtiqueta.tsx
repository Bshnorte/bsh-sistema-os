"use client";

import { useEffect, useState } from "react";
import { acompanharEtiqueta, reimprimirEtiqueta, type Reimpressao } from "./acoes";

/** Botão "Reimprimir etiqueta" (só a etiqueta na Argox, sem boas-vindas) com o resultado ao lado. */
export default function BotaoEtiqueta({ blingId, numero, compacto = false }: { blingId: number; numero: string; compacto?: boolean }) {
  const [r, setR] = useState<Reimpressao | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [voltas, setVoltas] = useState(0);

  useEffect(() => {
    if (!r?.id || r.estado !== "na_fila" || voltas >= 15) return;
    const t = setTimeout(async () => {
      try { setR(await acompanharEtiqueta(r.id as string)); } catch { /* tenta de novo no próximo ciclo */ }
      setVoltas((v) => v + 1);
    }, 2000);
    return () => clearTimeout(t);
  }, [r, voltas]);

  async function imprimir() {
    setOcupado(true);
    setVoltas(0);
    setR({ id: null, estado: "enviando", texto: "Enviando para a Argox…" });
    try { setR(await reimprimirEtiqueta(blingId)); }
    catch { setR({ id: null, estado: "falhou", texto: "Não imprimiu", detalhe: "Erro ao falar com o sistema. Tente de novo." }); }
    finally { setOcupado(false); }
  }

  const esgotou = r?.estado === "na_fila" && voltas >= 15;
  const classe = !r ? "" : r.estado === "impressa" ? "ok" : r.estado === "na_fila" || r.estado === "enviando" ? "espera" : "erro";
  return (
    <span className={`etiqueta-reimp${compacto ? " compacto" : ""}`} data-teste="etiqueta">
      <button type="button" className={compacto ? "doc" : "secundario"} onClick={imprimir} disabled={ocupado || r?.estado === "enviando"}
        title={`Reimprimir a etiqueta da OS ${numero} na Argox (sem reenviar boas-vindas)`} aria-label={`Reimprimir etiqueta da OS ${numero}`} data-teste="reimprimir-etiqueta">
        🏷️{compacto ? "" : " Reimprimir etiqueta"}
      </button>
      {r && (
        <span className={`estado-etiqueta ${classe}`} role="status" title={r.detalhe ?? ""} data-teste="estado-etiqueta" data-estado={r.estado}>
          {r.estado === "impressa" ? "✓ " : classe === "erro" ? "✗ " : "⏳ "}
          {esgotou ? "Ainda na fila: confira o computador da Argox. Se não sair em 10 min, o pedido vence sozinho." : r.texto}
          {r.detalhe && classe === "erro" ? <><br /><small data-teste="motivo-etiqueta">{r.detalhe}</small></> : null}
        </span>
      )}
    </span>
  );
}
