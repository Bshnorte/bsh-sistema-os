"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Caso } from "@/lib/ia-casos";
import { dolarFino } from "@/lib/ia-precos";
import { avaliar, novaRodada, rodarCaso, revelar } from "./acoes";

// Teste cego: os mesmos 12 casos vão ao ChatGPT e ao Claude; o gestor vê só "A" e "B",
// dá nota de 1 a 5 e só depois de "Revelar" descobre quem é quem.

export type RespostaTeste = {
  id: string;
  caso: string;
  tarefa: string;
  rotulo: "A" | "B";
  provedor: string | null;
  modelo: string | null;
  resposta: string | null;
  erro: string | null;
  custo_usd: number;
  ms: number | null;
  nota: number | null;
  erro_grave: boolean;
  comentario: string | null;
};

const NOME: Record<string, string> = { openai: "ChatGPT", anthropic: "Claude" };

export function TesteCego({ rodada, casos, respostas }: {
  rodada: { numero: number; revelado: boolean } | null;
  casos: Caso[];
  respostas: RespostaTeste[];
}) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [rodando, setRodando] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();

  const porCaso = new Map<string, RespostaTeste[]>();
  for (const r of respostas) porCaso.set(r.caso, [...(porCaso.get(r.caso) ?? []), r]);
  const faltam = casos.filter((c) => (porCaso.get(c.id)?.length ?? 0) < 2);
  const avaliadas = respostas.filter((r) => r.nota != null).length;

  const criar = () => iniciar(async () => {
    const r = await novaRodada();
    setMsg(r.erro ?? null);
    router.refresh();
  });

  const rodar = async (ids: string[]) => {
    if (!rodada) return;
    setMsg(null);
    for (const id of ids) {
      setRodando(id);
      const r = await rodarCaso(rodada.numero, id);
      if (r.erro) { setMsg(r.erro); break; }
      router.refresh();
    }
    setRodando(null);
    router.refresh();
  };

  const mostrar = () => iniciar(async () => {
    if (!rodada) return;
    const r = await revelar(rodada.numero);
    setMsg(r.erro ?? null);
    router.refresh();
  });

  return (
    <section className="cartao" data-teste="ia-teste-cego">
      <h2>Teste cego {rodada ? `(rodada ${rodada.numero})` : ""}</h2>
      <p className="suave">
        Cada caso vai aos dois ao mesmo tempo, com as mesmas instruções e os mesmos dados. Você vê só &quot;A&quot; e &quot;B&quot;
        (sorteados em cada caso), dá nota de 1 a 5 e marca erro grave quando a resposta inventa ou erra algo importante.
        Depois clique em Revelar. Custo da rodada inteira: menos de US$ 2.
      </p>
      <p>
        <button type="button" className="botao" onClick={criar} disabled={ocupado || rodando != null}>Nova rodada</button>{" "}
        {rodada && !rodada.revelado && (
          <>
            <button type="button" className="botao" disabled={ocupado || rodando != null || faltam.length === 0}
              onClick={() => rodar(faltam.map((c) => c.id))}>
              {faltam.length ? `Rodar os ${faltam.length} casos que faltam` : "Todos os casos rodados"}
            </button>{" "}
            <button type="button" className="botao" disabled={ocupado || rodando != null || respostas.length === 0} onClick={mostrar}>
              Revelar quem é quem ({avaliadas} de {respostas.length} com nota)
            </button>
          </>
        )}
        {rodada?.revelado && <span className="selo">Revelada: para testar de novo, comece uma nova rodada</span>}
      </p>
      {rodando && <p className="mensagem">Rodando: {casos.find((c) => c.id === rodando)?.titulo}… (pode levar até 1 minuto)</p>}
      {msg && <p className="mensagem erro">{msg}</p>}
      {!rodada && <p className="suave">Nenhuma rodada ainda. Clique em &quot;Nova rodada&quot; para começar.</p>}

      {rodada && casos.map((c) => {
        const lista = (porCaso.get(c.id) ?? []).sort((a, b) => a.rotulo.localeCompare(b.rotulo));
        return (
          <div key={c.id} className="ia-caso">
            <h3>{c.titulo}</h3>
            <p className="pequeno"><strong>Pergunta:</strong> {c.pergunta}</p>
            {lista.length === 0 ? (
              !rodada.revelado && (
                <button type="button" className="botao" disabled={ocupado || rodando != null} onClick={() => rodar([c.id])}>
                  Rodar este caso
                </button>
              )
            ) : (
              <div className="ia-colunas">
                {lista.map((r) => <Resposta key={r.id} r={r} bloqueada={rodada.revelado} />)}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

function Resposta({ r, bloqueada }: { r: RespostaTeste; bloqueada: boolean }) {
  const router = useRouter();
  const [nota, setNota] = useState<number | null>(r.nota);
  const [grave, setGrave] = useState(r.erro_grave);
  const [comentario, setComentario] = useState(r.comentario ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [salvando, iniciar] = useTransition();

  const salvar = (n: number | null, g: boolean, txt: string) => iniciar(async () => {
    const res = await avaliar(r.id, n, g, txt);
    setMsg(res.erro ?? "Salvo.");
    router.refresh();
  });

  return (
    <div className="ia-resposta">
      <h4>
        Resposta {r.rotulo}
        {r.provedor && <> · <strong>{NOME[r.provedor] ?? r.provedor}</strong> ({r.modelo})</>}
      </h4>
      {r.erro
        ? <p className="mensagem erro">{r.erro}</p>
        : <div className="ia-texto">{r.resposta}</div>}
      <p className="pequeno suave">
        {r.ms != null ? `${Math.round(r.ms / 1000)} s` : ""}{r.provedor ? ` · ${dolarFino(r.custo_usd)}` : ""}
      </p>
      <div className="ia-notas">
        Nota:{" "}
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" disabled={bloqueada || salvando}
            className={`botao ${nota === n ? "ia-nota-marcada" : ""}`}
            onClick={() => { setNota(n); salvar(n, grave, comentario); }}>{n}</button>
        ))}
        <label style={{ marginLeft: 12 }}>
          <input type="checkbox" checked={grave} disabled={bloqueada || salvando}
            onChange={(e) => { setGrave(e.target.checked); salvar(nota, e.target.checked, comentario); }} /> Erro grave
        </label>
      </div>
      <textarea rows={2} maxLength={500} placeholder="Comentário (opcional)" value={comentario} disabled={bloqueada}
        onChange={(e) => setComentario(e.target.value)}
        onBlur={() => { if (comentario !== (r.comentario ?? "")) salvar(nota, grave, comentario); }}
        style={{ width: "100%" }} />
      {msg && <span className="pequeno suave">{msg}</span>}
    </div>
  );
}
