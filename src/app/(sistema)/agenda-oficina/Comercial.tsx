"use client";

import "../oficina/setor.css";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { duracao } from "@/lib/oficina";
import { Janela } from "../pcp/ui";
import { ColocarData } from "./ColocarData";

export type DiaMontagem = { dia: number; iso: string; titulo: string; qtd: number; min: number; cap: number; pct: number; previstas: number; sabado: boolean };
export type Esperando = { id: number; n: string; maq: string; cli: string; texto: string };
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function Comercial({ dias, hoje, esperando, podeMarcar }: { dias: DiaMontagem[]; hoje: number; esperando: Esperando[]; podeMarcar: boolean }) {
  const router = useRouter();
  const [sem, setSem] = useState(0), [busca, setBusca] = useState(""), [todas, setTodas] = useState(false), [aberta, setAberta] = useState<Esperando | null>(null), [aviso, setAviso] = useState("");
  const semana = dias.slice(sem * 6, sem * 6 + 6), b = semAcento(busca.trim()), achadas = b ? esperando.filter((o) => semAcento(`${o.n} ${o.maq} ${o.cli}`).includes(b)) : esperando;
  const mostra = todas || b ? achadas : achadas.slice(0, 10);
  return (
    <div className="of-vs">
      <section className="of-cx" data-teste="montagem-comercial">
        <div className="of-entre"><h2>Ocupação da montagem, {ddmm(semana[0].iso)} a {ddmm(semana.at(-1)!.iso)}</h2>
          <div className="of-acoes"><button type="button" className="of-b" aria-label="Semana anterior" disabled={!sem} onClick={() => setSem(sem - 1)}>‹</button><button type="button" className="of-b" onClick={() => setSem(0)}>Hoje</button><button type="button" className="of-b" aria-label="Próxima semana" disabled={(sem + 1) * 6 >= dias.length} onClick={() => setSem(sem + 1)}>›</button></div></div>
        <div className="of-v-sem">
          {semana.map((d) => (
            <div key={d.dia} className={`of-v-di t-m${d.dia === hoje ? " hj" : d.dia < hoje ? " pa" : ""}`} data-teste={`com-${d.iso}`}>
              <h3 className="tit" style={{ margin: "0 0 4px", color: "var(--az)" }}>{d.titulo}{d.dia === hoje && <small> hoje</small>}</h3>
              <div className={`of-v-od${!d.cap ? " f" : d.pct > 100 ? " x" : ""}`}>
                <div><span className="g">{d.cap ? `${d.pct}%` : "não monta"}</span>{d.cap > 0 && <span>{d.qtd} {d.qtd === 1 ? "máquina" : "máquinas"}</span>}</div>
                <div className="br"><i style={{ width: `${Math.min(100, d.pct)}%` }} /></div>
                <small>{!d.cap ? "\u00a0" : d.min > d.cap ? `passa ${duracao(d.min - d.cap)}` : d.min === d.cap ? "cheio" : `livre ${duracao(d.cap - d.min)} de ${duracao(d.cap)}`}</small>
                {d.previstas > 0 && <small>{d.previstas} ainda {d.previstas > 1 ? "esperam" : "espera"} peça ou lavagem</small>}
                {new Date(d.dia * 86400000).getUTCDay() === 6 && d.cap > 0 && <small>{d.sabado ? "exceção: não coube até sexta" : "sábado é só exceção"}</small>}
              </div>
            </div>
          ))}
        </div>
        <p className="of-s">A máquina precisa ficar pronta até 17h do dia de trabalho antes da retirada. Para sair no sábado ou na segunda, conta a sexta.</p>
      </section>
      <section className="of-cx" data-teste="esperando-cliente">
        <div className="of-entre"><h2>Remontagem: esperando o cliente ({esperando.length})</h2><input type="search" aria-label="Procurar OS, máquina ou cliente" placeholder="Procurar OS, máquina ou cliente" value={busca} onChange={(e) => setBusca(e.target.value)} data-teste="busca-remontar" /></div>
        <p className="of-s">O cliente confirma e paga a taxa. Só então a data é colocada e a máquina entra na agenda.</p>
        {mostra.map((o) => (
          <div key={o.id} className="of-v-ln dois atencao" data-teste={`espera-${o.n}`}><div><b>OS {o.n}</b> {o.maq}<br /><small>{o.cli}</small></div><div className="m">{o.texto}</div>{podeMarcar ? <button type="button" className="of-b" onClick={() => { setAviso(""); setAberta(o); }}>Colocar data</button> : <span />}</div>
        ))}
        {!achadas.length && <p>{b ? "Nenhuma com essa busca." : "Nenhuma máquina esperando."}</p>}
        {!b && achadas.length > 10 && <button type="button" className="of-b" onClick={() => setTodas(!todas)}>{todas ? "Mostrar só 10" : `Ver todas (${achadas.length})`}</button>}
      </section>
      {aberta && <Janela titulo={`OS ${aberta.n}, ${aberta.maq}`} fechar={() => { setAberta(null); router.refresh(); }}><p>{aberta.cli}. <b>{aberta.texto}</b></p><ColocarData id={aberta.id} pronto={(t) => { setAberta(null); setAviso(t); router.refresh(); }} /></Janela>}
      <div role="status" aria-live="polite">{aviso && <button type="button" className="of-balao" onClick={() => setAviso("")} data-teste="of-aviso">{aviso}</button>}</div>
    </div>
  );
}
