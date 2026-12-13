"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { abrirQuadroOrcamento, registrarOrcamento, salvarEmailsOrcamento, type EmailOrc, type Quadro } from "./orcamento-acoes";

const reais = (v: number | null) => (v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const urlPdf = (id: number, baixar = false) => `/api/orcamento-pdf/${id}${baixar ? "?baixar=1" : ""}`;

/**
 * Botão "Orçamento PDF" da coluna Documentos (pedaço 1).
 * Abre um quadro com as OS abertas do mesmo cliente (as "Orçada" já marcadas),
 * um PDF por máquina, e-mails guardados por empresa, Imprimir e Baixar.
 * Envio por e-mail (365) e WhatsApp (Kommo) chegam nos pedaços 2 e 3.
 */
export default function OrcamentoPdf({ blingId, numero }: { blingId: number; numero: string }) {
  const [aberto, setAberto] = useState(false);
  const [q, setQ] = useState<Quadro | null>(null);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [filtro, setFiltro] = useState<string>("todas"); // "todas" ou o nome da situação
  const [previa, setPrevia] = useState<number | null>(null);
  const [emails, setEmails] = useState<EmailOrc[]>([]);
  const [novo, setNovo] = useState("");
  const [aviso, setAviso] = useState("");
  const [carregando, iniciar] = useTransition();
  const quadroPrevia = useRef<HTMLIFrameElement>(null);

  const abrir = () => {
    setAberto(true);
    setQ(null);
    setAviso("");
    iniciar(async () => {
      const r = await abrirQuadroOrcamento(blingId);
      setQ(r);
      if (r.ok) {
        const m = new Set(r.lista.filter((o) => o.marcada).map((o) => o.blingId));
        setMarcadas(m);
        // Abre no filtro "Orçada" quando há OS orçadas; senão mostra todas.
        const orcada = r.lista.find((o) => o.situacao.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase() === "orcada");
        setFiltro(orcada ? orcada.situacao : "todas");
        setPrevia(blingId); // abre vendo a OS em que clicou; "Ver" troca.
        setEmails(r.emails);
      }
    });
  };
  const fechar = () => setAberto(false);
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [aberto]);

  const ok = q?.ok ? q : null;
  const escolhidas = ok ? ok.lista.filter((o) => marcadas.has(o.blingId)) : [];

  const situacoes = ok ? [...ok.lista.reduce((acc, o) => acc.set(o.situacao || "(sem situação)", (acc.get(o.situacao || "(sem situação)") ?? 0) + 1), new Map<string, number>())] : [];
  const visiveis = ok ? ok.lista.filter((o) => filtro === "todas" || (o.situacao || "(sem situação)") === filtro) : [];
  // Escolher uma situação mostra só as OS dela e já marca todas para envio (dá para desmarcar).
  const escolherFiltro = (f: string) => {
    if (!ok) return;
    setFiltro(f);
    const vis = ok.lista.filter((o) => f === "todas" || (o.situacao || "(sem situação)") === f);
    setMarcadas(new Set(vis.map((o) => o.blingId)));
    if (vis.length && !vis.some((o) => o.blingId === previa)) setPrevia(vis[0].blingId);
  };

  const alternar = (id: number) => {
    const m = new Set(marcadas);
    if (m.has(id)) m.delete(id); else m.add(id);
    setMarcadas(m);
  };

  const guardar = (lista: EmailOrc[]) => {
    setEmails(lista);
    if (!ok) return;
    iniciar(async () => {
      const r = await salvarEmailsOrcamento(ok.contatoId, lista);
      setAviso(r.ok ? "E-mails guardados para a próxima vez." : r.mensagem ?? "Não consegui guardar.");
    });
  };
  const adicionar = (texto: string) => {
    const achados = texto.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL.test(e));
    const ruins = texto.split(/[\s,;]+/).filter((e) => e.trim() && !EMAIL.test(e.trim()));
    if (!achados.length) { setAviso(ruins.length ? `E-mail inválido: ${ruins.join(", ")}` : ""); return; }
    const ja = new Set(emails.map((e) => e.email));
    guardar([...emails, ...achados.filter((e) => !ja.has(e)).map((email) => ({ email, papel: "para" as const }))]);
    setNovo(ruins.join(" "));
  };

  const imprimir = () => {
    if (!previa) return;
    try {
      quadroPrevia.current?.contentWindow?.print();
    } catch {
      window.open(urlPdf(previa), "_blank");
    }
    registrarOrcamento([previa], "impresso");
  };
  const baixar = () => {
    escolhidas.forEach((o, i) => {
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = urlPdf(o.blingId, true);
        a.download = o.arquivo;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, i * 600);
    });
    registrarOrcamento(escolhidas.map((o) => o.blingId), "baixado");
  };

  return (
    <>
      <button type="button" className="botao-orc-pdf" title="Orçamento em PDF (empresas)" onClick={abrir} data-teste="doc-orcamento-pdf">PDF</button>
      {aberto && (
        <div className="sobreposto" role="dialog" aria-modal="true" aria-label={`Orçamento em PDF da OS ${numero}`} onClick={fechar}>
          <div className="janela janela-orc" onClick={(e) => e.stopPropagation()} data-teste="quadro-orcamento-pdf">
            <button type="button" className="fechar" onClick={fechar} aria-label="Fechar">✕</button>
            {!q ? (
              <p className="suave">Carregando…</p>
            ) : !q.ok ? (
              <p className="mensagem aviso">{q.mensagem}</p>
            ) : (
              <>
                <h2>Orçamento em PDF · {q.cliente}</h2>
                <p className="suave pequeno">Um PDF por máquina, lido do Bling na hora. O que estiver na OS do Bling é o que sai no PDF.</p>
                {q.excecao && <p className="mensagem aviso pequeno">Empresa da lista de exceção: só e-mail (sem WhatsApp).</p>}
                {q.semTabela && <p className="mensagem aviso pequeno">Falta rodar a migração do orçamento em PDF: os e-mails não ficam guardados.</p>}

                <div className="orc-grade">
                  <section>
                    <h3>Máquinas deste cliente</h3>
                    <div className="chips-link orc-situacoes" data-teste="filtro-situacao">
                      <a href="#" className={filtro === "todas" ? "ativo" : ""} onClick={(e) => { e.preventDefault(); escolherFiltro("todas"); }}>Todas ({q.lista.length})</a>
                      {situacoes.map(([nome, n]) => (
                        <a key={nome} href="#" className={filtro === nome ? "ativo" : ""} onClick={(e) => { e.preventDefault(); escolherFiltro(nome); }}>{nome} ({n})</a>
                      ))}
                    </div>
                    <table className="orc-tabela">
                      <thead>
                        <tr><th className="orc-col-check">Enviar por e-mail</th><th>OS · máquina</th><th className="orc-col-ver">Orçamento</th></tr>
                      </thead>
                      <tbody>
                        {visiveis.length === 0 && (
                          <tr><td colSpan={3} className="suave pequeno">Nenhuma OS aberta com valor para este cliente.</td></tr>
                        )}
                        {visiveis.map((o) => (
                          <tr key={o.blingId} className={`${marcadas.has(o.blingId) ? "marcada" : ""} ${previa === o.blingId ? "vendo" : ""}`}>
                            <td className="orc-col-check">
                              <input type="checkbox" aria-label={`Enviar a OS ${o.numero} por e-mail`} checked={marcadas.has(o.blingId)} onChange={() => alternar(o.blingId)} />
                            </td>
                            <td>
                              <strong>OS {o.numero}</strong> · {o.maquina || "máquina"}
                              <br />
                              <span className="suave pequeno">{o.situacao} · {reais(o.total)}{o.remessa ? ` · remessa ${o.remessa}` : ""}</span>
                            </td>
                            <td className="orc-col-ver">
                              <button type="button" className={previa === o.blingId ? "ativo" : ""} onClick={() => setPrevia(o.blingId)} data-teste="ver-orcamento">
                                {previa === o.blingId ? "👁️ Vendo" : "👁️ Ver"}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="suave pequeno">
                      Escolher uma situação acima marca todas as OS dela para envio. {escolhidas.length} marcada{escolhidas.length === 1 ? "" : "s"} para enviar
                      {escolhidas.length ? `: ${escolhidas.map((o) => o.arquivo).join(", ")}` : "."}
                    </p>

                    <h3>E-mails da empresa</h3>
                    <div className="orc-emails">
                      {emails.map((e) => (
                        <span key={e.email} className={`orc-email ${e.papel}`}>
                          <button type="button" title="Trocar entre Para e Cópia" onClick={() => guardar(emails.map((x) => x.email === e.email ? { ...x, papel: x.papel === "para" ? "copia" : "para" } : x))}>
                            {e.papel === "para" ? "Para" : "Cópia"}
                          </button>
                          {e.email}
                          <button type="button" aria-label={`Tirar ${e.email}`} onClick={() => guardar(emails.filter((x) => x.email !== e.email))}>✕</button>
                        </span>
                      ))}
                      {!emails.length && <span className="suave pequeno">Nenhum e-mail ainda.</span>}
                    </div>
                    <form className="orc-novo" onSubmit={(e) => { e.preventDefault(); adicionar(novo); }}>
                      <input value={novo} onChange={(e) => setNovo(e.target.value)} onPaste={(e) => { e.preventDefault(); adicionar(e.clipboardData.getData("text")); }} placeholder="Cole um ou vários e-mails" />
                      <button type="submit">Adicionar</button>
                    </form>
                    <p className="suave pequeno">Clique em Para/Cópia para trocar. {q.emailsSalvos ? "" : "Sugestão do cadastro do Bling; "}ficam guardados para a próxima vez.</p>

                    <h3>Enviar</h3>
                    <div className="orc-envio">
                      <label className="apagado"><input type="checkbox" disabled /> E-mail (chega na parte 2, com o Microsoft 365)</label>
                      <label className="apagado"><input type="checkbox" disabled /> {q.excecao ? "WhatsApp travado: empresa só e-mail" : "WhatsApp (chega na parte 3)"}</label>
                    </div>
                    <div className="orc-botoes">
                      <button type="button" className="primario" disabled title="Chega na parte 2">Enviar</button>
                      <button type="button" onClick={imprimir} disabled={!previa}>🖨️ Imprimir o que estou vendo</button>
                      <button type="button" onClick={baixar} disabled={!escolhidas.length}>⬇️ Baixar marcadas ({escolhidas.length})</button>
                    </div>
                    {(aviso || carregando) && <p className="suave pequeno" data-teste="aviso-orc">{carregando ? "Guardando…" : aviso}</p>}
                  </section>

                  <section className="orc-previa">
                    {previa ? (
                      <iframe ref={quadroPrevia} key={previa} src={urlPdf(previa)} title="Prévia do orçamento" />
                    ) : (
                      <p className="suave">Aperte &quot;Ver&quot; em uma máquina para ler o orçamento.</p>
                    )}
                  </section>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
