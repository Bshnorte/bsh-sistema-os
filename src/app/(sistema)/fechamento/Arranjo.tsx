"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useSyncExternalStore } from "react";
import { arrastar, colunas, filaFechada, lerArranjo, PADRAO, type Arranjo, type Lado, type Modo } from "@/lib/arranjo-tela";

// Sem espaço no navegador (aba anônima), vale só enquanto a tela está aberta.
const memoria = new Map<string, string>(), avisar = new Set<() => void>();
const ouvir = (f: () => void) => { avisar.add(f); window.addEventListener("storage", f); return () => { avisar.delete(f); window.removeEventListener("storage", f); }; };
const ler = (k: string) => { const m = memoria.get(k); if (m) return m; try { return localStorage.getItem(k) ?? ""; } catch { return ""; } };
const guardar = (k: string, a: Arranjo) => { const t = JSON.stringify(a); try { localStorage.setItem(k, t); memoria.delete(k); } catch { memoria.set(k, t); } avisar.forEach((f) => f()); };

type Contexto = { a: Arranjo; mudar: (p: Partial<Arranjo>) => void };
const Ctx = createContext<Contexto>({ a: PADRAO, mudar: () => {} });
export function ComArranjo({ eu, children }: { eu: string; children: React.ReactNode }) {
  const chave = `bsh-fechamento-tela:${eu}`, texto = useSyncExternalStore(ouvir, () => ler(chave), () => "");
  const mudar = useCallback((p: Partial<Arranjo>) => guardar(chave, { ...lerArranjo(ler(chave)), ...p }), [chave]);
  const valor = useMemo(() => ({ a: lerArranjo(texto), mudar }), [texto, mudar]);
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

/** As três colunas, com as divisórias de arrastar. Com o teclado, as setas. */
export function Mesa({ children }: { children: React.ReactNode }) {
  const { a, mudar } = useContext(Ctx), mesa = useRef<HTMLDivElement>(null);
  const divisoria = (lado: Lado, rotulo: string) => {
    const sinal = lado === "fila" ? 1 : -1, coluna = () => mesa.current!.querySelector<HTMLElement>(lado === "fila" ? ".fc-fila" : ".fc-lado")?.offsetWidth ?? a[lado];
    const para = (v: number) => arrastar(a, lado, v, mesa.current!.clientWidth);
    return (
      <button type="button" className={`fc-div ${lado}`} aria-label={`${rotulo}. Arraste ou use as setas`} title="Arraste para mudar a largura" data-teste={`divisoria-${lado}`}
        onKeyDown={(e) => { const s = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (s) { e.preventDefault(); mudar(para(coluna() + s * sinal * 20)); } }}
        onPointerDown={(e) => {
          if (e.button) return;
          const b = e.currentTarget, x = e.clientX, inicio = coluna();
          let novo: Arranjo | null = null;
          b.setPointerCapture(e.pointerId);
          b.onpointermove = (m) => { if (!novo && Math.abs(m.clientX - x) < 4) return; novo = para(inicio + sinal * (m.clientX - x)); mesa.current!.style.gridTemplateColumns = colunas(novo); };
          b.onlostpointercapture = () => { b.onpointermove = b.onlostpointercapture = null; if (novo) mudar(novo); };
        }} />
    );
  };
  return <div ref={mesa} className={`fc-mesa${filaFechada(a) ? " sem-fila" : ""}`} data-modo={a.modo} style={{ gridTemplateColumns: colunas(a) }}>{children}{divisoria("fila", "Largura da fila")}{divisoria("conversa", "Largura da conversa")}</div>;
}

const MODOS: [Modo, string][] = [["igual", "Equilibrada"], ["negociacao", "Negociação"], ["conversa", "Conversa"]];
export function Modos() {
  const { a, mudar } = useContext(Ctx);
  return <div className="pn-seg fc-modos" role="group" aria-label="Parte maior da tela">{MODOS.map(([m, t]) => <button type="button" key={m} className={a.modo === m ? "on" : ""} aria-pressed={a.modo === m} title={m === "igual" ? "Colunas como você deixou" : `${t} grande`} onClick={() => mudar({ modo: m })} data-modo={m}>{t}</button>)}</div>;
}
export function RecolherFila() {
  const { mudar } = useContext(Ctx);
  return <button type="button" className="fc-b fc-recolher" onClick={() => mudar({ fechada: true })} data-teste="recolher-fila">Recolher</button>;
}
export function MostrarFila() {
  const { mudar, a } = useContext(Ctx);
  return <button type="button" className="fc-b fc-mostrar" onClick={() => mudar({ fechada: false, modo: a.modo === "conversa" ? "igual" : a.modo })} data-teste="mostrar-fila">Mostrar a fila</button>;
}
export function AumentarConversa() {
  const { a, mudar } = useContext(Ctx), grande = a.modo === "conversa";
  return <button type="button" className="fc-b fc-aumentar" onClick={() => mudar({ modo: grande ? "igual" : "conversa" })} data-teste="aumentar">{grande ? "Voltar ao normal" : "Aumentar"}</button>;
}
