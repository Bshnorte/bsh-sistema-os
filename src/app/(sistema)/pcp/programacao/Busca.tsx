"use client";

import { useEffect, useRef, useState } from "react";
import { achar, ehPergunta, SUGESTOES, type ItemResposta, type Resposta } from "@/lib/busca-pcp";
import { maiuscula, NOME_SINAL, type LinhaOs } from "@/lib/programacao";
import { Bolsa } from "../ui";
import { perguntar } from "./acoes";

// Um campo só (gestor, 26/12/2026): acha a OS enquanto digita e responde perguntas no Enter.

export const Selo = ({ l }: { l: LinhaOs }) => (l.sinal ? <span className={`of-selo ${l.sinal}`}>{NOME_SINAL[l.sinal]}{l.excecao && <small> exceção de sábado</small>}</span> : null);
type Feito = { v: string; r?: Resposta; naoSei?: boolean; erro?: string };

export function Busca({ linhas, texto, mudar, abrir, fazer, liberar, mandar, ocupado }: {
  linhas: LinhaOs[]; texto: string; mudar: (t: string) => void; abrir: (id: number) => void; fazer: (l: LinhaOs) => void; liberar: (id: number) => void; mandar: (id: number) => void; ocupado: boolean;
}) {
  const [aberta, setAberta] = useState(false), [todas, setTodas] = useState(false), [feito, setFeito] = useState<Feito | null>(null), [lendo, setLendo] = useState("");
  const campo = useRef<HTMLInputElement>(null), caixa = useRef<HTMLElement>(null), vez = useRef(0);
  useEffect(() => {
    const fora = (e: MouseEvent) => { if (!caixa.current?.contains(e.target as Node) && !campo.current?.value) setAberta(false); };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, []);
  const v = texto.trim(), exata = linhas.find((l) => l.n === v), acha = v && !exata ? achar(linhas, v) : [], pergunta = ehPergunta(v);
  const enviar = (t: string) => {
    const minha = ++vez.current;
    setLendo(t); setTodas(false);
    perguntar(t).then((r) => ({ v: t, r: r.resposta, naoSei: r.naoSei, erro: r.erro }), () => ({ v: t, erro: "Sem resposta do sistema. Confira a internet e tente de novo." }))
      .then((f) => { if (minha === vez.current) { setFeito(f); setLendo(""); } });
  };
  const usar = (t: string) => { mudar(t); setAberta(true); enviar(t); campo.current?.focus(); };
  const resp = feito?.v === v && v ? feito : null, r = resp?.r, ficha = exata ?? (r?.ficha != null ? linhas.find((l) => l.id === r.ficha) : undefined);
  const doLocal = acha.map((l): ItemResposta => ({ id: l.id, n: l.n, titulo: `${l.maq}, ${l.cli}`, texto: [l.situacao, l.local ?? "sem local", l.sacola != null ? `S${l.sacola}` : "", l.pronta].filter(Boolean).join(", ") }));
  const itens = r ? r.itens : doLocal, vis = todas ? itens : itens.slice(0, 6);
  const Sugestoes = <div className="of-sgs">{SUGESTOES.map((s) => <button key={s} type="button" className="of-b" onClick={() => usar(s)}>{s}</button>)}</div>;
  return (
    <section className="of-bsc" ref={caixa} data-teste="busca">
      <form onSubmit={(e) => { e.preventDefault(); if (v && !exata) enviar(v); }} role="search">
        <input ref={campo} type="search" autoComplete="off" maxLength={300} aria-label="Buscar ou perguntar" placeholder="Busque a OS, cliente, máquina, peça ou sacola, ou escreva a pergunta" value={texto} onFocus={() => setAberta(true)}
          onChange={(e) => { mudar(e.target.value); setAberta(true); setTodas(false); }} onKeyDown={(e) => { if (e.key === "Escape") { mudar(""); setAberta(false); } }} data-teste="busca-campo" />
        {v && !exata && (pergunta || !acha.length) && <button className="of-b p" disabled={Boolean(lendo)} data-teste="perguntar">Perguntar</button>}
        {v && <button type="button" className="of-b" onClick={() => { mudar(""); setFeito(null); setAberta(false); }}>Limpar</button>}
      </form>
      {(aberta || v) && (
        <div className="of-cx of-resp" aria-live="polite" data-teste="resposta">
          {!v ? Sugestoes : lendo === v ? <p className="of-s">Conferindo…</p> : (
            <>
              {r?.titulo && <p className="of-fr">{r.titulo}</p>}
              {ficha && <Ficha l={ficha} frase={r?.titulo ?? ""} abrir={abrir} fazer={fazer} ocupado={ocupado} />}
              {resp?.erro && <p className="of-r">{resp.erro}</p>}
              {vis.length > 0 && <ul className="of-rl">{vis.map((x, i) => (
                <li key={`${x.n}${i}`}>{x.id != null ? <button type="button" className="of-num" onClick={() => abrir(x.id!)}>{x.n}</button> : <b>{x.n}</b>}<span>{x.titulo}{x.texto && <small>{maiuscula(x.texto)}</small>}</span>
                  {x.pergunta ? <button type="button" className="of-b" onClick={() => usar(x.pergunta!)}>Esta</button> : x.mandar && x.id != null ? <button type="button" className="of-b" disabled={ocupado} onClick={() => mandar(x.id!)}>Mandar</button> : <span />}</li>
              ))}</ul>}
              {itens.length > vis.length && <button type="button" className="of-ln" onClick={() => setTodas(true)}>Ver mais {itens.length - vis.length}</button>}
              {r?.nota && <p>{r.nota}</p>}
              {r?.liberar != null && <div className="of-acoes"><button type="button" className="of-b" disabled={ocupado} onClick={() => liberar(r.liberar!)}>Liberar sem a peça</button></div>}
              {resp?.naoSei && !acha.length && <><p className="of-fr">Não encontrei isso.</p><p>Tente o número da OS, o cliente, a máquina, a peça ou a sacola, ou uma destas perguntas:</p>{Sugestoes}</>}
              {!resp && !ficha && !acha.length && <p className="of-s">Aperte Enter para perguntar.</p>}
              {(r || ficha || acha.length > 0) && <small className="of-fonte">{r?.simulacao ? "Simulação com a programação de agora. Nada mudou." : "Dos registros do sistema."}</small>}
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** Tudo o que se pergunta sobre uma OS, sem abrir nada. */
function Ficha({ l, frase, abrir, fazer, ocupado }: { l: LinhaOs; frase: string; abrir: (id: number) => void; fazer: (l: LinhaOs) => void; ocupado: boolean }) {
  const dados: [string, React.ReactNode][] = [["Local", l.local ?? "sem local"], ["Sacola", l.sacola != null ? <span className="of-bolsa"><Bolsa n={l.sacola} cheia={Boolean(l.pecas && l.pecas[0] >= l.pecas[1])} /></span> : "–"]];
  if (l.lavada != null) dados.push(["Lavada", l.lavada ? "sim" : "não"]);
  if (l.pecas?.[1]) dados.push(["Peças", `${l.pecas[0]} de ${l.pecas[1]} na sacola`]);
  dados.push(["Cliente vem", l.velha ? `venceu há ${l.velha.dias} dias` : l.vem || "sem data"], ["Fica pronta", l.pronta ? maiuscula(l.pronta) : "sem previsão"]);
  if (l.slot) dados.push(["Próximo serviço", l.slot.texto]);
  return (
    <div className="of-ficha" data-teste="ficha">
      <div className="of-ft"><button type="button" className="of-num" onClick={() => abrir(l.id)}>{l.n}</button><span><b>{l.maq}</b><small>{l.cli}</small></span>{l.situacao && <span className="of-tg">{l.situacao}</span>}<Selo l={l} /></div>
      <dl>{dados.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
      {l.segura && !frase.includes(l.segura.que) && <p><b>O que segura:</b> {l.segura.que}. <b>Quem resolve:</b> {l.segura.quem}.</p>}
      <div className="of-acoes">{l.acao && <button type="button" className={`of-b${l.acao.tipo === "liberar" ? "" : " p"}`} disabled={ocupado} onClick={() => fazer(l)}>{l.acao.texto}</button>}<button type="button" className="of-b" onClick={() => abrir(l.id)}>Abrir a OS</button></div>
    </div>
  );
}
