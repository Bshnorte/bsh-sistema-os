"use client";

import { useEffect, useRef, useState } from "react";
import { conferirContato, DECISOES, diasSugeridos, MAX_OBS, MOTIVOS, OBJECOES, OPCOES, RESPOSTAS, textoDoContato, type Contato } from "@/lib/painel-contatos";
import { assuntoDe, diaBr, somarDias } from "@/lib/painel-filtros";
import type { OsPainel } from "./dados";
import { registrarContato } from "./contatos-acoes";

/** Janela por cima da tela (Esc e o botão Fechar fecham). */
export function Janela({ titulo, sobre, onFechar, children }: { titulo: string; sobre: string; onFechar: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className="pn-jan" aria-label={titulo} onClose={onFechar} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div className="pn-l pn-jt"><div><small>{sobre}</small><h2>{titulo}</h2></div><button type="button" className="pn-chip pn-dir" onClick={() => ref.current?.close()}>Fechar</button></div>
      <div className="pn-jc">{children}</div>
    </dialog>
  );
}

type PropsLista = { contatos: Contato[]; hoje: string; eu: string; gestor: boolean; desfazer: (c: Contato) => void };
export function Linhas({ contatos, hoje, eu, gestor, desfazer }: PropsLista) {
  return (
    <ul className="pn-hist">
      {contatos.map((c) => (
        <li key={c.id} data-teste="contato">
          <strong>{textoDoContato(c, hoje)}</strong>{c.objecoes?.length ? ` · ${c.objecoes.join(", ").toLowerCase()}` : ""}{c.obs ? ` · ${c.obs}` : ""}
          <small>OS {c.numero} · {c.quem} · {c.quando === hoje ? "hoje" : diaBr(c.quando, hoje)} às {c.hora}
            {c.quando === hoje && (c.por === eu || gestor) && <button type="button" onClick={() => desfazer(c)} data-teste="desfazer-linha">Desfazer</button>}</small>
        </li>
      ))}
    </ul>
  );
}

export function Historico(p: PropsLista & { onFechar: () => void }) {
  const [quantas, setQuantas] = useState(100);
  return (
    <Janela titulo="Quem falou, com quem e quando" sobre="Contatos registrados" onFechar={p.onFechar}>
      {p.contatos.length ? <Linhas {...p} contatos={p.contatos.slice(0, quantas)} /> : <p>Nenhum contato registrado ainda. Use o botão Registrar em uma OS.</p>}
      {p.contatos.length > quantas && <button type="button" className="pn-chip" onClick={() => setQuantas((q) => q + 100)}>Mostrar mais</button>}
    </Janela>
  );
}

export type Sugestao = { ok: true; linhas: string[] } | { ok: false; erro: string };
/**
 * "O que o cliente respondeu?": um toque registra; quando precisa de dia ou motivo, pede embaixo.
 * `soNaCentral`: aprovar e recusar ficam só na Central de Fechamento. `sugerir`: negociação na Central, com objeções e IA.
 */
export function Registrar({ o, feriados, salvou, onFechar, soNaCentral, sugerir, ...lista }: PropsLista & { soNaCentral?: boolean; sugerir?: (objecoes: string[]) => Promise<Sugestao>; o: OsPainel; feriados: ReadonlySet<string>; salvou: (c: Contato, aviso?: string) => void; onFechar: () => void }) {
  const { hoje } = lista;
  const fila = assuntoDe(o);
  const [escolha, setEscolha] = useState("");
  const [obs, setObs] = useState("");
  const [outroDia, setOutroDia] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const enviando = useRef(false); // dois cliques no mesmo instante: grava uma vez só
  const [objecoes, setObjecoes] = useState<string[]>([]), [proximo, setProximo] = useState(""), [ia, setIa] = useState<Sugestao | "lendo" | null>(null);
  const pede = escolha ? RESPOSTAS[escolha].pede : "";

  const gravar = async (resultado: string, dia: string | null = null, motivo: string | null = null) => {
    if (enviando.current) return;
    const pedido = { fila, resultado, dia, motivo, obs, objecoes, proximo: proximo || null };
    const c = conferirContato(pedido, hoje, feriados);
    if (!c.ok) return setErro(c.erro);
    enviando.current = true; setErro(""); setSalvando(true);
    try {
      const r = await registrarContato({ ...pedido, blingId: o.bling_id });
      if (r.ok) return salvou(r.contato, r.aviso);
      setErro(r.erro);
    } catch { setErro("Sem conexão: não sei se salvou. Atualize a tela antes de tentar de novo."); }
    enviando.current = false; setSalvando(false);
  };

  return (
    <Janela titulo={sugerir ? "Em negociação" : `O que ${o.cliente_id ? o.cliente : "o cliente"} respondeu?`} sobre={`OS ${o.numero} · ${sugerir ? o.cliente : o.maquina}`} onFechar={onFechar}>
      {sugerir && (
        <>
          <h3>O que está pegando?</h3>
          <div className="pn-l fc-op" role="group" aria-label="Objeções do cliente">{OBJECOES.map((x) => { const on = objecoes.includes(x); return <button type="button" key={x} className={on ? "on" : ""} aria-pressed={on} onClick={() => { setIa(null); setObjecoes(on ? objecoes.filter((y) => y !== x) : [...objecoes, x]); }} data-val={x}>{x}</button>; })}</div>
          {objecoes.length > 0 && <button type="button" className="fc-b fc-sugerir" disabled={ia === "lendo"} onClick={async () => { setIa("lendo"); setIa(await sugerir(objecoes).catch(() => ({ ok: false as const, erro: "Sem conexão. Tente de novo." }))); }} data-teste="sugerir">{ia === "lendo" ? "Pensando…" : "Pedir sugestões à IA"}</button>}
          {ia && ia !== "lendo" && (ia.ok ? <div data-teste="sugestoes"><ul>{ia.linhas.map((l) => <li key={l}>{l}</li>)}</ul><p className="pn-sv">São ideias da IA para você conversar. Confira antes de oferecer: nada foi enviado ao cliente.</p></div> : <p className="pn-verm" role="alert">{ia.erro}</p>)}
          <h3>O que ficou combinado?</h3>
          <p className="fc-op"><label>Próximo contato em outro dia <input type="date" value={proximo} min={somarDias(hoje, 1)} max={somarDias(hoje, 180)} onChange={(e) => setProximo(e.target.value)} data-teste="proximo" /></label> <small className="pn-sv">Vazio: vale o dia escrito em cada resposta.</small></p>
        </>
      )}
      <input type="text" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={MAX_OBS} placeholder="Observação, se precisar" aria-label="Observação" data-teste="contato-obs" />
      <div className="pn-ops" role="group" aria-label="Resposta do cliente">
        {OPCOES[fila].filter((k) => (k !== "gestor" || !lista.gestor) && !(soNaCentral && DECISOES.includes(k))).map((k) => (
          <button type="button" key={k} disabled={salvando} className={escolha === k ? "on" : ""} aria-pressed={escolha === k} data-op={k}
            onClick={() => { setErro(""); if (RESPOSTAS[k].pede) setEscolha(k); else { setEscolha(""); void gravar(k); } }}>
            <strong>{RESPOSTAS[k].titulo}</strong><small>{proximo && !RESPOSTAS[k].pede && RESPOSTAS[k].volta !== "nunca" ? `Volta ${diaBr(proximo, hoje)}` : RESPOSTAS[k].explica}</small>
          </button>
        ))}
      </div>
      {pede === "motivo" && (
        <div className="pn-mais2"><strong>Por quê?</strong>
          <div className="pn-l">{MOTIVOS.map((m) => <button type="button" key={m} disabled={salvando} onClick={() => gravar(escolha, null, m)} data-val={m}>{m}</button>)}</div>
        </div>
      )}
      {pede === "dia" && (
        <div className="pn-mais2"><strong>{escolha === "aceitou" ? "Que dia vem buscar? O prazo é de 4 dias úteis." : "Que dia?"}</strong>
          <div className="pn-l">
            {diasSugeridos(escolha, hoje, feriados).map((d) => <button type="button" key={d} disabled={salvando} onClick={() => gravar(escolha, d)} data-val={d}>{d === hoje ? "Hoje" : diaBr(d, hoje)}</button>)}
            <label>Outro dia <input type="date" value={outroDia} min={somarDias(hoje, 1)} max={somarDias(hoje, 180)} onChange={(e) => setOutroDia(e.target.value)} data-teste="outro-dia" /></label>
            <button type="button" disabled={salvando} onClick={() => gravar(escolha, outroDia)} data-teste="usar-dia">Usar</button>
          </div>
        </div>
      )}
      {salvando && <p role="status">Salvando…</p>}
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
      {lista.contatos.length > 0 && <><h3>Contatos desta OS</h3><Linhas {...lista} /></>}
      {soNaCentral && !sugerir && fila === "ap" && <p className="pn-sv">Aprovou ou não aprovou? Registre na <a href={`/fechamento?os=${o.bling_id}`}>Central de Fechamento</a>.</p>}
      <p className="pn-sv">Fica anotado só no sistema: não muda o Bling nem manda mensagem ao cliente.</p>
    </Janela>
  );
}
