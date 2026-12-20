"use client";

import { useState, useTransition } from "react";
import type { TesteDocumento as Teste } from "@/lib/revisao-ia-servidor";
import { testarDocumento } from "./acoes";

// Teste do documento mestre (gestor, 20/12/2026): mesma OS, mesmos dados da última revisão,
// só muda o documento. Mostra antes x depois lado a lado. Nada vai ao Bling e nada é salvo.

const NOME = { verde: "APROVADO", amarelo: "ATENÇÃO", vermelho: "REPROVADO" } as const;
const SELO = { verde: "selo-verde", amarelo: "selo-laranja", vermelho: "selo-vermelho" } as const;

function Coluna({ titulo, cor, p }: { titulo: string; cor: keyof typeof NOME; p: Teste["antes"]["parecer"] }) {
  const lista = (t: string, l: string[]) => l.length > 0 && (
    <><p style={{ margin: "8px 0 2px" }}><strong>{t}</strong></p><ul style={{ margin: 0 }}>{l.map((x, i) => <li key={i}>{x}</li>)}</ul></>
  );
  return (
    <div className="cartao" style={{ flex: "1 1 320px", minWidth: 0 }}>
      <p><strong>{titulo}</strong> <span className={`selo ${SELO[cor]}`}>{NOME[cor]}</span></p>
      <p>{p.resumo}</p>
      {lista("O que corrigir", p.bloqueia)}
      {lista("Sugestões", p.sugestoes)}
      {lista("Confirmar com o técnico", p.confirmar)}
      {lista("Está certo", p.confere)}
    </div>
  );
}

const urlPdf = (b64: string | null | undefined) => {
  if (!b64) return null;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
};

export function TesteDocumento({ temDocumento }: { temDocumento: boolean }) {
  const [numero, setNumero] = useState("95036");
  const [res, setRes] = useState<Teste | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();
  const [links, setLinks] = useState<{ antes: string | null; depois: string | null }>({ antes: null, depois: null });
  const rodar = () => iniciar(async () => {
    setErro(null); setRes(null);
    const r = await testarDocumento(numero);
    if (links.antes) URL.revokeObjectURL(links.antes);
    if (links.depois) URL.revokeObjectURL(links.depois);
    setLinks({ antes: urlPdf(r.teste?.pdfAntes), depois: urlPdf(r.teste?.pdfDepois) });
    if (r.erro) setErro(r.erro); else setRes(r.teste ?? null);
  });

  return (
    <section className="cartao" data-teste="ia-teste-documento">
      <h2>Testar o documento mestre numa OS</h2>
      <p className="suave">
        Pega a última revisão da OS e pergunta de novo à IA com os <strong>mesmos dados</strong>, agora com o documento mestre.
        Mostra antes e depois lado a lado. Nada vai ao Bling e nada é salvo (só o gasto da IA conta).
      </p>
      <p>
        <label>OS nº <input value={numero} onChange={(e) => setNumero(e.target.value)} inputMode="numeric" style={{ width: 100 }} /></label>{" "}
        <button type="button" className="botao" onClick={rodar} disabled={ocupado || !temDocumento || !numero.trim()}>
          {ocupado ? "A IA está lendo… (até 1 minuto)" : "Testar"}
        </button>
        {!temDocumento && <span className="pequeno suave" style={{ marginLeft: 8 }}>Salve o documento antes.</span>}
      </p>
      {erro && <p className="mensagem erro" role="status">{erro}</p>}
      {res && (
        <>
          <p className="pequeno suave">
            OS {res.numero} · revisão v{res.versaoRevisao}{res.revisadaEm ? ` de ${new Date(res.revisadaEm).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}
            {" "}x documento versão {res.versaoDocumento} · {res.modelo || "—"} · US$ {res.custoUSD.toFixed(3)}
          </p>
          <p style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {links.depois && <a className="botao" href={links.depois} target="_blank" rel="noopener">📄 Relatório completo COM o documento</a>}
            {links.antes && <a className="botao-secundario" href={links.antes} target="_blank" rel="noopener">📄 Relatório como é hoje</a>}
            {!links.depois && !links.antes && <span className="pequeno suave">O PDF não foi gerado; veja o comparativo abaixo.</span>}
          </p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Coluna titulo="Antes (regras do programa)" cor={res.antes.cor} p={res.antes.parecer} />
            {res.depois
              ? <Coluna titulo={`Depois (com o documento v${res.versaoDocumento})`} cor={res.depois.cor} p={res.depois.parecer} />
              : <div className="cartao" style={{ flex: "1 1 320px" }}><p className="mensagem erro">{res.erro}</p></div>}
          </div>
        </>
      )}
    </section>
  );
}
