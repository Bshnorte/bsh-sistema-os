"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ABERTOS, ANDANDO, textoEstado, type Estado, type Tipo } from "@/lib/baixa-nativa";
import { autorizarDevolucao, conferirBaixaDeNovo, resolverBaixa } from "./acoes";
import type { useAcao } from "./ui";

export type BaixaVista = { id: number; n: string; tipo: Tipo; estado: Estado; motivo: string | null; autor: string; quando: string; pecas: string[]; destino: string | null; porque: string };
type Acao = ReturnType<typeof useAcao>;

/** O robô não soube dizer: olhar de novo, ou a pessoa confere no Bling e diz o que viu. */
function EmDuvida({ b, acao }: { b: BaixaVista; acao: Acao }) {
  const [nota, setNota] = useState("");
  const que = b.tipo === "baixa" ? "A baixa aconteceu" : "A devolução aconteceu";
  return (
    <>
      <div className="of-acoes"><button type="button" className="of-b p" disabled={acao.ocupado} onClick={() => acao.rodar(() => conferirBaixaDeNovo(b.id))} data-teste="baixa-olhar">Conferir de novo no Bling</button><span className="of-s">o robô só olha, não lança nada</span></div>
      <details data-teste="baixa-na-mao"><summary>Já conferi no Bling com os meus olhos</summary>
        <div className="of-acoes">
          <input aria-label="O que você viu no Bling" placeholder="O que você viu nos lançamentos da peça" maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} />
          <button type="button" className="of-b" disabled={acao.ocupado || !nota.trim()} onClick={() => acao.rodar(() => resolverBaixa(b.id, true, nota))}>{que}</button>
          <button type="button" className="of-b" disabled={acao.ocupado || !nota.trim()} onClick={() => acao.rodar(() => resolverBaixa(b.id, false, nota))}>Não aconteceu</button>
        </div>
      </details>
    </>
  );
}

/** O estoque das entregas no Bling: o que está andando, o que espera alguém e o que acabou há pouco. */
export function Baixas({ lista, gestor, acao }: { lista: BaixaVista[]; gestor: boolean; acao: Acao }) {
  const router = useRouter(), andando = lista.some((b) => ANDANDO.includes(b.estado));
  useEffect(() => {
    if (!andando) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 5000);
    return () => clearInterval(t);
  }, [andando, router]);
  if (!lista.length) return null;
  const tom = (e: Estado) => (e === "confirmada" ? " o" : e === "recusada" || e === "incerta" || e === "divergente" ? " r" : e === "autorizar" ? " a" : "");
  return (
    <section className="of-cx" data-teste="baixas" aria-live="polite">
      <h2>Estoque no Bling</h2>
      {lista.map((b) => (
        <div key={b.id} className="of-baixa" data-teste={`baixa-${b.n}`} data-estado={b.estado}>
          <p><b>OS {b.n}</b> <span className={`of-tg${tom(b.estado)}`}>{textoEstado(b.tipo, b.estado)}</span> <span className="of-s">{b.autor}, {b.quando}. {b.pecas.join(", ")}{b.destino ? `. Volta para ${b.destino}` : ""}</span></p>
          {b.porque && b.tipo === "estorno" && ABERTOS.includes(b.estado) && <p className="of-s">Motivo: {b.porque}</p>}
          {b.motivo && b.estado !== "confirmada" && <p>{b.motivo}</p>}
          {b.estado === "autorizar" && (gestor ? (
            <div className="of-acoes">
              <button type="button" className="of-b p" disabled={acao.ocupado} onClick={() => acao.rodar(() => autorizarDevolucao(b.id, true))} data-teste="baixa-autorizar">Autorizar a devolução</button>
              <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => acao.rodar(() => autorizarDevolucao(b.id, false))}>Não autorizar</button>
            </div>
          ) : <p className="of-s">Nada muda no Bling até o gestor autorizar.</p>)}
          {(b.estado === "incerta" || b.estado === "divergente") && <EmDuvida b={b} acao={acao} />}
        </div>
      ))}
    </section>
  );
}
