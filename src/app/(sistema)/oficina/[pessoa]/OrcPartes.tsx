"use client";

import { useEffect, useRef, useState } from "react";
import { ddmm, diaDe, hora, minutoManaus } from "@/lib/oficina";
import type { Relogio } from "@/lib/relogio-orcamento";

/** Preferência da tela, guardada neste computador. */
function usePreferencia<T extends string | number | boolean>(chave: string, inicial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { try { const x = JSON.parse(localStorage.getItem(chave) ?? "null"); return typeof x === typeof inicial ? x : inicial; } catch { return inicial; } });
  return [v, (x: T) => { setV(x); try { localStorage.setItem(chave, JSON.stringify(x)); } catch { /* sem espaço: vale só agora */ } }];
}
export { usePreferencia };

const MIN = 25, MAX = 75, PADRAO = 56;
/** O desenho e o orçamento lado a lado, com a divisão no lugar que o técnico quiser. */
export function DuasAreas({ esquerda, direita, parado }: { esquerda: React.ReactNode; direita: React.ReactNode; parado: boolean }) {
  const [pc, setPc] = usePreferencia<number>("orc-divisao", PADRAO), caixa = useRef<HTMLDivElement>(null), [puxando, setPuxando] = useState(false);
  const por = (v: number) => setPc(Math.round(Math.min(MAX, Math.max(MIN, v)) * 10) / 10);
  const mover = (x: number) => { const r = caixa.current!.getBoundingClientRect(); por(((x - r.left) / r.width) * 100); };
  return (
    <div className={`orc-corpo${puxando ? " puxando" : ""}`} inert={parado} ref={caixa} style={{ "--orc-esq": `${pc}fr`, "--orc-dir": `${100 - pc}fr` } as React.CSSProperties}>
      <div className="orc-esq" data-teste="orc-esq">{esquerda}</div>
      <div className="orc-divisa" role="separator" aria-orientation="vertical" aria-label="Largura do desenho e do orçamento" aria-valuenow={Math.round(pc)} aria-valuemin={MIN} aria-valuemax={MAX} tabIndex={0} title="Arraste para mudar a largura. Dois toques voltam ao normal." data-teste="orc-divisa"
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setPuxando(true); }} onPointerMove={(e) => { if (puxando) mover(e.clientX); }} onPointerUp={() => setPuxando(false)} onPointerCancel={() => setPuxando(false)} onDoubleClick={() => por(PADRAO)}
        onKeyDown={(e) => { const d = e.key === "ArrowLeft" ? -3 : e.key === "ArrowRight" ? 3 : 0; if (d) { e.preventDefault(); por(pc + d); } else if (e.key === "Home") por(PADRAO); }} />
      <div className="orc-dir" data-teste="orc-dir">{direita}</div>
    </div>
  );
}

/** Uma parte do orçamento, que abre e fecha. Fechada, o título continua dizendo se falta alguma coisa. */
export function Area({ nome, titulo, falta, resumo, aberta, mudar, children }: { nome: string; titulo: string; falta: boolean; resumo?: string; aberta: boolean; mudar: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <section className="orc-area" id={`orc-area-${nome}`}>
      <button type="button" className="orc-area-topo" aria-expanded={aberta} onClick={() => mudar(!aberta)} data-teste={`orc-area-${nome}`}><span aria-hidden>{aberta ? "▾" : "▸"}</span><b>{titulo}</b>{resumo && <span className="of-s">{resumo}</span>}<span className={`of-tg ${falta ? "a" : "o"}`}>{falta ? "Falta" : "Pronto"}</span></button>
      <div hidden={!aberta}>{children}</div>
    </section>
  );
}

export type Horarios = { planejado: { s: number; e: number } | null; /** Previsão de agora, em minutos de Manaus. */ previsao: number | null };
const quando = (m: number, hoje: number) => `${diaDe(m) === hoje ? "" : `${ddmm(diaDe(m))} `}${hora(m)}`;
/** Planejado, começo de verdade e a previsão de agora. O tempo usado fica no cronômetro. */
export function TemposDaOs({ relogio, horarios }: { relogio: Relogio | null; horarios: Horarios }) {
  const [agora, setAgora] = useState(() => minutoManaus(new Date()));
  useEffect(() => { const t = setInterval(() => setAgora(minutoManaus(new Date())), 30_000); return () => clearInterval(t); }, []);
  const hoje = diaDe(agora), p = relogio?.planejado ?? horarios.planejado, f = horarios.previsao;
  return (
    <>
      <div className="orc-num" data-teste="orc-planejado"><span>Planejado</span><b>{p ? `${quando(p.s, hoje)} às ${hora(p.e)}` : "sem registro"}</b></div>
      {relogio && <div className="orc-num" data-teste="orc-comecou"><span>Começou</span><b>{quando(minutoManaus(relogio.inicio), hoje)}</b></div>}
      {relogio && <div className="orc-num" data-teste="orc-previsao"><span>Deve terminar</span><b>{!relogio.desde ? "ao retomar" : f == null ? "calculando" : f < agora ? `passou das ${hora(f)}` : quando(f, hoje)}</b></div>}
    </>
  );
}

export type NaFila = { k: string; id: number; n: string; maq: string; tipo: string; quando: string; prazo: string; atrasado: boolean; estado: "" | "pausa"; pode: boolean };
/** A programação da pessoa, ao lado do orçamento. Consultar não mexe em nada. */
export function FilaAoLado({ id, fila, ocupado, abrir, fechar }: { id: number; fila: NaFila[]; ocupado: boolean; abrir: (id: number) => void; fechar: () => void }) {
  const [querer, setQuerer] = useState<number | null>(null), outras = fila.filter((f) => f.id !== id);
  return (
    <aside className="orc-fila" aria-label="Sua programação" data-teste="orc-fila">
      <div className="of-entre"><h3>Próximos trabalhos ({outras.length})</h3><button type="button" className="of-b" onClick={fechar} aria-label="Recolher a programação" data-teste="orc-fila-fechar">◂</button></div>
      {!outras.length && <p className="of-s">Nada mais programado para você.</p>}
      {outras.map((f) => (
        <div key={f.k} className="orc-fila-os" data-teste={`orc-fila-${f.n}`}><b>OS {f.n}</b>{f.estado === "pausa" && <span className="of-tg a">em pausa</span>}<br />{f.maq}<br /><span className="of-s">{f.tipo}{f.quando && `, ${f.quando}`}</span>{f.prazo && <><br /><span className={f.atrasado ? "of-r" : "of-s"}>Prazo: {f.prazo}</span></>}
          {f.pode && (querer === f.id
            ? <div className="of-acoes"><button type="button" className="of-b p" disabled={ocupado} onClick={() => abrir(f.id)} data-teste={`orc-fila-trocar-${f.n}`}>Pausar esta e abrir</button><button type="button" className="of-b" onClick={() => setQuerer(null)}>Cancelar</button></div>
            : <div><button type="button" className="of-ln" onClick={() => setQuerer(f.id)} data-teste={`orc-fila-abrir-${f.n}`}>Abrir esta OS</button></div>)}</div>
      ))}
    </aside>
  );
}
