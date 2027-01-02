"use client";

import { useEffect, useRef, useState } from "react";
import type { ItemDaVista } from "@/lib/orcamento-tecnico";
import type { NaBosch, SituacaoVista, VistaDaOs } from "@/lib/vistas-servidor";
import { buscarNaBosch, buscarVista, marcarVista, type Vistas } from "../orcamento-acoes";
import { Desenho } from "./EscolherNoDesenho";

/** Recado entre a tela do orçamento e a vista aberta em outra janela ou no segundo monitor. */
export type Recado = { tipo: "oi" } | { tipo: "estado"; versao: string; marcadas: string[] } | { tipo: "peca"; peca: ItemDaVista };
export const canalDaVista = (id: number) => `orc-vista-${id}`;

/** Vista explodida com a lista técnica, a conferência do técnico e a busca da vista certa. */
export function VistaTecnica({ id, n, pessoa, codigo, vistas, mudouVistas, marcadas, escolher, aoAbrir }: { id: number; n: string; pessoa: string; codigo: string; vistas: Vistas; mudouVistas: (v: Vistas) => void; marcadas: string[]; escolher: (p: ItemDaVista) => Promise<void>; aoAbrir: (l: ItemDaVista[]) => void }) {
  const [versao, setVersao] = useState(vistas.vistas[0]?.id ?? ""), [extra, setExtra] = useState<VistaDaOs | null>(null), [procurando, setProcurando] = useState(!vistas.vistas.length && !vistas.indisponivel), [aviso, setAviso] = useState<{ texto: string; erro?: boolean } | null>(null), [ocupado, setOcupado] = useState(false);
  const todas = extra && !vistas.vistas.some((v) => v.id === extra.id) ? [extra, ...vistas.vistas] : vistas.vistas, atual = todas.find((v) => v.id === versao) ?? todas[0] ?? null;
  const canal = useRef<BroadcastChannel | null>(null), agora = useRef({ versao: atual?.id ?? "", marcadas, escolher });
  useEffect(() => { agora.current = { versao: atual?.id ?? "", marcadas, escolher }; canal.current?.postMessage({ tipo: "estado", versao: atual?.id ?? "", marcadas } satisfies Recado); }, [atual?.id, marcadas, escolher]);
  useEffect(() => {
    const c = new BroadcastChannel(canalDaVista(id)); canal.current = c;
    const contar = () => c.postMessage({ tipo: "estado", versao: agora.current.versao, marcadas: agora.current.marcadas } satisfies Recado);
    c.onmessage = (e: MessageEvent<Recado>) => { if (e.data.tipo === "oi") contar(); else if (e.data.tipo === "peca") void agora.current.escolher(e.data.peca); };
    return () => { c.close(); canal.current = null; };
  }, [id]);
  const semVista = () => { setExtra(null); aoAbrir([]); };
  const marcar = async (situacao: SituacaoVista) => {
    setOcupado(true); setAviso(null);
    const anterior = vistas.vistas[0]?.id ?? null, r = await marcarVista(id, situacao === "indisponivel" ? null : atual?.id ?? null, situacao, anterior, pessoa).catch(() => ({ erro: "Sem resposta do sistema. Tente de novo." }));
    setOcupado(false);
    if ("erro" in r) return setAviso({ texto: r.erro, erro: true });
    setAviso({ texto: r.ok }); mudouVistas(r.vistas);
    if (situacao === "correta") setProcurando(false);
    else { semVista(); setVersao(r.vistas.vistas[0]?.id ?? ""); setProcurando(situacao === "incompativel"); }
  };
  const abrir = (v: VistaDaOs) => { setExtra(v); setVersao(v.id); setProcurando(false); setAviso({ texto: "Confira se é desta máquina e toque em “É a vista certa”." }); };
  return (
    <section data-teste="orc-vista-tecnica">
      <div className="orc-vista-topo"><h3>Vista explodida{atual && <>: {atual.nome} <small>{atual.codigo}</small></>}</h3>
        {atual && <button type="button" className="of-b" onClick={() => window.open(`/oficina/vista/${id}?v=${atual.id}&n=${n}`, `vista-${id}`, "popup,width=1200,height=900")} data-teste="orc-janela">Abrir em outra janela</button>}
        <button type="button" className="of-b" onClick={() => setProcurando(!procurando)} data-teste="orc-vista-procurar">{procurando ? "Fechar a busca" : "Procurar outra vista"}</button></div>
      {todas.length > 1 && <div className="of-acoes">{todas.map((v) => <button key={v.id} type="button" className={`of-b${v.id === atual?.id ? " p" : ""}`} onClick={() => setVersao(v.id)}>{v.nome}{v.etiqueta === "mais_recente" ? " (mais recente)" : v.etiqueta === "mais_antiga" ? " (mais antiga)" : v.codigo ? ` ${v.codigo}` : ""}</button>)}</div>}
      {atual && <div className="orc-conf" data-teste="orc-vista-conf">{atual.conferida?.situacao === "correta" ? <span className="of-tg o">Conferida por {atual.conferida.por}</span> : <span className={vistas.certeza && atual.id !== extra?.id ? "of-s" : "of-am"}>{vistas.certeza && atual.id !== extra?.id ? "Esta vista é desta máquina?" : "Modelo parecido. Confira se é desta máquina."}</span>}
        {atual.conferida?.situacao !== "correta" && <button type="button" className="of-b ok" disabled={ocupado} onClick={() => void marcar("correta")} data-teste="orc-vista-certa">É a vista certa</button>}
        <button type="button" className="of-b v" disabled={ocupado} onClick={() => void marcar("incompativel")} data-teste="orc-vista-errada">Não é desta máquina</button></div>}
      {aviso && <p className={aviso.erro ? "of-r" : "of-s"} role="status" data-teste="orc-vista-aviso">{aviso.texto}</p>}
      {procurando && <ProcurarVista codigo={codigo} abrir={abrir} semVista={!vistas.indisponivel ? () => void marcar("indisponivel") : null} ocupado={ocupado} />}
      {atual ? <Desenho key={atual.id} versao={atual.id} marcadas={marcadas} escolher={escolher} aoAbrir={aoAbrir} />
        : <p className="of-am" data-teste="orc-sem-vista">{vistas.indisponivel ? "Vista indisponível para esta máquina." : "Ainda não temos a vista desta máquina."} Você pode lançar as peças pelo código ou pelo nome e concluir normalmente.</p>}
    </section>
  );
}

function ProcurarVista({ codigo, abrir, semVista, ocupado }: { codigo: string; abrir: (v: VistaDaOs) => void; semVista: (() => void) | null; ocupado: boolean }) {
  const [q, setQ] = useState(codigo), [r, setR] = useState<{ nossas: VistaDaOs[]; bosch: NaBosch[]; semBosch: boolean } | null>(null), [erro, setErro] = useState(""), [lendo, setLendo] = useState("");
  const buscar = async () => { setLendo("busca"); setErro(""); const x = await buscarVista(q).catch(() => ({ erro: "Sem resposta do sistema. Tente de novo." })); setLendo(""); if ("erro" in x) { setErro(x.erro); setR(null); } else setR(x); };
  const trazer = async (b: NaBosch) => { setLendo(b.origemId); setErro(""); const x = await buscarNaBosch(b.origemId).catch(() => ({ erro: "Sem resposta do sistema. Tente de novo." })); setLendo(""); if ("erro" in x) setErro(x.erro); else abrir({ ...x.vista, codigo: b.codigo }); };
  return (
    <div className="of-comb" data-teste="orc-procurar-vista">
      <form onSubmit={(e) => { e.preventDefault(); void buscar(); }}><label htmlFor="orc-vista-q">Número técnico completo da plaqueta, ou o modelo</label>
        <div className="of-form"><input id="orc-vista-q" autoComplete="off" placeholder="Ex.: 3 611 BA0 2D0" value={q} onChange={(e) => setQ(e.target.value)} data-teste="orc-vista-q" /><button className="of-b p" disabled={Boolean(lendo) || q.trim().length < 3} data-teste="orc-vista-buscar">{lendo === "busca" ? "Procurando…" : "Procurar"}</button></div></form>
      {erro && <p className="of-r" role="alert">{erro}</p>}
      {r && <>
        {r.nossas.map((v) => <button key={v.id} type="button" className="of-b orc-achada" onClick={() => abrir(v)} data-teste="orc-vista-nossa"><span><b>{v.nome}</b><br /><span className="of-s">{v.codigo}, na nossa biblioteca</span></span><span>Abrir</span></button>)}
        {r.bosch.map((b) => <button key={b.origemId} type="button" className="of-b orc-achada" disabled={Boolean(lendo)} onClick={() => void trazer(b)} data-teste="orc-vista-bosch"><span><b>{b.nome} {b.tensao}</b><br /><span className="of-s">{b.codigo}{b.pais && `, ${b.pais}`}, no site oficial da Bosch</span></span><span>{lendo === b.origemId ? "Trazendo…" : "Trazer"}</span></button>)}
        {r.semBosch && <p className="of-am">O site da Bosch não respondeu agora. Mostrei só a nossa biblioteca.</p>}
        {!r.nossas.length && !r.bosch.length && <p>Não achei com esse número. Confira a plaqueta ou tente o modelo.</p>}
      </>}
      {semVista && <button type="button" className="of-ln" disabled={ocupado} onClick={semVista} data-teste="orc-vista-indisponivel">Não existe vista para esta máquina</button>}
    </div>
  );
}
