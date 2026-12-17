"use client";

import { useState, useTransition } from "react";
import { consultarCodigos, lerNomesProdutosBling, recarregarDePara, type LinhaConsulta } from "./acoes-de-para";
import { NOME_FONTE } from "@/lib/de-para";

// Consulta de/para de códigos de peça (gestor, 17/12/2026). Só leitura.
export default function DePara({ resumo }: { resumo: { total: number; porFonte: Record<string, number>; atualizadoEm: string | null } | null }) {
  const [texto, setTexto] = useState("");
  const [modelo, setModelo] = useState("");
  const [linhas, setLinhas] = useState<LinhaConsulta[] | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; erro?: string } | null>(null);
  const [ocupado, iniciar] = useTransition();

  const consultar = () => iniciar(async () => {
    setMsg(null);
    const r = await consultarCodigos(texto, modelo);
    if (r.erro) setMsg({ erro: r.erro });
    setLinhas(r.linhas ?? null);
  });
  const recarregar = () => iniciar(async () => setMsg(await recarregarDePara()));
  // Lê os nomes de todos os produtos do Bling (só leitura), parte por parte, e recarrega a tabela.
  const lerBling = () => iniciar(async () => {
    const inicio = new Date().toISOString();
    let pagina: number | null = 1;
    let lidos = 0;
    let guardados = 0;
    while (pagina !== null) {
      setMsg({ ok: `Lendo produtos do Bling… ${lidos} lidos, ${guardados} com código antigo no nome.` });
      const r = await lerNomesProdutosBling(pagina, inicio);
      if ("erro" in r && r.erro) { setMsg({ erro: r.erro }); return; }
      const parte = r as { proxima: number | null; lidos: number; guardados: number };
      lidos += parte.lidos;
      guardados += parte.guardados;
      pagina = parte.proxima;
    }
    const t = await recarregarDePara();
    setMsg(t.erro ? t : { ok: `${lidos} produtos lidos no Bling, ${guardados} com código no nome. ${t.ok}` });
  });

  return (
    <section className="cartao">
      <h2><span className="n">⇄</span>De/para de códigos de peça</h2>
      {resumo === null ? (
        <p className="mensagem aviso">A tabela de/para ainda não existe no banco: aplique o SQL 20261217010000 no Supabase.</p>
      ) : (
        <p className="pequeno suave">
          {resumo.total} trocas ({Object.entries(resumo.porFonte).filter(([, n]) => n).map(([f, n]) => `${NOME_FONTE[f as keyof typeof NOME_FONTE]} ${n}`).join(" · ")})
          {resumo.atualizadoEm ? `, atualizada em ${new Date(resumo.atualizadoEm).toLocaleString("pt-BR", { timeZone: "America/Manaus" })}` : ""}.
          {" "}A IA usa esta tabela para sugerir o código atual nas revisões de OS e nas perguntas técnicas.
        </p>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "8px 0" }}>
        <input value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => e.key === "Enter" && consultar()}
          placeholder="Códigos de peça (um ou vários)" aria-label="Códigos de peça" style={{ flex: 2 }} />
        <input value={modelo} onChange={(e) => setModelo(e.target.value)} placeholder="Modelo (opcional)" aria-label="Modelo da máquina" style={{ flex: 1 }} />
        <button type="button" className="botao" onClick={consultar} disabled={ocupado || !texto.trim()}>Consultar</button>
        <button type="button" className="botao secundario" onClick={recarregar} disabled={ocupado || resumo === null}>Atualizar tabela</button>
        <button type="button" className="botao secundario" onClick={lerBling} disabled={ocupado || resumo === null}
          title="Lê o nome de todos os produtos do Bling (só leitura) e acrescenta à tabela os códigos antigos anotados no nome">Ler produtos do Bling</button>
      </div>
      {msg?.erro && <p className="mensagem erro">{msg.erro}</p>}
      {msg?.ok && <p className="mensagem ok">{msg.ok}</p>}
      {linhas && (
        <table className="tabela-simples">
          <thead><tr><th>Código</th><th>Código atual</th><th>Fonte</th><th>Avisos</th></tr></thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.pedido}>
                <td>{l.pedido}</td>
                <td>{l.r && l.r.caminho.length ? <><strong>{l.r.atualTexto}</strong>{l.r.descricaoAtual ? <span className="suave pequeno"> {l.r.descricaoAtual}</span> : null}{l.r.caminho.length > 1 && <div className="pequeno suave">via {l.r.caminho.slice(0, -1).map((c) => c.texto).join(" → ")}</div>}</> : <span className="suave">sem troca</span>}</td>
                <td className="pequeno">{l.fontes.join(", ")}</td>
                <td className="pequeno">
                  {l.r?.divergentes.map((d) => <div key={d.atual}>Outra fonte indica {d.atual} ({NOME_FONTE[d.fonte]}): conferir</div>)}
                  {l.r?.equivalentes.length ? <div>Equivalente: {l.r.equivalentes.map((e) => e.texto).join(", ")}</div> : null}
                  {l.r?.relacionados.length ? <div>No nome do Bling (a confirmar): {l.r.relacionados.map((e) => e.texto).join(", ")}</div> : null}
                  {l.r?.laco && <div>Fontes em laço (ida e volta)</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
