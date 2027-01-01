"use client";

import { useState } from "react";
import { LAUDO_MINIMO, type ConteudoOrc, type PerguntaLaudo } from "@/lib/orcamento-tecnico";
import { laudoDaIA } from "../orcamento-acoes";
import type { Mudar } from "./Orcamento";

/** A IA pergunta ou escreve; o técnico corrige e confirma. Sem a IA, escreve à mão. */
export function Laudo({ id, c, mudar }: { id: number; c: ConteudoOrc; mudar: Mudar }) {
  const [perguntas, setPerguntas] = useState<PerguntaLaudo[]>([]), [resp, setResp] = useState<Record<string, string>>({}), [erro, setErro] = useState(""), [lendo, setLendo] = useState(false);
  const pedir = async (conteudo: ConteudoOrc, soEscrever: boolean) => {
    setLendo(true); setErro("");
    const r = await laudoDaIA(id, conteudo, soEscrever).catch(() => ({ erro: "Sem internet. Escreva o laudo à mão ou tente de novo." }));
    setLendo(false);
    if ("erro" in r) return setErro(r.erro);
    setPerguntas(r.perguntas); setResp({});
    if (r.laudo) mudar((x) => ({ ...x, laudo: r.laudo, laudoOrigem: "ia", laudoOk: false }));
  };
  const responder = () => {
    const novas = perguntas.map((p) => ({ pergunta: p.pergunta, resposta: resp[p.pergunta] ?? "Não sei informar" })), x = { ...c, respostas: [...c.respostas, ...novas] };
    mudar((y) => ({ ...y, respostas: [...y.respostas, ...novas] })); void pedir(x, true);
  };
  return (
    <div>
      <h3>Laudo técnico</h3>
      <label htmlFor="orc-obs">Conte o que você viu, em poucas palavras</label><input id="orc-obs" className="orc-largo" placeholder="Ex.: induzido queimado, rolamento com folga" value={c.observacao} onChange={(e) => mudar((x) => ({ ...x, observacao: e.target.value }))} data-teste="orc-obs" />
      <div className="of-acoes"><button type="button" className="of-b p" disabled={lendo} onClick={() => void pedir(c, false)} data-teste="orc-ia">{lendo ? "A IA está escrevendo…" : c.laudo ? "Escrever de novo com a IA" : "Escrever o laudo com a IA"}</button></div>
      {erro && <p className="of-am" data-teste="orc-ia-erro">{erro}</p>}
      {perguntas.length > 0 && <div className="of-comb" data-teste="orc-perguntas">{perguntas.map((p) => (
        <div key={p.pergunta}><b>{p.pergunta}</b><div className="of-acoes">{p.opcoes.map((o) => <label key={o} className="of-ch"><input type="radio" name={`lp-${p.pergunta}`} checked={resp[p.pergunta] === o} onChange={() => setResp((r) => ({ ...r, [p.pergunta]: o }))} />{o}</label>)}
          <input aria-label={`Outra resposta: ${p.pergunta}`} placeholder="Outra resposta" value={p.opcoes.includes(resp[p.pergunta] ?? "") ? "" : resp[p.pergunta] ?? ""} onChange={(e) => setResp((r) => ({ ...r, [p.pergunta]: e.target.value }))} /></div></div>))}
        <button type="button" className="of-b p" disabled={lendo || !Object.values(resp).some((v) => v.trim())} onClick={responder} data-teste="orc-responder">Escrever o laudo</button></div>}
      <textarea id="orc-laudo" aria-label="Laudo que vai para a OS" rows={5} maxLength={4000} placeholder="O laudo aparece aqui. Você pode corrigir ou escrever à mão." value={c.laudo} onChange={(e) => mudar((x) => ({ ...x, laudo: e.target.value }))} data-teste="orc-laudo" />
      {c.laudo.trim().length >= LAUDO_MINIMO && <label className="of-ch lg"><input type="checkbox" checked={Boolean(c.laudoOk)} onChange={(e) => { const sim = e.target.checked; mudar((x) => ({ ...x, laudoOk: sim })); }} data-teste="orc-laudo-ok" />Conferi o laudo, está certo</label>}
    </div>
  );
}
