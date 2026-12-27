"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { GRUPOS_DO_DIA, type Pergunta, type Resposta, type Tarefa } from "@/lib/conducao";
import type { Conducao } from "@/lib/conducao-servidor";
import { comecarDia, deixarParaDepois, responderPosicao } from "./acoes-conducao";
import type { useAcao } from "./ui";

type Acao = ReturnType<typeof useAcao>;
const conta = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;

/** Marcus acompanha: o que o Henrique respondeu e o que falta. */
function Posicao({ d }: { d: Conducao }) {
  return (
    <section className="of-cx of-pos" data-teste="posicao-gestor">
      <h2>Posição do PCP{d.rodada && `, ${d.rodada}`} {d.rodada && <span className={`of-tg${d.perguntas.length ? d.semResposta ? " r" : " a" : " o"}`}>{d.perguntas.length ? `${conta(d.perguntas.length, "resposta faltando", "respostas faltando")}` : "completa"}</span>}</h2>
      <div className="of-pos-n">{d.resumo.map(([a, b]) => <span key={a}><small>{a}</small><b>{b}</b></span>)}</div>
      {(d.respostas.length > 0 || d.perguntas.length > 0) && <ul>
        {d.perguntas.map((p) => <li key={p.chave}><b>{p.titulo}</b> <small>{d.semResposta ? "sem resposta há mais de 1 hora" : "ainda sem resposta"}</small></li>)}
        {d.respostas.map((r, i) => <li key={i}>{r.texto} <small>{r.hora}</small></li>)}
      </ul>}
      <p className="of-s">{d.tarefas.length ? `${conta(d.tarefas.length, "tarefa", "tarefas")} na fila do PCP. A primeira: ${d.tarefas[0].titulo}.` : "Nenhuma tarefa na fila do PCP."} A Chavinha pergunta de novo {d.proxima}.</p>
    </section>
  );
}

function Cartao({ p, acao, abrir }: { p: Pergunta; acao: Acao; abrir: (p: Pergunta) => void }) {
  const [data, setData] = useState<string | null>(null);
  const responder = (r: Resposta) => {
    if (["terminei", "respondeu", "chegou"].includes(r)) return abrir(p);
    if (r === "dia") return setData(data == null ? "" : null);
    acao.rodar(() => responderPosicao(p.chave, r));
  };
  return (
    <div className="of-cq" data-teste="pergunta">
      <p><b>{p.titulo}</b><br />{p.texto}</p>
      <div className="of-cops">{p.opcoes.map(([r, nome]) => <button key={r} type="button" className="of-b" aria-expanded={r === "dia" ? data != null : undefined} disabled={acao.ocupado} onClick={() => responder(r)}>{nome}</button>)}</div>
      {data != null && <div className="of-cops"><label>Que dia chega? <input type="date" value={data} onChange={(e) => setData(e.target.value)} /></label><button type="button" className="of-b p" disabled={acao.ocupado || !data} onClick={() => acao.rodar(() => responderPosicao(p.chave, "dia", data), () => setData(null))}>Salvar</button></div>}
    </div>
  );
}

/** O sistema conduz: uma tarefa por vez, a fila embaixo e a posição ao lado. */
export function Conduz({ d, gestor, acao, atender, separar }: { d: Conducao; gestor: boolean; acao: Acao; atender: (t: Tarefa) => void; separar: (ids: number[]) => void }) {
  const router = useRouter(), [foco, setFoco] = useState<string | null>(null), [todas, setTodas] = useState(false);
  if (gestor) return <Posicao d={d} />;
  if (d.manha) {
    const { lista, equipe } = d.manha;
    return (
      <section className="of-cx of-agora" data-teste="manha">
        <h2>Bom dia. {lista.length ? `${lista.length === 1 ? "Esta é a sua tarefa" : `Estas são as suas ${lista.length} tarefas`} de hoje.` : "Nenhuma tarefa pendente agora."}</h2>
        {GRUPOS_DO_DIA.map((nome, g) => {
          const l = lista.map((x, i) => ({ x, i })).filter(({ x }) => x.grupo === g);
          return l.length > 0 && <div key={nome}><h3 className={`g${g}`}>{nome}</h3><ol start={l[0].i + 1}>{l.map(({ x, i }) => <li key={i}><b>{x.titulo}</b><small>{x.porque}</small></li>)}</ol></div>;
        })}
        {equipe.length > 0 && <p className="of-s">{equipe.join(". ")}.</p>}
        <button type="button" className="of-b p" disabled={acao.ocupado} onClick={() => acao.rodar(comecarDia)} data-teste="comecar-dia">{lista.length ? "Começar pela primeira" : "Começar o dia"}</button>
      </section>
    );
  }
  const t = d.tarefas.find((x) => x.chave === foco) ?? d.tarefas[0], resto = d.tarefas.filter((x) => x !== t), vistas = todas ? resto : resto.slice(0, 5);
  const abrir = (p: Pergunta) => (p.tipo === "sep" ? separar(p.ids) : router.push(`/pcp/compra?lote=${p.lote}`));
  return (
    <div className={`of-conduz${d.rodada ? "" : " so"}`}>
      <div>
        <section className="of-cx of-agora" data-teste="faca-agora">
          <h2>Faça agora {t && t.grupo < 2 && <span className={`of-tg ${t.grupo ? "a" : "r"}`}>{GRUPOS_DO_DIA[t.grupo].toLowerCase()}</span>}</h2>
          {!t ? <p>Tudo em dia. A próxima tarefa aparece aqui sozinha.</p> : <>
            <p className="of-tt">{t.titulo}</p>
            {t.porque && <p>{t.porque}</p>}
            {t.itens.length > 1 && <ul>{t.itens.slice(0, 6).map((i, k) => <li key={k}><b>{i.n}</b> {i.texto}</li>)}{t.itens.length > 6 && <li>e mais {t.itens.length - 6}</li>}</ul>}
            <div className="of-cops"><button type="button" className="of-b p" disabled={acao.ocupado} onClick={() => { setFoco(null); atender(t); }} data-teste="fazer">{t.botao}</button>
              {resto.length > 0 && <button type="button" className="of-ln" disabled={acao.ocupado} onClick={() => acao.rodar(() => deixarParaDepois(t.chave), () => setFoco(null))} data-teste="depois">Agora não</button>}</div>
          </>}
        </section>
        {resto.length > 0 && (
          <section className="of-cx of-fila" data-teste="fila">
            <h2>Depois desta <span className="of-tg">{resto.length}</span></h2>
            {vistas.map((x) => <button key={x.chave} type="button" onClick={() => setFoco(x.chave)}>{x.titulo}{x.grupo === 0 && <span className="of-tg r">cliente esperando</span>}</button>)}
            {resto.length > 5 && <button type="button" className="of-ln" onClick={() => setTodas(!todas)}>{todas ? "Mostrar só 5" : `Ver mais ${resto.length - 5}`}</button>}
          </section>
        )}
      </div>
      {d.rodada && (
        <section className="of-cx" data-teste="posicao">
          <h2>Posição das {d.rodada} {d.perguntas.length > 0 && <span className="of-tg a">{d.perguntas.length}</span>}</h2>
          {d.semResposta && <p className="of-r">Passou 1 hora sem resposta. O Marcus foi avisado.</p>}
          {d.perguntas.length ? d.perguntas.map((p) => <Cartao key={p.chave} p={p} acao={acao} abrir={abrir} />) : <p>Nada a responder. A próxima é {d.proxima}, só do que estiver em aberto.</p>}
        </section>
      )}
    </div>
  );
}
