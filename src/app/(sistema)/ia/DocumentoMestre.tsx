"use client";

import { useState, useTransition } from "react";
import { salvarDocumentoMestre, usarDocumentoNasRevisoes, verVersaoDocumento } from "./acoes";

// Documento mestre da revisão da IA (gestor, 20/12/2026). O gestor cola o texto (ou abre um
// arquivo .md/.txt), salva como versão nova e liga "Usar nas revisões" quando quiser.
// Versões antigas ficam guardadas: "Ver" mostra, "Voltar a esta" coloca o texto na caixa
// para salvar de novo como versão nova (nada é apagado).

export type VersaoTela = { versao: number; nota: string | null; criadoEm: string; criadoPor: string | null; caracteres: number };

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function DocumentoMestre({ atual, versoes, usando, faltaSql, erroBanco, maximo }: {
  atual: { versao: number; texto: string } | null; versoes: VersaoTela[]; usando: boolean; faltaSql: boolean; erroBanco: string | null; maximo: number;
}) {
  const [texto, setTexto] = useState(atual?.texto ?? "");
  const [nota, setNota] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [vendo, setVendo] = useState<{ versao: number; texto: string } | null>(null);
  const [ocupado, iniciar] = useTransition();
  const mudou = texto.trim() !== (atual?.texto ?? "").trim();

  const salvar = () => iniciar(async () => {
    const r = await salvarDocumentoMestre(texto, nota);
    setMsg(r.erro ? { ok: false, texto: r.erro } : { ok: true, texto: r.ok ?? "Salvo." });
    if (!r.erro) setNota("");
  });
  const ligar = (usar: boolean) => iniciar(async () => {
    const r = await usarDocumentoNasRevisoes(usar);
    setMsg(r.erro ? { ok: false, texto: r.erro } : { ok: true, texto: usar ? "Ligado: as próximas revisões usam o documento." : "Desligado: as revisões voltam às regras do programa." });
  });
  const ver = (v: number) => iniciar(async () => {
    const r = await verVersaoDocumento(v);
    if (r.erro) setMsg({ ok: false, texto: r.erro }); else setVendo({ versao: v, texto: r.texto ?? "" });
  });
  const abrirArquivo = async (f: File | undefined) => {
    if (!f) return;
    setTexto(await f.text());
    setMsg({ ok: true, texto: `Arquivo "${f.name}" colocado na caixa. Confira e aperte Salvar.` });
  };

  return (
    <section className="cartao" data-teste="ia-documento-mestre">
      <h2>Documento mestre da revisão das OS</h2>
      <p className="suave">
        Regras e princípios da loja para a IA que revisa as OS orçadas pelo técnico. Cole o texto (pode copiar do Word ou do Google Docs)
        ou abra um arquivo .md ou .txt. Cada Salvar guarda uma versão nova; a mais recente é a que vale. Só muda as revisões
        feitas depois de ligado.
      </p>
      {faltaSql && <p className="mensagem erro" role="status">Falta rodar o SQL do documento mestre no Supabase. Até lá, nada é salvo.</p>}
      {erroBanco && <p className="mensagem erro" role="status">Erro ao ler o documento no banco: {erroBanco}</p>}

      <p>
        <strong>Usar nas revisões: </strong>
        <label className="ia-opcao"><input type="radio" name="doc-usar" checked={!usando} onChange={() => ligar(false)} disabled={ocupado} /> Desligado</label>
        <label className="ia-opcao"><input type="radio" name="doc-usar" checked={usando} onChange={() => ligar(true)} disabled={ocupado || !atual} /> Ligado</label>
        {usando && atual && <span className="selo selo-verde" style={{ marginLeft: 8 }}>Revisões usando a versão {atual.versao}</span>}
        {!atual && <span className="pequeno suave" style={{ marginLeft: 8 }}>Salve uma versão antes de ligar.</span>}
      </p>

      <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={18} style={{ width: "100%", fontFamily: "inherit" }}
        aria-label="Texto do documento mestre" placeholder="Cole aqui o documento mestre" />
      <p className="pequeno suave">
        {texto.trim().length.toLocaleString("pt-BR")} de {maximo.toLocaleString("pt-BR")} caracteres
        {atual ? ` · versão atual ${atual.versao}` : " · nenhuma versão salva"}{mudou ? " · alterado, não salvo" : ""}
      </p>
      <p>
        <label>Abrir arquivo: <input type="file" accept=".md,.txt,text/plain,text/markdown" onChange={(e) => abrirArquivo(e.target.files?.[0])} /></label>
      </p>
      <p>
        <label>O que mudou (opcional): <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={200} style={{ width: "min(420px, 100%)" }} /></label>{" "}
        <button type="button" className="botao" onClick={salvar} disabled={ocupado || !mudou || !texto.trim() || faltaSql}>
          {ocupado ? "Aguarde…" : "Salvar versão nova"}
        </button>
      </p>
      {msg && <p className={`mensagem ${msg.ok ? "ok" : "erro"}`} role="status">{msg.texto}</p>}

      {versoes.length > 0 && (
        <div className="tabela-rolagem">
          <table className="tabela-historico">
            <thead><tr><th>Versão</th><th>Quando</th><th>Quem</th><th>Tamanho</th><th>O que mudou</th><th></th></tr></thead>
            <tbody>
              {versoes.map((v) => (
                <tr key={v.versao}>
                  <td>{v.versao}{atual?.versao === v.versao ? " (atual)" : ""}</td>
                  <td>{quando(v.criadoEm)}</td><td>{v.criadoPor ?? "—"}</td>
                  <td>{v.caracteres.toLocaleString("pt-BR")}</td><td>{v.nota ?? "—"}</td>
                  <td><button type="button" className="botao-secundario" onClick={() => ver(v.versao)} disabled={ocupado}>Ver</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {vendo && (
        <div className="cartao" style={{ marginTop: 12 }}>
          <p><strong>Versão {vendo.versao}</strong>{" "}
            <button type="button" className="botao-secundario" onClick={() => { setTexto(vendo.texto); setVendo(null); setMsg({ ok: true, texto: `Texto da versão ${vendo.versao} colocado na caixa. Aperte Salvar para ela voltar a valer.` }); }}>Voltar a esta</button>{" "}
            <button type="button" className="botao-secundario" onClick={() => setVendo(null)}>Fechar</button>
          </p>
          <pre style={{ whiteSpace: "pre-wrap", maxHeight: 320, overflow: "auto" }}>{vendo.texto}</pre>
        </div>
      )}
    </section>
  );
}
