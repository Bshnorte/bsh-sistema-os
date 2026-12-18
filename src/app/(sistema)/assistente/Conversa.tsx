"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { perguntarAssistente, type RespostaAssistente } from "./acoes";
import type { Resultado } from "@/lib/consultas-gerencia";

// Conversa livre com o assistente (pedaço 2). A conversa fica só nesta aba do navegador.

type Mensagem = { quem: "gestor" | "assistente"; texto: string; r?: RespostaAssistente };

const SUGESTOES = [
  "O que está parado há mais de uma semana?",
  "Quanto dinheiro está preso em peças?",
  "Quanto falta para a meta?",
  "Quem não veio buscar a máquina?",
  "O que está com o PCP?",
];

const CHAVE = "assistente-conversa-v1";
const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function Conversa() {
  const [msgs, setMsgs] = useState<Mensagem[]>([]);
  const [texto, setTexto] = useState("");
  const [pendente, iniciar] = useTransition();
  const fim = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const salvo = sessionStorage.getItem(CHAVE);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (salvo) setMsgs(JSON.parse(salvo));
    } catch { /* sem armazenamento: começa vazia */ }
  }, []);
  useEffect(() => {
    try { sessionStorage.setItem(CHAVE, JSON.stringify(msgs.slice(-30))); } catch { /* ignora */ }
    fim.current?.scrollIntoView({ block: "nearest" });
  }, [msgs]);

  function enviar(pergunta: string) {
    const p = pergunta.trim();
    if (!p || pendente) return;
    const historico = msgs.slice(-6).map((m) => ({ quem: m.quem, texto: m.texto }));
    setMsgs((m) => [...m, { quem: "gestor", texto: p }]);
    setTexto("");
    iniciar(async () => {
      try {
        const r = await perguntarAssistente(p, historico);
        setMsgs((m) => [...m, { quem: "assistente", texto: r.texto, r }]);
      } catch {
        setMsgs((m) => [...m, { quem: "assistente", texto: "Não consegui responder agora. Tente de novo em instantes." }]);
      }
    });
  }

  return (
    <section className="cartao" data-teste="conversa">
      <h2>Pergunte do seu jeito</h2>
      <p className="suave" style={{ marginTop: 0 }}>
        A IA escolhe as consultas do sistema e responde só com esses números. Ela não faz ações: nada vai ao Bling e nenhuma mensagem sai.
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 10, margin: "12px 0" }} data-teste="mensagens">
        {msgs.map((m, i) => m.quem === "gestor" ? (
          <div key={i} style={{ alignSelf: "flex-end", background: "#0b5cad", color: "#fff", padding: "8px 12px", borderRadius: "12px 12px 4px 12px", maxWidth: "80%", whiteSpace: "pre-wrap" }}>{m.texto}</div>
        ) : (
          <div key={i} style={{ background: "#f4f7fb", border: "1px solid var(--borda)", borderRadius: 12, padding: "10px 12px", maxWidth: "95%" }} data-teste="resposta">
            <div style={{ whiteSpace: "pre-wrap", fontSize: 16 }}>{m.texto}</div>
            {m.r?.aviso && <p className="suave" style={{ fontSize: 13, margin: "6px 0 0" }}>{m.r.aviso}</p>}
            {m.r && m.r.resultados.length > 0 && <Numeros resultados={m.r.resultados} />}
            {m.r && (
              <p className="suave" style={{ fontSize: 12, margin: "6px 0 0" }}>
                {m.r.semIA ? "Resposta fixa do sistema (sem IA)." : m.r.modelo ? `Respondido por ${m.r.modelo === "claude-opus-5-5" ? "Claude Opus 5.5" : m.r.modelo === "claude-sonnet-5-5" ? "Claude Sonnet 5.5" : m.r.modelo} · US$ ${m.r.custoUSD.toFixed(3)}` : ""}
                {m.r.removidas.length > 0 && ` · a trava apagou ${m.r.removidas.length} frase(s) com número que não veio do sistema`}
              </p>
            )}
          </div>
        ))}
        {pendente && <div className="suave" data-teste="pensando">Consultando o sistema…</div>}
        <div ref={fim} />
      </div>

      {msgs.length === 0 && (
        <nav className="chips-link" aria-label="Sugestões">
          {SUGESTOES.map((s) => (
            <a key={s} href="#" onClick={(e) => { e.preventDefault(); enviar(s); }}>{s}</a>
          ))}
        </nav>
      )}

      <form onSubmit={(e) => { e.preventDefault(); enviar(texto); }} style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <label htmlFor="pergunta-assistente" className="sr-only" style={{ position: "absolute", left: -9999 }}>Pergunta</label>
        <input id="pergunta-assistente" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ex.: como está a 95018? o que a Bertolini tem aqui?" style={{ flex: 1, fontSize: 16 }} maxLength={600} disabled={pendente} data-teste="campo-pergunta" />
        <button type="submit" disabled={pendente || !texto.trim()}>Perguntar</button>
        {msgs.length > 0 && <button type="button" className="secundario" onClick={() => setMsgs([])} disabled={pendente}>Limpar</button>}
      </form>
    </section>
  );
}

function Numeros({ resultados }: { resultados: Resultado[] }) {
  return (
    <details style={{ marginTop: 8 }}>
      <summary style={{ cursor: "pointer", fontSize: 14 }}>Ver os números do sistema ({resultados.map((r) => r.titulo).join(" · ")})</summary>
      {resultados.map((r, i) => (
        <div key={i} style={{ marginTop: 8 }}>
          <strong style={{ fontSize: 14 }}>{r.titulo}</strong>
          <p style={{ margin: "4px 0", fontSize: 14 }}>{r.resumo}</p>
          {r.linhas.length > 0 && (
            <div className="tabela-rolagem">
              <table className="tabela-padrao">
                <thead><tr>{r.colunas.map((c) => <th key={c.chave}>{c.rotulo}</th>)}</tr></thead>
                <tbody>
                  {r.linhas.map((l, j) => (
                    <tr key={j}>{r.colunas.map((c) => {
                      const v = l[c.chave];
                      return (
                        <td key={c.chave}>
                          {v == null || v === "" ? "—" : c.tipo === "reais" && typeof v === "number" ? reais(v) : c.tipo === "os" ? <Link href={`/assistente?c=os&os=${encodeURIComponent(String(v))}`}>{v}</Link> : String(v)}
                        </td>
                      );
                    })}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="suave" style={{ fontSize: 12, margin: "4px 0 0" }}>De onde veio: {r.fonte}</p>
        </div>
      ))}
    </details>
  );
}
