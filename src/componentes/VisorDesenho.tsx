"use client";

// Visor da vista explodida (Bosch GIF e Makita SVG), pedido do gestor em 15/12:
// zoom suave (roda do mouse, Ctrl+roda, + e −, pinça no toque), "mãozinha"
// para arrastar a figura como um mapa, botão Ajustar à tela, e os números
// continuam clicáveis (arraste curto ainda conta como clique).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  centralizarPonto, escalaCaber, fatorRoda, limitar, LIMIAR_ARRASTE, PASSO_BOTAO, percentual, pontoVisivel,
  vistaCaber, zoomEm, type Tamanho, type Vista,
} from "@/lib/visor-zoom";

type Props = {
  desenho: Tamanho;
  /** Tela cheia: a roda sozinha já amplia. Fora dela, só Ctrl+roda (para a página continuar rolando). */
  telaCheia: boolean;
  /** Ponto do desenho (pixels do arquivo) da peça marcada; se estiver fora da vista, o visor leva até ele. */
  foco: { x: number; y: number; chave: string } | null;
  children: ReactNode;
};

export default function VisorDesenho({ desenho: tamanho, telaCheia, foco, children }: Props) {
  // Objeto estável (o pai cria um novo a cada desenho da tela).
  const { largura: L, altura: A } = tamanho;
  const [desenho, setDesenho] = useState<Tamanho>(tamanho);
  if (desenho.largura !== L || desenho.altura !== A) setDesenho({ largura: L, altura: A });
  const caixaRef = useRef<HTMLDivElement>(null);
  const [caixa, setCaixa] = useState<Tamanho>({ largura: 0, altura: 0 });
  const [vista, setVista] = useState<Vista | null>(null);
  const [suave, setSuave] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [dica, setDica] = useState(false);
  // Estado do gesto em andamento (não precisa redesenhar a tela).
  const gesto = useRef({
    ponteiros: new Map<number, { x: number; y: number }>(),
    inicio: { x: 0, y: 0 },
    moveu: false,
    pinca: 0,
    meio: { x: 0, y: 0 },
  });
  const vistaRef = useRef<Vista | null>(null);
  const caixaAtual = useRef(caixa);
  const focoRef = useRef(foco);
  // Cópias para os ouvintes de eventos (atualizadas logo depois de cada desenho da tela).
  useLayoutEffect(() => {
    vistaRef.current = vista;
    caixaAtual.current = caixa;
    focoRef.current = foco;
  });

  // Mede a caixa e acompanha mudanças de tamanho (tela cheia, janela, celular girado).
  useLayoutEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const medir = () => setCaixa({ largura: el.clientWidth, altura: el.clientHeight });
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Desenho novo ou caixa mudou: se estava "cabendo", continua cabendo; senão só segura nos limites.
  const ultimo = useRef<{ desenho: Tamanho; caixa: Tamanho } | null>(null);
  useLayoutEffect(() => {
    if (!caixa.largura || !caixa.altura) return;
    const antes = ultimo.current;
    ultimo.current = { desenho, caixa };
    setVista((v) => {
      const trocouDesenho = !antes || antes.desenho.largura !== desenho.largura || antes.desenho.altura !== desenho.altura;
      if (!v || trocouDesenho || !antes || percentual(v, antes.caixa, desenho) === 100) return vistaCaber(caixa, desenho);
      return limitar(v, caixa, desenho);
    });
  }, [caixa, desenho]);

  // Troca de desenho com o mesmo tamanho (Desenho 1 → 2) ou entrar/sair da tela cheia: volta a caber.
  const ajustar = useCallback(() => {
    if (!caixaAtual.current.largura) return;
    setSuave(true);
    setVista(vistaCaber(caixaAtual.current, desenho));
  }, [desenho]);
  useEffect(() => { ajustar(); }, [telaCheia, ajustar]);

  // Peça marcada fora da área visível: leva até ela sem mudar o zoom.
  const focoChave = foco?.chave ?? null;
  useEffect(() => {
    const v = vistaRef.current;
    const foco = focoRef.current;
    if (!focoChave || !foco || !v || !caixaAtual.current.largura) return;
    if (pontoVisivel(v, foco.x, foco.y, caixaAtual.current)) return;
    setSuave(true);
    setVista(centralizarPonto(v, foco.x, foco.y, caixaAtual.current, desenho));
  }, [focoChave, desenho]);

  useEffect(() => {
    if (!suave) return;
    const t = setTimeout(() => setSuave(false), 220);
    return () => clearTimeout(t);
  }, [suave, vista]);

  // Roda do mouse (precisa de ouvinte "não passivo" para poder segurar a rolagem da página).
  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    let dicaTempo: ReturnType<typeof setTimeout> | undefined;
    const roda = (e: WheelEvent) => {
      // Ctrl+roda (e a pinça do touchpad, que o navegador manda como Ctrl+roda) sempre amplia.
      if (!telaCheia && !e.ctrlKey && !e.metaKey) {
        setDica(true);
        clearTimeout(dicaTempo);
        dicaTempo = setTimeout(() => setDica(false), 1500);
        return;
      }
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      setSuave(false);
      setVista((v) => (v ? zoomEm(v, fatorRoda(delta), e.clientX - r.left, e.clientY - r.top, caixaAtual.current, desenho) : v));
    };
    el.addEventListener("wheel", roda, { passive: false });
    return () => { el.removeEventListener("wheel", roda); clearTimeout(dicaTempo); };
  }, [telaCheia, desenho]);

  const pos = (e: { clientX: number; clientY: number }) => {
    const r = caixaRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const medidasPinca = () => {
    const [a, b] = [...gesto.current.ponteiros.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), meio: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  const aoApertar = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const g = gesto.current;
    const p = pos(e);
    g.ponteiros.set(e.pointerId, p);
    if (g.ponteiros.size === 1) {
      g.inicio = p;
      g.moveu = false;
    } else if (g.ponteiros.size === 2) {
      const m = medidasPinca();
      g.pinca = m.dist;
      g.meio = m.meio;
      g.moveu = true;
    }
  };

  const aoMover = (e: React.PointerEvent) => {
    const g = gesto.current;
    const anterior = g.ponteiros.get(e.pointerId);
    if (!anterior) return;
    const p = pos(e);
    g.ponteiros.set(e.pointerId, p);
    const c = caixaAtual.current;
    if (g.ponteiros.size >= 2) {
      const m = medidasPinca();
      const fator = g.pinca ? m.dist / g.pinca : 1;
      const dx = m.meio.x - g.meio.x;
      const dy = m.meio.y - g.meio.y;
      g.pinca = m.dist;
      g.meio = m.meio;
      setSuave(false);
      setVista((v) => (v ? zoomEm({ ...v, x: v.x + dx, y: v.y + dy }, fator, m.meio.x, m.meio.y, c, desenho) : v));
      return;
    }
    if (!g.moveu) {
      if (Math.hypot(p.x - g.inicio.x, p.y - g.inicio.y) < LIMIAR_ARRASTE) return;
      // Virou arraste: daqui em diante o clique não marca peça.
      g.moveu = true;
      setArrastando(true);
      try { caixaRef.current?.setPointerCapture(e.pointerId); } catch { /* ponteiro já solto */ }
    }
    const dx = p.x - anterior.x;
    const dy = p.y - anterior.y;
    setSuave(false);
    setVista((v) => (v ? limitar({ ...v, x: v.x + dx, y: v.y + dy }, c, desenho) : v));
  };

  const aoSoltar = (e: React.PointerEvent) => {
    const g = gesto.current;
    g.ponteiros.delete(e.pointerId);
    if (g.ponteiros.size === 1) {
      // Saiu um dedo da pinça: o outro continua arrastando dali.
      const [p] = [...g.ponteiros.values()];
      g.inicio = p;
    }
    if (g.ponteiros.size === 0) setArrastando(false);
  };

  // Clique depois de arrastar não marca peça (fase de captura: chega antes do botão do número).
  const aoClicar = (e: React.MouseEvent) => {
    if (gesto.current.moveu) { e.stopPropagation(); e.preventDefault(); }
  };

  const botaoZoom = (fator: number) => {
    const c = caixaAtual.current;
    setSuave(true);
    setVista((v) => (v ? zoomEm(v, fator, c.largura / 2, c.altura / 2, c, desenho) : v));
  };

  const duploClique = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".biblio-ponto")) return;
    const p = pos(e);
    setSuave(true);
    setVista((v) => (v ? zoomEm(v, 2, p.x, p.y, caixaAtual.current, desenho) : v));
  };

  const pct = vista && caixa.largura ? percentual(vista, caixa, desenho) : 100;
  const caber = escalaCaber(caixa, desenho);
  const noMinimo = !vista || vista.escala <= caber * 0.5 + 1e-6;
  const noMaximo = !vista || vista.escala >= caber * 8 - 1e-6;

  return (
    <div className={`visor${telaCheia ? " cheio" : ""}`} style={telaCheia ? undefined : { aspectRatio: `${desenho.largura} / ${desenho.altura}` }}>
      <div
        ref={caixaRef}
        className={`visor-caixa${arrastando ? " arrastando" : ""}`}
        onPointerDown={aoApertar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoSoltar}
        onClickCapture={aoClicar}
        onDoubleClick={duploClique}
        data-teste="visor-desenho"
      >
        <div
          className={`visor-conteudo${suave ? " suave" : ""}`}
          style={{
            width: desenho.largura,
            height: desenho.altura,
            transform: vista ? `translate(${vista.x}px, ${vista.y}px) scale(${vista.escala})` : undefined,
            visibility: vista ? "visible" : "hidden",
          }}
        >
          {children}
        </div>
      </div>
      <div className="visor-controles" role="group" aria-label="Zoom do desenho">
        <button type="button" onClick={() => botaoZoom(1 / PASSO_BOTAO)} disabled={noMinimo} aria-label="Diminuir" title="Diminuir">−</button>
        <span className="visor-pct" data-teste="visor-pct">{pct}%</span>
        <button type="button" onClick={() => botaoZoom(PASSO_BOTAO)} disabled={noMaximo} aria-label="Aumentar" title="Aumentar">+</button>
        <button type="button" onClick={ajustar} disabled={pct === 100} title="Mostrar o desenho inteiro">Ajustar à tela</button>
      </div>
      {dica && <div className="visor-dica">Use Ctrl + roda do mouse para ampliar (ou ⛶ Ampliar)</div>}
    </div>
  );
}
