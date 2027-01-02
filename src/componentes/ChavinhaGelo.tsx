"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CartaoGelo } from "@/lib/chavinha-gelo";
import { congelarOs, descongelarOs } from "@/app/(sistema)/pcp/acoes";

/** Cartão para conferir e confirmar. O botão chama a mesma ação da tela do PCP; nada é gravado antes dele. */
export function CartaoDoGelo({ g, aoTerminar }: { g: CartaoGelo; aoTerminar: (texto: string) => void }) {
  const [manual, setManual] = useState(g.manual), [dia, setDia] = useState(g.dia), [motivo, setMotivo] = useState(g.motivo), [risco, setRisco] = useState(""), [erro, setErro] = useState(""), [ocupado, setOcupado] = useState(false);
  const router = useRouter(), solta = g.acao === "descongelar", pode = solta || (motivo.trim().length >= 3 && (manual || Boolean(dia)));
  const mudou = <T,>(f: (v: T) => void) => (v: T) => { f(v); setRisco(""); setErro(""); };
  async function gravar() {
    setOcupado(true); setErro("");
    try {
      const r = solta ? await descongelarOs(g.id) : await congelarOs(g.id, manual ? null : dia, motivo, Boolean(risco));
      if ("erro" in r && r.erro) setErro(r.erro);
      else if ("risco" in r && r.risco) setRisco(String(r.risco));
      else { aoTerminar(("ok" in r && r.ok) || "Feito."); router.refresh(); }
    } catch { setErro("Não consegui salvar agora. Tente de novo."); } finally { setOcupado(false); }
  }
  return (
    <form className="chv-os chv-gelo" data-teste={`chavinha-gelo-${g.n}`} onSubmit={(e) => { e.preventDefault(); if (pode && !ocupado) void gravar(); }}>
      <strong>{{ congelar: "Congelar", prorrogar: "Mudar o congelamento d", descongelar: "Descongelar" }[g.acao]}{g.acao === "prorrogar" ? "a" : " a"} OS {g.n}</strong>
      <p className="pequeno">{g.maq}, {g.cli}</p>
      {g.hoje && <p className="pequeno suave">Hoje: congelada, {g.hoje}</p>}
      {!solta && <>
        <label><input type="radio" checked={!manual} onChange={() => mudou(setManual)(false)} /> até o dia <input type="date" aria-label="Dia em que volta" min={g.min} max={g.max} value={dia} onChange={(e) => { mudou(setDia)(e.target.value); setManual(false); }} data-teste="chavinha-gelo-dia" /></label>
        <label><input type="radio" checked={manual} onChange={() => mudou(setManual)(true)} /> até alguém descongelar</label>
        <input maxLength={300} aria-label="Motivo" placeholder="Motivo: escreva ou escolha abaixo" value={motivo} onChange={(e) => mudou(setMotivo)(e.target.value)} data-teste="chavinha-gelo-motivo" />
        {!motivo && <div className="chv-fala-botoes">{g.motivos.map((m) => <button key={m} type="button" className="secundario" onClick={() => mudou(setMotivo)(m)}>{m}</button>)}</div>}
      </>}
      {risco && <p className="erro" role="alert" ref={(el) => el?.closest("form")?.scrollIntoView({ block: "nearest" })} data-teste="chavinha-gelo-risco">{risco} O consultor e o PCP serão avisados.</p>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="chv-fala-botoes">
        <button disabled={ocupado || !pode} data-teste="chavinha-gelo-confirmar">{solta ? "Descongelar" : risco ? "Congelar mesmo assim" : g.acao === "prorrogar" ? "Salvar" : "Congelar"}</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={() => aoTerminar("Certo, não mudei nada.")} data-teste="chavinha-gelo-nao">Não</button>
      </div>
    </form>
  );
}
