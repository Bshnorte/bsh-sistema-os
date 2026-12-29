"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { R } from "./acoes";
import type { OsVista } from "@/lib/oficina-visao";

// Peças de tela usadas no PCP e na Oficina (desenho aprovado: protótipo V7).

/** Roda uma ação, mostra a resposta embaixo da tela e trava os botões enquanto salva. */
export function useAcao() {
  const [aviso, setAviso] = useState<{ texto: string; erro: boolean } | null>(null);
  const [ocupado, iniciar] = useTransition();
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), aviso.erro ? 9000 : 6000);
    return () => clearTimeout(t);
  }, [aviso]);
  const rodar = useCallback(<T extends R>(acao: () => Promise<T>, depois?: (r: T) => void) => {
    iniciar(async () => {
      try {
        const r = await acao();
        // Ação sem recado não apaga o recado bom da anterior: ele some sozinho.
        setAviso((x) => (r.erro ? { texto: r.erro, erro: true } : r.ok ? { texto: r.ok, erro: false } : x?.erro ? null : x));
        if (!r.erro) depois?.(r);
      } catch {
        setAviso({ texto: "Sem resposta do sistema. Confira a internet e tente de novo.", erro: true });
      }
    });
  }, []);
  const balao = <div role="status" aria-live="polite">{aviso && <button type="button" className={`of-balao${aviso.erro ? " erro" : ""}`} onClick={() => setAviso(null)} data-teste="of-aviso">{aviso.texto}</button>}</div>;
  return { rodar, ocupado, balao, avisar: (texto: string, erro = false) => setAviso({ texto, erro }) };
}

export function Janela({ titulo, fechar, larga, children }: { titulo: string; fechar: () => void; larga?: boolean; children: React.ReactNode }) {
  const caixa = useRef<HTMLDivElement>(null);
  const sair = useRef(fechar);
  useEffect(() => { sair.current = fechar; });
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    caixa.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") sair.current(); };
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("keydown", tecla); antes?.focus?.(); };
  }, []);
  return (
    <div className="of-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) fechar(); }}>
      <div className={`of-janela${larga ? " larga" : ""}`} role="dialog" aria-modal="true" aria-label={titulo} tabIndex={-1} ref={caixa} data-teste="of-janela">
        <div className="of-janela-topo"><h2>{titulo}</h2><button type="button" className="of-b" onClick={fechar}>Fechar</button></div>
        {children}
      </div>
    </div>
  );
}

/** Atualiza a tela a cada minuto, sem atrapalhar quem está com uma janela aberta ou escrevendo. */
export function Vivo({ aoAtualizar }: { aoAtualizar?: () => Promise<void> }) {
  const router = useRouter();
  const fn = useRef(aoAtualizar);
  useEffect(() => { fn.current = aoAtualizar; });
  useEffect(() => {
    const t = setInterval(() => {
      const a = document.activeElement;
      const escrevendo = (a instanceof HTMLInputElement && a.type !== "checkbox" && a.value !== "") || (a instanceof HTMLTextAreaElement && a.value !== "");
      if (document.visibilityState !== "visible" || document.querySelector(".of-janela, .of-arrastando") || escrevendo) return;
      router.refresh();
      fn.current?.().catch(() => {});
    }, 60_000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}

export function Bolsa({ n, cheia }: { n: number | null; cheia: boolean }) {
  const c = cheia ? "#1b6b3a" : "#0b5cad";
  return (
    <svg viewBox="0 0 44 48" aria-hidden="true">
      <path d="M14 16v-5a8 8 0 0 1 16 0v5" fill="none" stroke={c} strokeWidth="3" /><path d="M5 15h34l3 30H2z" fill={c} />
      <text x="22" y="37" textAnchor="middle" fontSize="17" fontWeight="800" fill="#fff">{n != null ? `S${n}` : "✓"}</text>
    </svg>
  );
}

const COR: Record<string, string> = { bosch: "#0b5cad", makita: "#0b8a8f", dewalt: "#f2b300", skil: "#c4161c" };
/** Desenho do tipo da máquina, na cor da marca. */
export function Maquina({ maq, marca }: { maq: string; marca: string }) {
  const c = COR[marca.toLowerCase()] ?? "#5b6b7f", a = "#46525f", b = "#9aa6b2", m = maq.toLowerCase();
  const brilho = (x: number, y: number, w: number) => <rect x={x} y={y} width={w} height="4" rx="2" fill="#fff8" />;
  return (
    <svg className="of-maq" viewBox="0 0 64 48" aria-hidden="true">
      {/esmeril|lixadeira ang/.test(m) ? <><rect x="3" y="14" width="38" height="14" rx="6" fill={c} />{brilho(9, 17, 13)}<path d="M38 11h14a5 5 0 0 1 5 5v11H38z" fill={a} /><rect x="44" y="27" width="7" height="5" fill={b} /><path d="M32 31h31l-3 6H35z" fill={b} /><rect x="29" y="37" width="34" height="3" rx="1.5" fill={a} /></>
        : /martel|rompedor|demolidor/.test(m) ? <><path d="M4 9h13v24H4z" fill="none" stroke={c} strokeWidth="5" /><rect x="14" y="11" width="28" height="19" rx="4" fill={c} />{brilho(20, 15, 14)}<path d="M42 14h8l5 4v6l-5 3h-8z" fill={a} /><rect x="54" y="19" width="10" height="4" fill={b} /><rect x="38" y="30" width="6" height="14" rx="3" fill={a} /></>
        : /furad|parafus|chave de imp/.test(m) ? <><rect x="8" y="8" width="32" height="15" rx="6" fill={c} />{brilho(14, 12, 13)}<path d="M40 10l9 3v5l-9 3z" fill={a} /><rect x="49" y="14" width="14" height="3" fill={b} /><path d="M12 22h13l-3 16H9z" fill={c} /><rect x="6" y="37" width="20" height="8" rx="2" fill={a} /></>
        : /serra|cortador/.test(m) ? <><circle cx="36" cy="30" r="15" fill={b} /><circle cx="36" cy="30" r="4" fill={a} /><path d="M8 11h30a12 12 0 0 1 12 14H20a12 12 0 0 1-12-9z" fill={c} />{brilho(14, 15, 13)}<rect x="6" y="35" width="52" height="4" rx="2" fill={a} /></>
        : /tupia/.test(m) ? <><rect x="22" y="4" width="20" height="26" rx="5" fill={c} />{brilho(26, 9, 12)}<path d="M12 30h40l5 9H7z" fill={a} /><circle cx="13" cy="25" r="6" fill={b} /><circle cx="51" cy="25" r="6" fill={b} /><rect x="30" y="39" width="4" height="7" fill={b} /></>
        : <><path d="M12 25c0-11 7-17 19-17s21 5 21 17z" fill={c} />{brilho(22, 13, 14)}<rect x="8" y="25" width="48" height="7" rx="2" fill={a} /><rect x="5" y="33" width="54" height="5" rx="2" fill={b} /></>}
    </svg>
  );
}
export const Chave = () => (
  <span className="of-chave"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><circle cx="7.5" cy="12" r="4.5" /><path d="M12 12h10M18 12v4M22 12v3" /></svg></span>
);
export const Papel = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d="M5 3h14v12l-5 6H5z" /><path d="M14 21v-6h5M8.5 8h7M8.5 12h4" /></svg>
);

/** As sugestões em frase, sem botão (telas da oficina). */
export function Sugere({ frases }: { frases: string[] }) {
  if (!frases.length) return null;
  return <section className="of-sug" data-teste="of-sugestao"><Chave /><div><b>A IA sugere agora</b>{frases.map((f) => <p key={f}>{f}</p>)}</div></section>;
}

export function PecasDaOs({ pecas }: { pecas: OsVista["pecas"] }) {
  if (!pecas.length) return <p className="of-s">Esta OS não tem peça lançada no Bling.</p>;
  return (
    <ul className="of-pecas">
      {pecas.map((p) => <li key={p.chave}><b>{p.codigo || "sem código"}</b><span>{p.nome}</span><span>{p.qtd} un.</span><span className={`of-p-${p.tom || "ver"}`}>{p.texto}</span></li>)}
    </ul>
  );
}
