"use client";

import { useActionState, useState } from "react";
import { MIN_JUSTIFICATIVA, MIN_MOTIVO_GESTOR, MOTIVOS_INVIAVEL, podeLiberar, type Justificativa } from "@/lib/revisao-ia";
import { devolver, inviavel, justificar, liberar, revisarAgora, type Retorno } from "./acoes";

/** Trava do REPROVADO (dados vindos do servidor). */
export type TravaTela = { pontos: string[]; just: Justificativa | null; colunaOk: boolean; ehGestor: boolean };

function PainelTrava({ blingId, trava }: { blingId: number; trava: TravaTela }) {
  const [rj, acaoJustificar, avaliando] = useActionState<Retorno, FormData>(justificar, {});
  const [aberto, setAberto] = useState(false);
  const j = trava.just;
  if (!trava.colunaOk) {
    return <p className="mensagem erro pequeno" data-teste="trava-sem-sql">🔒 REPROVADO travado. Falta rodar o SQL da trava no Supabase; até lá o sistema não libera.</p>;
  }
  return (
    <div className="trava-reprovado" data-teste="trava">
      <p className="mensagem erro pequeno"><strong>🔒 REPROVADO não vai ao cliente.</strong> Para liberar, justifique cada ponto; a IA avalia cada um.{trava.ehGestor && !j ? " Como gestor, você também pode liberar com um motivo só." : ""}</p>
      {j && (
        <ol className="pequeno" data-teste="justificativa">
          {j.itens.map((it, i) => (
            <li key={i}>
              <strong>{it.ponto}</strong>
              <span className="bloco">Justificativa: {it.resposta}</span>
              {it.procede == null ? <span className="bloco suave">IA não avaliou</span>
                : <span className={`bloco mensagem ${it.procede ? "ok" : "erro"}`}>IA: {it.procede ? "procede" : "não procede"}{it.comentario ? `: ${it.comentario}` : ""}</span>}
            </li>
          ))}
        </ol>
      )}
      {j && <p className="suave pequeno">Justificado por {j.por.nome.split(" ")[0]} · {j.resultado === "aceita" ? "a IA aceitou todas" : j.resultado === "sem_ia" ? "a IA não conseguiu avaliar" : "a IA não aceitou todas"}</p>}
      {!aberto ? (
        <button type="button" className="secundario" onClick={() => setAberto(true)} data-teste="justificar">{j ? "✍ Refazer justificativa" : "✍ Justificar ponto a ponto"}</button>
      ) : (
        <form action={acaoJustificar} className="form-devolver" data-teste="form-justificar">
          <input type="hidden" name="bling_id" value={blingId} />
          <input type="hidden" name="pontos" value={trava.pontos.length} />
          {trava.pontos.map((ponto, i) => (
            <label key={i} className="bloco">
              <span className="bloco"><strong>{i + 1}.</strong> {ponto}</span>
              <textarea name={`resposta_${i}`} rows={2} required minLength={MIN_JUSTIFICATIVA} maxLength={600} defaultValue={j?.itens[i]?.resposta ?? ""}
                placeholder="Por que pode seguir mesmo assim? (ou o que já foi corrigido)" aria-label={`Justificativa do ponto ${i + 1}`} />
            </label>
          ))}
          <button type="submit" disabled={avaliando}>{avaliando ? "A IA está avaliando… (até 1 min)" : "Enviar para a IA avaliar"}</button>{" "}
          <button type="button" className="secundario" onClick={() => setAberto(false)}>Cancelar</button>
        </form>
      )}
      {rj.ok && <p className="mensagem ok pequeno" role="status">{rj.ok}</p>}
      {rj.erro && <p className="mensagem erro pequeno" role="alert">{rj.erro}</p>}
    </div>
  );
}

/** Liberar / Devolver de uma OS em Aguardando consultor. Mínimo de cliques: Liberar é 1 toque. */
export function Decisao({ blingId, numero, comInviavel = false, trava = null, motivoDevolver = "" }: { blingId: number; numero: string; comInviavel?: boolean; trava?: TravaTela | null; motivoDevolver?: string }) {
  const [rl, acaoLiberar, liberando] = useActionState<Retorno, FormData>(liberar, {});
  const [rd, acaoDevolver, devolvendo] = useActionState<Retorno, FormData>(devolver, {});
  const [ri, acaoInviavel, avisando] = useActionState<Retorno, FormData>(inviavel, {});
  const [abrirMotivo, setAbrirMotivo] = useState(false);
  const [abrirInviavel, setAbrirInviavel] = useState(false);
  const [abrirGestor, setAbrirGestor] = useState(false);
  const r = rl.ok || rl.erro ? rl : ri.erro ? ri : rd;
  const ocupado = liberando || devolvendo || avisando;
  if (rl.ok || rd.ok || ri.ok) return <p className="mensagem ok" data-teste="decisao-ok">{rl.ok ?? rd.ok ?? ri.ok}</p>;
  const regra = trava ? (trava.colunaOk ? podeLiberar("vermelho", trava.just, trava.ehGestor ? "gestor" : "") : { pode: false }) : { pode: true };
  const rotuloLiberar = !trava ? "✅ Liberar" : trava.just?.resultado === "aceita" ? "✅ Liberar (IA aceitou)" : "✅ Liberar mesmo assim (gestor)";
  return (
    <div className="decisao-consultor" data-teste="decisao">
      {trava && <PainelTrava blingId={blingId} trava={trava} />}
      {regra.pode ? (
        <form action={acaoLiberar} style={{ display: "inline" }}>
          <input type="hidden" name="bling_id" value={blingId} />
          <button type="submit" disabled={ocupado} title={`Liberar a OS ${numero}: vai para Liberado para negociação e o robô manda o orçamento ao cliente`} data-teste="liberar">
            {liberando ? "Liberando…" : rotuloLiberar}
          </button>
        </form>
      ) : trava && !trava.just && trava.colunaOk && trava.ehGestor ? (
        // Gestor libera sem justificar ponto a ponto, com um motivo (gestor, 22/12/2026).
        !abrirGestor ? (
          <button type="button" disabled={ocupado} onClick={() => { setAbrirGestor(true); setAbrirMotivo(false); setAbrirInviavel(false); }} data-teste="liberar-gestor">✅ Liberar mesmo assim (gestor)</button>
        ) : (
          <form action={acaoLiberar} className="form-devolver" data-teste="form-liberar-gestor">
            <input type="hidden" name="bling_id" value={blingId} />
            <input name="motivo_gestor" placeholder="Motivo da liberação (vai nas observações da OS)" required minLength={MIN_MOTIVO_GESTOR} maxLength={300} autoFocus aria-label="Motivo da liberação pelo gestor" />
            <button type="submit" disabled={liberando}>{liberando ? "Liberando…" : "Liberar ao cliente"}</button>{" "}
            <button type="button" className="secundario" onClick={() => setAbrirGestor(false)}>Cancelar</button>
          </form>
        )
      ) : (
        trava?.just && <span className="suave pequeno" data-teste="liberar-travado">{regra.motivo}</span>
      )}{" "}
      {!abrirMotivo ? (
        <button type="button" className="secundario" onClick={() => { setAbrirMotivo(true); setAbrirInviavel(false); }} disabled={ocupado} data-teste="devolver">↩ Devolver</button>
      ) : (
        <form action={acaoDevolver} className="form-devolver">
          <input type="hidden" name="bling_id" value={blingId} />
          <input name="motivo" placeholder="Motivo para o técnico (vai nas observações do Bling)" required minLength={3} maxLength={300} autoFocus aria-label="Motivo da devolução" defaultValue={motivoDevolver} />
          <button type="submit" disabled={devolvendo}>{devolvendo ? "Devolvendo…" : "Devolver ao técnico"}</button>{" "}
          <button type="button" className="secundario" onClick={() => setAbrirMotivo(false)}>Cancelar</button>
        </form>
      )}
      {comInviavel && !abrirInviavel && (
        <>{" "}<button type="button" className="secundario" onClick={() => { setAbrirInviavel(true); setAbrirMotivo(false); }} disabled={ocupado} data-teste="inviavel">🚫 Não vale a pena</button></>
      )}
      {!comInviavel && (
        <>{" "}<button type="button" className="secundario" disabled data-teste="inviavel-desligado" title="Liga quando o robô de Orçamento do Make souber mandar o aviso de sem conserto">🚫 Não vale a pena</button>
        <span className="suave pequeno"> (liga quando o robô do Make estiver ajustado)</span></>
      )}
      {comInviavel && abrirInviavel && (
        <form action={acaoInviavel} className="form-devolver" data-teste="form-inviavel">
          <input type="hidden" name="bling_id" value={blingId} />
          <p className="suave">O cliente recebe que o conserto não é viável, com este motivo, a taxa de análise e a opção de descarte. No Painel a OS vai para Manutenção inviável.</p>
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
