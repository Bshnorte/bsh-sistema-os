"use client";

import { useEffect, useState, useTransition } from "react";
import type { EnvioOs, Luz } from "@/lib/entrada-envio";
import { avisadoAMao, luzesDoEnvio, reenviarDoEnvio, reimprimirEtiquetaDoEnvio } from "./acoes";

const COR: Record<Luz, { bola: string; fundo: string; texto: string }> = {
  verde: { bola: "#12873f", fundo: "#e7f6ec", texto: "#1d4d2c" },
  amarela: { bola: "#d29b00", fundo: "#fff6dc", texto: "#5c4400" },
  vermelha: { bola: "#b42318", fundo: "#fdecea", texto: "#7a1d14" },
  cinza: { bola: "#98a2b3", fundo: "#f2f4f7", texto: "#475467" },
};

export function Bolinha({ luz, tamanho = 14 }: { luz: Luz; tamanho?: number }) {
  return <span aria-label={luz} style={{ width: tamanho, height: tamanho, borderRadius: "50%", background: COR[luz].bola, display: "inline-block", flex: "none" }} />;
}

function Caixa({ nome, luz, detalhe }: { nome: string; luz: Luz; detalhe: string | null }) {
  return (
    <div style={{ background: COR[luz].fundo, borderRadius: 10, padding: 12 }} data-teste={`luz-${nome.toLowerCase()}`} data-luz={luz}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 600 }}><Bolinha luz={luz} />{nome}</div>
      <div style={{ fontSize: 13, color: COR[luz].texto, marginTop: 6 }}>{detalhe || (luz === "amarela" ? "Em andamento…" : "—")}</div>
    </div>
  );
}

/** As 4 luzes de uma OS, conferindo sozinho enquanto alguma está amarela (até ~5 min). */
export default function Luzes({ inicial, embutido }: { inicial: EnvioOs; embutido?: boolean }) {
  const [e, setE] = useState(inicial);
  const [aviso, setAviso] = useState("");
  const [pedirConfirmacao, setPedirConfirmacao] = useState(false);
  const [ocupado, iniciar] = useTransition();
  const andando = [e.luz_etiqueta, e.luz_mensagem, e.luz_entrega].includes("amarela");

  useEffect(() => {
    if (!andando) return;
    let voltas = 0;
    const t = setInterval(async () => {
      voltas++;
      const novo = await luzesDoEnvio(e.id);
      if (novo) setE(novo);
      if (voltas >= 60) clearInterval(t);
    }, 5000);
    return () => clearInterval(t);
  }, [andando, e.id]);

  const vermelha = [e.luz_bling, e.luz_etiqueta, e.luz_mensagem, e.luz_entrega].includes("vermelha");
  const reenviar = (confirmado: boolean) => iniciar(async () => {
    const r = await reenviarDoEnvio(e.id, confirmado);
    setAviso(r.texto);
    setPedirConfirmacao(!r.ok && /Confirme/.test(r.texto));
    const novo = await luzesDoEnvio(e.id);
    if (novo) setE(novo);
  });

  return (
    <div className={embutido ? "luzes-embutidas" : "cartao"} data-teste="luzes" style={vermelha && !embutido ? { borderColor: "#f1c0bb" } : undefined}>
      {vermelha && embutido && <p className="mensagem erro" role="alert" data-teste="faixa-vermelha"><strong>Algo não saiu.</strong> Veja a luz vermelha e use o botão abaixo. Ela também diz quem foi avisado na Chavinha.</p>}
      {!vermelha && embutido && !andando && <p className="mensagem ok" role="status" data-teste="faixa-ok"><strong>Tudo certo:</strong> {e.luz_mensagem === "cinza" ? "OS no Bling e etiqueta impressa. Esta empresa não recebe WhatsApp." : "OS no Bling, etiqueta impressa e cliente avisado."}</p>}
      {embutido ? <h3>OS {e.numero} · {e.cliente ?? ""} {e.formato === "garantia" && <span className="etiqueta">garantia</span>}</h3>
        : <h2>OS {e.numero} · {e.cliente ?? ""} {e.formato === "garantia" && <span className="etiqueta">garantia</span>}</h2>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
        <Caixa nome="Bling" luz={e.luz_bling} detalhe={e.detalhe_bling} />
        <Caixa nome="Etiqueta" luz={e.luz_etiqueta} detalhe={e.detalhe_etiqueta} />
        <Caixa nome="Mensagem" luz={e.luz_mensagem} detalhe={e.detalhe_mensagem} />
        <Caixa nome="Entrega" luz={e.luz_entrega} detalhe={e.detalhe_entrega} />
      </div>
      {andando && <p className="pequeno suave">Conferindo sozinho a cada 5 segundos…</p>}
      {e.avisado_a_mao_em && <p className="pequeno">Cliente avisado à mão por {e.avisado_a_mao_por}.</p>}
      <p className="acoes" style={{ marginTop: 12 }}>
        {e.luz_etiqueta === "vermelha" && (
          <button type="button" className="secundario" disabled={ocupado} data-teste="reimprimir-envio"
            onClick={() => iniciar(async () => { await reimprimirEtiquetaDoEnvio(e.id); const n = await luzesDoEnvio(e.id); if (n) setE(n); })}>Reimprimir etiqueta</button>
        )}
        <button type="button" className={vermelha ? undefined : "secundario"} disabled={ocupado} data-teste="reenviar-envio" onClick={() => reenviar(false)}>
          {ocupado ? "Enviando…" : "Reenviar mensagem"}
        </button>
        {pedirConfirmacao && (
          <button type="button" disabled={ocupado} data-teste="reenviar-confirmado" onClick={() => reenviar(true)}>Mandar de novo mesmo assim</button>
        )}
        {vermelha && !e.avisado_a_mao_em && (
          <button type="button" className="secundario" disabled={ocupado} data-teste="avisado-a-mao"
            onClick={() => iniciar(async () => { await avisadoAMao(e.id); setE({ ...e, avisado_a_mao_em: new Date().toISOString(), avisado_a_mao_por: "você" }); })}>Avisei o cliente à mão</button>
        )}
      </p>
      {aviso && <p className="pequeno" data-teste="aviso-envio">{aviso}</p>}
      <p className="pequeno suave">Reenviar não reimprime a etiqueta nem regrava no Bling. Se a mensagem já tinha saído, pede confirmação.</p>
    </div>
  );
}
