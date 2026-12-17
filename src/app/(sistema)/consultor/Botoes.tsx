"use client";

import { useActionState, useState } from "react";
import { MOTIVOS_INVIAVEL } from "@/lib/revisao-ia";
import { devolver, inviavel, liberar, revisarAgora, type Retorno } from "./acoes";

/** Liberar / Devolver de uma OS em Aguardando consultor. Mínimo de cliques: Liberar é 1 toque. */
export function Decisao({ blingId, numero, comInviavel = false }: { blingId: number; numero: string; comInviavel?: boolean }) {
  const [rl, acaoLiberar, liberando] = useActionState<Retorno, FormData>(liberar, {});
  const [rd, acaoDevolver, devolvendo] = useActionState<Retorno, FormData>(devolver, {});
  const [ri, acaoInviavel, avisando] = useActionState<Retorno, FormData>(inviavel, {});
  const [abrirMotivo, setAbrirMotivo] = useState(false);
  const [abrirInviavel, setAbrirInviavel] = useState(false);
  const r = rl.ok || rl.erro ? rl : ri.erro ? ri : rd;
  const ocupado = liberando || devolvendo || avisando;
  if (rl.ok || rd.ok || ri.ok) return <p className="mensagem ok" data-teste="decisao-ok">{rl.ok ?? rd.ok ?? ri.ok}</p>;
  return (
    <div className="decisao-consultor" data-teste="decisao">
      <form action={acaoLiberar} style={{ display: "inline" }}>
        <input type="hidden" name="bling_id" value={blingId} />
        <button type="submit" disabled={ocupado} title={`Liberar a OS ${numero}: vai para Liberado para negociação e o robô manda o orçamento ao cliente`} data-teste="liberar">
          {liberando ? "Liberando…" : "✅ Liberar"}
        </button>
      </form>{" "}
      {!abrirMotivo ? (
        <button type="button" className="secundario" onClick={() => { setAbrirMotivo(true); setAbrirInviavel(false); }} disabled={ocupado} data-teste="devolver">↩ Devolver</button>
      ) : (
        <form action={acaoDevolver} className="form-devolver">
          <input type="hidden" name="bling_id" value={blingId} />
          <input name="motivo" placeholder="Motivo para o técnico (vai nas observações do Bling)" required minLength={3} maxLength={300} autoFocus aria-label="Motivo da devolução" />
          <button type="submit" disabled={devolvendo}>{devolvendo ? "Devolvendo…" : "Devolver ao técnico"}</button>{" "}
          <button type="button" className="secundario" onClick={() => setAbrirMotivo(false)}>Cancelar</button>
        </form>
      )}
      {comInviavel && !abrirInviavel && (
        <>{" "}<button type="button" className="secundario" onClick={() => { setAbrirInviavel(true); setAbrirMotivo(false); }} disabled={ocupado} data-teste="inviavel">🚫 Não vale a pena</button></>
      )}
      {comInviavel && abrirInviavel && (
        <form action={acaoInviavel} className="form-devolver" data-teste="form-inviavel">
          <input type="hidden" name="bling_id" value={blingId} />
          <p className="suave">O cliente recebe que o conserto não vale a pena, com este motivo e a taxa de análise. A OS vai para Montar equipamento.</p>
          {MOTIVOS_INVIAVEL.map((m, i) => (
            <label key={m} className="bloco"><input type="radio" name="motivo" value={m} defaultChecked={i === 0} /> {m}</label>
          ))}
          <input name="outro" placeholder="Outro motivo (opcional, substitui o marcado)" maxLength={200} aria-label="Outro motivo" />
          <button type="submit" disabled={avisando}>{avisando ? "Enviando…" : "Avisar o cliente"}</button>{" "}
          <button type="button" className="secundario" onClick={() => setAbrirInviavel(false)}>Cancelar</button>
        </form>
      )}
      {r.erro && <p className="mensagem erro" role="alert">{r.erro}</p>}
    </div>
  );
}

export function RevisarAgora({ blingId, rotulo = "🤖 Revisar agora" }: { blingId: number; rotulo?: string }) {
  const [r, acao, rodando] = useActionState<Retorno, FormData>(revisarAgora, {});
  return (
    <form action={acao} style={{ display: "inline" }} data-teste="revisar-agora">
      <input type="hidden" name="bling_id" value={blingId} />
      <button type="submit" className="secundario" disabled={rodando}>{rodando ? "Revisando… (até 1 min)" : rotulo}</button>
      {r.ok && <span className="mensagem ok"> {r.ok}</span>}
      {r.erro && <span className="mensagem erro"> {r.erro}</span>}
    </form>
  );
}
