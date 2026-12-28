"use client";

import { useState } from "react";
import { Janela } from "../painel/Contatos";
import type { DesenhoAberto } from "../revisao-ia/[blingId]/VistaColorida";
import { Mandar } from "./Conversa";
import { copiarImagem, imagemParaMandar } from "./imagem";

type Ponto = { x: number; y: number };
/** Vista explodida para o cliente: o vendedor arrasta em volta da parte que quer explicar e manda, ou copia a imagem (gestor, 27/12). */
export function MostrarDesenho({ d, onFechar }: { d: DesenhoAberto; onFechar: () => void }) {
  const [area, setArea] = useState<[Ponto, Ponto] | null>(null), [texto, setTexto] = useState(""), [estado, setEstado] = useState("");
  const traco = Math.max(d.largura, d.altura) / 220; // aparece igual em desenho grande e pequeno
  const ponto = (e: React.PointerEvent<SVGSVGElement>): Ponto => {
    const r = e.currentTarget.getBoundingClientRect(), entre = (v: number, max: number) => Math.min(max, Math.max(0, v));
    return { x: entre(((e.clientX - r.left) / r.width) * d.largura, d.largura), y: entre(((e.clientY - r.top) / r.height) * d.altura, d.altura) };
  };
  const oval = area && { cx: (area[0].x + area[1].x) / 2, cy: (area[0].y + area[1].y) / 2, rx: Math.abs(area[0].x - area[1].x) / 2, ry: Math.abs(area[0].y - area[1].y) / 2 };
  const marcou = oval && oval.rx > traco && oval.ry > traco ? oval : null; // toque sem arrastar não marca
  const desenho = { largura: d.largura, altura: d.altura, porCima: (c: CanvasRenderingContext2D) => {
      c.strokeStyle = "#c62828"; c.lineWidth = traco / 2;
      for (const [x1, y1, x2, y2] of d.caixas) c.strokeRect(x1, y1, x2 - x1, y2 - y1);
      if (marcou) { c.lineWidth = traco; c.beginPath(); c.ellipse(marcou.cx, marcou.cy, marcou.rx, marcou.ry, 0, 0, Math.PI * 2); c.stroke(); }
    } };
  const copiar = () => { setEstado("Copiando…"); copiarImagem(d.url, desenho).then(() => setEstado("Imagem copiada. Cole na conversa."), () => setEstado("Não consegui copiar. Tente de novo.")); };
  return (
    <Janela titulo="Mostrar ao cliente" sobre={d.nome} onFechar={onFechar}>
      <p className="pn-sv">{d.caixas.length ? "As peças da OS já saem marcadas. " : ""}Arraste em volta da parte que você quer explicar.</p>
      <div className="fc-desenho" style={{ aspectRatio: `${d.largura} / ${d.altura}`, maxWidth: `calc(52vh * ${d.largura / d.altura})` }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado */}
        <img src={d.url} alt={`Vista explodida ${d.nome}`} draggable={false} />
        <svg viewBox={`0 0 ${d.largura} ${d.altura}`} fill="none" stroke="#c62828" strokeWidth={traco} data-teste="marcar"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const p = ponto(e); setArea([p, p]); setEstado(""); }}
          onPointerMove={(e) => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; const p = ponto(e); setArea((a) => a && [a[0], p]); }}>
          {d.caixas.map(([x1, y1, x2, y2], n) => <rect key={n} x={x1} y={y1} width={x2 - x1} height={y2 - y1} strokeWidth={traco / 2} />)}
          {marcou && <ellipse {...marcou} data-teste="area" />}
        </svg>
      </div>
      <textarea className="fc-campo" rows={2} value={texto} maxLength={500} onChange={(e) => setTexto(e.target.value)} placeholder="Explicação para mandar junto (opcional)" aria-label="Explicação" data-teste="explicacao-desenho" />
      <div className="fc-pe">
        <small role="status">{estado}</small>
        {marcou && <button type="button" className="fc-b" onClick={() => setArea(null)}>Limpar marca</button>}
        {texto.trim() && <button type="button" className="fc-b" onClick={() => navigator.clipboard.writeText(texto.trim()).then(() => setEstado("Texto copiado."), () => setEstado("Não consegui copiar o texto."))} data-teste="copiar-explicacao">Copiar texto</button>}
        <button type="button" className="fc-b" onClick={copiar} data-teste="copiar-desenho">Copiar imagem</button>
        <Mandar preparar={async () => ({ texto: texto.trim(), anexo: { foto: await imagemParaMandar(d.url, desenho), oque: `Desenho: ${d.nome}` } })} />
      </div>
    </Janela>
  );
}
