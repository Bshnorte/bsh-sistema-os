"use client";

import { useState } from "react";
import type { SacolaParada } from "@/lib/sacolas-servidor";
import { desfazerSacola, sacolaUsada } from "../acoes";
import { Bolsa, useAcao, Vivo } from "../ui";

const espera = (h: number) => (h < 1 ? "agora há pouco" : h < 24 ? `há ${h} h` : `há ${Math.floor(h / 24)} dia${h < 48 ? "" : "s"}`);

function Cartao({ s, acao }: { s: SacolaParada; acao: ReturnType<typeof useAcao> }) {
  const [voltou, setVoltou] = useState<Set<string>>(new Set());
  const [nota, setNota] = useState("");
  const faltam = s.pecas.filter((p) => !voltou.has(p.chave)), chaves = s.pecas.filter((p) => voltou.has(p.chave)).map((p) => p.chave);
  const marcar = (k: string) => setVoltou((v) => { const n = new Set(v); if (!n.delete(k)) n.add(k); return n; });
  return (
    <section className={`of-cx${s.horas >= 24 ? " r" : ""}`} data-teste={`sacola-${s.n}`}>
      <div className="of-entre">
        <h2>OS {s.n}, {s.maq}</h2>
        {s.sacola != null ? <span className="of-sq" role="img" aria-label={`Sacola S${s.sacola}`}><Bolsa n={s.sacola} cheia={false} /></span> : <span className="of-tg a">Peças na oficina</span>}
      </div>
      <p>{s.cli}. No Bling: <b>{s.situacao}</b> <span className={`of-tg${s.horas >= 24 ? " r" : ""}`}>esperando {espera(s.horas)}</span></p>
      <p className="of-s">Marque cada peça que voltou para o estoque principal.</p>
      <ul className="of-lista">
        {s.pecas.map((p) => (
          <li key={p.chave}><label className="of-volta"><input type="checkbox" checked={voltou.has(p.chave)} onChange={() => marcar(p.chave)} /><b>{p.codigo}</b><span>{p.nome}</span><span>{String(p.qtd).replace(".", ",")} un.</span><span className="of-s">{p.origem}</span></label></li>
        ))}
      </ul>
      <form className="of-acoes of-volta-f" onSubmit={(e) => { e.preventDefault(); acao.rodar(() => desfazerSacola(s.id, chaves, nota)); }}>
        {faltam.length > 0 && <input aria-label="O que houve com a peça que não voltou" placeholder="Alguma não voltou? Conte o que houve" maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} />}
        <button className="of-b ok" disabled={acao.ocupado || (faltam.length > 0 && !nota.trim())} data-teste="desfazer">{faltam.length && nota.trim() ? `Confirmar: ${faltam.length} não ${faltam.length > 1 ? "voltaram" : "voltou"}` : "Tudo de volta ao estoque"}</button>
        {!s.semUso && <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => acao.rodar(() => sacolaUsada(s.id))}>As peças foram usadas no conserto</button>}
      </form>
    </section>
  );
}

export function Sacolas({ lista }: { lista: SacolaParada[] }) {
  const acao = useAcao();
  return (
    <>
      <Vivo />
      {!lista.length && <section className="of-cx"><p>Nenhuma sacola para desfazer.</p></section>}
      {lista.map((s) => <Cartao key={s.id} s={s} acao={acao} />)}
      {acao.balao}
    </>
  );
}
