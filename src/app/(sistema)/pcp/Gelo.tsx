"use client";

import { useState } from "react";
import { MOTIVOS_GELO } from "@/lib/congelamento";
import type { OsVista } from "@/lib/oficina-visao";
import { congelarOs, descongelarOs } from "./acoes";
import { Janela, type useAcao } from "./ui";

// Chave "Congelada" na frente de cada OS do PCP (gestor, 01/01/2027). Ligar abre a janela; desligar já descongela.

type Acao = ReturnType<typeof useAcao>;
export type AlvoGelo = Pick<OsVista, "id" | "n" | "maq" | "cli" | "gelo">;

/** Hoje + n no relógio de Manaus (UTC-4), para o calendário. */
const diaMais = (n: number) => new Date(Date.now() - 4 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);

export function ChaveGelo({ os, congela, abrir, acao }: { os: AlvoGelo; congela: boolean; abrir: () => void; acao: Acao }) {
  const on = Boolean(os.gelo);
  if (!on && !congela) return null;
  return (
    <button type="button" role="switch" aria-checked={on} className="of-gelo" disabled={acao.ocupado} aria-label={`Congelada, OS ${os.n}`} data-teste={`gelo-${os.n}`}
      title={on ? `Congelada, ${os.gelo!.volta}: ${os.gelo!.motivo}. Desligue para descongelar` : "Congelar esta OS"} onClick={() => (on ? acao.rodar(() => descongelarOs(os.id)) : abrir())}><i /></button>
  );
}

export function JanelaGelo({ os, acao, fechar }: { os: AlvoGelo; acao: Acao; fechar: () => void }) {
  const [manual, setManual] = useState(os.gelo ? os.gelo.ate == null : false), [dia, setDia] = useState(os.gelo?.ate ?? ""), [motivo, setMotivo] = useState(os.gelo?.motivo ?? ""), [risco, setRisco] = useState("");
  const ate = manual ? null : dia, pode = motivo.trim().length >= 3 && (manual || dia);
  const enviar = (confirmar: boolean) => acao.rodar(() => congelarOs(os.id, ate, motivo, confirmar), (r) => { if (r.risco) setRisco(r.risco); else fechar(); });
  // Mudou o dia ou o motivo: o risco mostrado já não vale.
  const mudou = <T,>(f: (v: T) => void) => (v: T) => { f(v); setRisco(""); };
  return (
    <Janela titulo={os.gelo ? `OS ${os.n}, mudar o congelamento` : `Congelar a OS ${os.n}`} fechar={fechar}>
      <p>{os.maq}, {os.cli}</p>
      <form onSubmit={(e) => { e.preventDefault(); if (pode) enviar(Boolean(risco)); }} data-teste="janela-gelo">
        <fieldset className="of-gelo-ate"><legend>Fica congelada</legend>
          <label><input type="radio" name="ate" checked={!manual} onChange={() => mudou(setManual)(false)} /> até o dia <input type="date" aria-label="Dia em que volta" min={diaMais(1)} max={diaMais(180)} value={dia} onChange={(e) => { mudou(setDia)(e.target.value); setManual(false); }} data-teste="gelo-dia" /></label>
          <label><input type="radio" name="ate" checked={manual} onChange={() => mudou(setManual)(true)} data-teste="gelo-manual" /> até alguém descongelar</label>
        </fieldset>
        <label htmlFor="of-gelo-m">Motivo</label>
        <div className="of-acoes">{MOTIVOS_GELO.map((m) => <button key={m} type="button" className={`of-b${motivo === m ? " on" : ""}`} aria-pressed={motivo === m} onClick={() => mudou(setMotivo)(m)}>{m}</button>)}</div>
        <input id="of-gelo-m" className="of-gelo-m" maxLength={300} placeholder="Escolha acima ou escreva" value={motivo} onChange={(e) => mudou(setMotivo)(e.target.value)} data-teste="gelo-motivo" />
        {risco && <p className="of-r" role="alert" data-teste="gelo-risco">{risco} O consultor e o PCP serão avisados.</p>}
        <div className="of-acoes"><button className="of-b p" disabled={acao.ocupado || !pode} data-teste="gelo-confirmar">{risco ? "Congelar mesmo assim" : os.gelo ? "Salvar" : "Congelar"}</button><button type="button" className="of-b" onClick={fechar}>Voltar</button></div>
      </form>
      <p className="of-s">Fora da programação, da separação e da compra até voltar. A sacola, as peças compradas, a situação no Bling e a data combinada não mudam.</p>
    </Janela>
  );
}

/** Motivo, quem congelou, quando e a previsão de liberação. */
export function DadosGelo({ gelo }: { gelo: NonNullable<OsVista["gelo"]> }) {
  return <span className="of-st" data-teste="dados-gelo">{gelo.volta[0].toUpperCase()}{gelo.volta.slice(1)}<small>{gelo.motivo}</small><small>{gelo.por || "PCP"}, {gelo.em}</small>{gelo.risco && <small className="of-r">{gelo.risco}</small>}</span>;
}
