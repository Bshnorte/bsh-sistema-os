"use client";

import { useEffect, useRef, useState } from "react";
import { type ConfigDecisao } from "@/lib/decisao";
import { linkBling } from "@/lib/revisao-ia";
import type { Envio } from "./dados";
import { gravarDeNovo, levarAoBling, mudarDecisao } from "./decisao-acoes";

const ESPERA = 30_000, VEZES = 10;
/** Em que pé está a gravação no Bling. Registrado aqui nunca aparece como gravado lá. */
export function NoBling({ tipo, id, blingId, envio, erro, mudou }: { tipo: "aprovacao" | "recusa"; id: number; blingId: number; envio: Envio; erro: string | null; mudou: (e: { envio: Envio; erro: string | null }) => void }) {
  const [tentou, setTentou] = useState(false), [aviso, setAviso] = useState("");
  const avisar = useRef(mudou);
  useEffect(() => { avisar.current = mudou; });
  useEffect(() => {
    if (envio !== "fila") return;
    let vale = true, t: ReturnType<typeof setTimeout>;
    const ir = async (n: number) => {
      const r = await levarAoBling(tipo, id, blingId).catch(() => null);
      if (!vale) return;
      if (r && r.envio !== "fila") return avisar.current(r);
      setTentou(true);
      if (n < VEZES) t = setTimeout(() => void ir(n + 1), ESPERA);
    };
    void ir(1);
    return () => { vale = false; clearTimeout(t); };
  }, [tipo, id, blingId, envio]);
  const denovo = async () => {
    const r = await gravarDeNovo(tipo, id).catch(() => ({ ok: false, erro: "Sem conexão. Tente de novo." }));
    if (r.ok) { setTentou(false); setAviso(""); mudou({ envio: "fila", erro: null }); } else setAviso(r.erro ?? "Não consegui agora.");
  };
  const abrir = <a href={linkBling(blingId)} target="_blank" rel="noreferrer">Abrir a OS no Bling</a>;
  return (
    <div data-teste="no-bling-estado" data-envio={envio}>
      {envio === "fila" && <p role="status">{tentou ? <><strong>Ainda não entrou no Bling.</strong> O registro está guardado e o sistema tenta de novo sozinho.</> : "Gravando no Bling…"}</p>}
      {envio === "feito" && <p role="status"><strong>Gravado e conferido no Bling.</strong> {abrir}</p>}
      {envio === "divergente" && <p role="alert"><strong className="pn-verm">Não foi confirmado no Bling.</strong> {erro} {abrir} <button type="button" className="fc-link" onClick={denovo} data-teste="gravar-de-novo">Gravar de novo</button></p>}
      {aviso && <p className="pn-verm" role="alert">{aviso}</p>}
    </div>
  );
}

/** O gestor liga a aprovação direta no Bling: para OS escolhidas (teste) ou para todas. */
export function ChaveDaDecisao({ c, mudou }: { c: ConfigDecisao; mudou: () => void }) {
  const [modo, setModo] = useState(c.modo), [nums, setNums] = useState(c.so_os.join(", ")), [erro, setErro] = useState(""), [salvando, setSalvando] = useState(false);
  const salvar = async () => {
    setSalvando(true); setErro("");
    const r = await mudarDecisao(modo, nums).catch(() => ({ ok: false as const, erro: "Sem conexão. Tente de novo." }));
    setSalvando(false);
    if (r.ok) mudou(); else setErro(r.erro);
  };
  return (
    <details className="fc-decisao" data-teste="chave-decisao">
      <summary>Aprovação direto no Bling: <strong>{c.modo === "todas" ? "ligada" : c.modo === "escolhidas" ? `só em teste (OS ${c.so_os.join(", ")})` : "desligada"}</strong></summary>
      <div className="pn-l fc-op" role="group" aria-label="Aprovação direto no Bling">{([["desligado", "Desligada"], ["escolhidas", "Só OS de teste"], ["todas", "Todas as OS"]] as const).map(([k, t]) => <button type="button" key={k} className={modo === k ? "on" : ""} aria-pressed={modo === k} onClick={() => setModo(k)} data-val={k}>{t}</button>)}
        {modo === "escolhidas" && <label>Número das OS <input type="text" value={nums} onChange={(e) => setNums(e.target.value)} data-teste="so-os" /></label>}
        <button type="button" className="fc-b ok" disabled={salvando} onClick={salvar} data-teste="salvar-decisao">{salvando ? "Salvando…" : "Salvar"}</button></div>
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
    </details>
  );
}
