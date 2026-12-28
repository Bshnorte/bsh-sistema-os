"use client";

import { useState } from "react";
import { linkBling } from "@/lib/revisao-ia";

export const reais = (v: number | null | undefined) => (v == null ? "sem valor" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

export function Abas<T extends string>({ rotulo, atual, mudar, abas }: { rotulo: string; atual: T; mudar: (a: T) => void; abas: [T, string, number?][] }) {
  return (
    <div className="pn-seg fc-abas" role="group" aria-label={rotulo}>
      {abas.map(([k, t, n]) => <button type="button" key={k} className={atual === k ? "on" : ""} aria-pressed={atual === k} onClick={() => mudar(k)} data-aba={k}>{t}{n != null && <em>{n}</em>}</button>)}
    </div>
  );
}

export function Copiar({ texto, rotulo }: { texto: string; rotulo: string }) {
  const [estado, setEstado] = useState("");
  return (
    <div className="fc-copiar">
      <pre data-teste="texto-copiar">{texto}</pre>
      <button type="button" className="fc-b" data-teste="copiar" onClick={() => navigator.clipboard.writeText(texto).then(() => setEstado("Copiado"), () => setEstado("Não consegui copiar. Selecione o texto."))}>{rotulo}</button>
      {estado && <small role="status">{estado}</small>}
    </div>
  );
}

/** O sistema ainda não muda o Bling daqui: diz o que fazer, na ordem, com o texto pronto. */
export function FaltaNoBling({ titulo, blingId, passos, linhas }: { titulo: string; blingId: number; passos: string[]; linhas?: string }) {
  return (
    <div className="fc-faixa az" data-teste="falta-bling">
      <p><strong>{titulo}</strong> <a href={linkBling(blingId)} target="_blank" rel="noreferrer">Abrir a OS no Bling</a></p>
      <ol>{passos.map((p) => <li key={p}>{p}</li>)}</ol>
      {linhas && <Copiar texto={linhas} rotulo="Copiar para o Bling" />}
    </div>
  );
}
