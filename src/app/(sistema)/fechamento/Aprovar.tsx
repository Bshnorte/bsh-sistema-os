"use client";

import { useRef, useState } from "react";
import { mensagemAprovacao, obsDaAprovacao, PAGAMENTOS_APROVACAO } from "@/lib/fechamento";
import { resumoDoCombinado, type Combinado } from "@/lib/desconto";
import { diasSugeridos, MAX_OBS, type Contato } from "@/lib/painel-contatos";
import { diaBr, somarDias } from "@/lib/painel-filtros";
import { registrarContato } from "../painel/contatos-acoes";
import { Janela } from "../painel/Contatos";
import type { OsPainel } from "../painel/dados";
import { Copiar, reais } from "./Partes";

/** O cliente aprovou: como paga e que dia busca. Grava no mesmo registro de contatos do Painel. */
export function Aprovar({ o, combinado, hoje, feriados, salvou, onFechar }: { o: OsPainel; combinado: Combinado | null; hoje: string; feriados: ReadonlySet<string>; salvou: (c: Contato, aviso?: string) => void; onFechar: () => void }) {
  const dias = diasSugeridos("aceitou", hoje, feriados);
  const [paga, setPaga] = useState(PAGAMENTOS_APROVACAO[0]), [dia, setDia] = useState(dias[0]), [obs, setObs] = useState("");
  const [erro, setErro] = useState(""), [salvando, setSalvando] = useState(false);
  const enviando = useRef(false);
  const gravar = async () => {
    if (enviando.current) return;
    enviando.current = true; setSalvando(true); setErro("");
    try {
      const r = await registrarContato({ blingId: o.bling_id, fila: "ap", resultado: "aceitou", dia, obs: obsDaAprovacao(paga, [combinado && `Combinado ${resumoDoCombinado(combinado)}`, obs.trim()].filter(Boolean).join(". ")).slice(0, MAX_OBS) });
      if (r.ok) return salvou(r.contato, "Falta mudar no Bling.");
      setErro(r.erro);
    } catch { setErro("Sem conexão: não sei se salvou. Atualize a tela antes de tentar de novo."); }
    enviando.current = false; setSalvando(false);
  };
  return (
    <Janela titulo="Cliente aprovou" sobre={`OS ${o.numero} · ${o.cliente} · ${combinado ? resumoDoCombinado(combinado) : reais(o.falta)}`} onFechar={onFechar}>
      <h3>Como vai pagar</h3>
      <div className="pn-l fc-op" role="group" aria-label="Como vai pagar">{PAGAMENTOS_APROVACAO.map((p) => <button type="button" key={p} className={paga === p ? "on" : ""} aria-pressed={paga === p} onClick={() => setPaga(p)} data-val={p}>{p}</button>)}</div>
      <h3>Dia da retirada</h3>
      <div className="pn-l fc-op" role="group" aria-label="Dia da retirada">
        {dias.map((d) => <button type="button" key={d} className={dia === d ? "on" : ""} aria-pressed={dia === d} onClick={() => setDia(d)} data-val={d}>{diaBr(d, hoje)}</button>)}
        <label>Outro dia <input type="date" value={dias.includes(dia) ? "" : dia} min={somarDias(hoje, 1)} max={somarDias(hoje, 180)} onChange={(e) => setDia(e.target.value)} data-teste="outro-dia" /></label>
      </div>
      <p className="pn-sv">O prazo da loja é de 4 dias úteis. Antes disso, combine com o PCP.</p>
      <input type="text" className="fc-campo" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={MAX_OBS - 170} placeholder="Observação, se precisar" aria-label="Observação" />
      {dia && <Copiar texto={mensagemAprovacao({ numero: o.numero, maquina: o.maquina, dia, hoje })} rotulo="Copiar mensagem ao cliente" />}
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
      <div className="fc-pe"><small>Fica registrado no sistema. O Bling você muda em seguida, com os passos na tela.</small><button type="button" className="fc-b ok" disabled={salvando} onClick={gravar} data-teste="confirmar-aprovacao">{salvando ? "Salvando…" : "Registrar aprovação"}</button></div>
    </Janela>
  );
}
