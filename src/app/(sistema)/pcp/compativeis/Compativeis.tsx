"use client";

import { useState } from "react";
import { useAcao } from "../ui";
import { responderCompativel, sugerirCompativel } from "./acoes";

export type Compativel = { id: number; original: string; compativel: string; nome: string; marca: string; motivo: string; sugerida_por: string; situacao: "janderson" | "marcus" | "aprovada" | "nao_serve" };
const VAZIA = { original: "", compativel: "", nome: "", marca: "Bosch", motivo: "" };
const chave = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");

export function Compativeis({ lista, gestor }: { lista: Compativel[]; gestor: boolean }) {
  const { rodar, ocupado, balao } = useAcao();
  const [busca, setBusca] = useState(""), [f, setF] = useState(VAZIA);
  const b = chave(busca), l = lista.filter((c) => !b || [c.original, c.compativel, c.nome].some((t) => chave(t).includes(b)));
  const campo = (k: keyof typeof VAZIA, rotulo: string) => <input aria-label={rotulo} placeholder={rotulo} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />;
  const bloco = (titulo: string, sit: Compativel["situacao"], vazio: string) => {
    const x = l.filter((c) => c.situacao === sit);
    if (!x.length && sit === "nao_serve") return null;
    const responde = sit === "janderson" || (sit === "marcus" && gestor);
    return (
      <section className="of-cx" data-teste={`compat-${sit}`}><h2>{titulo} ({x.length})</h2>
        {!x.length && <p className="of-s">{vazio}</p>}
        <ul className="of-lista">{x.map((c) => (
          <li key={c.id}><span><b>{c.compativel}</b> no lugar de <b>{c.original}</b> {c.nome}{c.marca && `, ${c.marca}`}<small>{c.motivo}. Sugerida por {c.sugerida_por}</small></span>
            {responde && <span className="of-acoes"><button type="button" className="of-b ok" disabled={ocupado} onClick={() => rodar(() => responderCompativel(c.id, true))}>{sit === "marcus" ? "Aprovar" : "Serve"}</button><button type="button" className="of-b v" disabled={ocupado} onClick={() => rodar(() => responderCompativel(c.id, false))}>Não serve</button></span>}
          </li>
        ))}</ul>
      </section>
    );
  };
  return (
    <>
      <section className="of-cx"><h2>Sugerir uma peça compatível</h2>
        <form className="of-form" onSubmit={(e) => { e.preventDefault(); rodar(() => sugerirCompativel(f), () => setF(VAZIA)); }}>
          {campo("original", "Código original")}{campo("compativel", "Código da compatível")}{campo("nome", "Nome da peça")}
          <select aria-label="Marca" value={f.marca} onChange={(e) => setF({ ...f, marca: e.target.value })}>{["Bosch", "Makita", "Skil", "DeWalt", "Outra"].map((m) => <option key={m}>{m}</option>)}</select>
          {campo("motivo", "Por que serve")}<button className="of-b p" disabled={ocupado || !f.original.trim() || !f.compativel.trim() || !f.motivo.trim()}>Sugerir</button>
        </form>
      </section>
      <input className="of-busca" type="search" aria-label="Procurar" placeholder="Procurar pelo código ou nome" value={busca} onChange={(e) => setBusca(e.target.value)} />
      {bloco("Esperando o Janderson", "janderson", "Nenhuma.")}
      {bloco("Esperando o Marcus", "marcus", "Nenhuma.")}
      {bloco("Aprovadas", "aprovada", "Ainda não há compatível aprovada.")}
      {bloco("Não servem", "nao_serve", "")}
      {balao}
    </>
  );
}
