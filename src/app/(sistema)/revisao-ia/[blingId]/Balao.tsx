"use client";

import { useEffect, useRef, useState } from "react";

// Balão de correção no Bling (desenho aprovado por Marcus em 17/12/2026).
// Abre por cima de tudo (Document Picture-in-Picture do Chrome); se o navegador não deixar,
// abre uma janela pequena; se nem isso, fica fixo no canto desta página.
// Só ajuda a corrigir à mão no Bling: não grava nada. As marcações ficam guardadas neste navegador.

type Janela = Window & { close(): void };
// Página de edição da OS no Bling web (conferida em 18/12/2026): ordem.servicos.php#edit/<id do Bling>.
const linkBling = (blingId: number) => `https://www.bling.com.br/ordem.servicos.php#edit/${blingId}`;

const ESTILO = `
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#fff;color:#111827}
.balao{font-size:14px;display:flex;flex-direction:column;gap:10px;padding:14px;background:#fff;min-height:100%}
.balao .top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.balao .tit{font-weight:700;font-size:15px}
.balao .sel{color:#fff;font-weight:700;font-size:12px;padding:3px 8px;border-radius:6px}
.balao .sel-vermelho{background:#B91C1C}.balao .sel-amarelo{background:#B45309}.balao .sel-verde{background:#15803D}
.balao .pq{font-size:12px;color:#6B7280}
.balao .barra{height:8px;background:#E5E7EB;border-radius:4px;overflow:hidden}
.balao .barra i{display:block;height:100%;background:#15803D;width:0}
.balao ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.balao li{border:1px solid #E5E7EB;border-radius:8px;padding:8px 10px;display:flex;gap:10px;align-items:flex-start}
.balao li.grave{border-left:4px solid #B91C1C}
.balao li.feito{background:#F0FDF4;border-color:#86EFAC}
.balao li.feito .txt{color:#6B7280;text-decoration:line-through}
.balao input[type=checkbox]{width:22px;height:22px;margin-top:2px;flex:none}
.balao .txt{flex:1}
.balao .cp{min-height:32px;padding:0 10px;border:1px solid #D1D5DB;border-radius:6px;background:#fff;font:600 12px system-ui,sans-serif;cursor:pointer;flex:none}
.balao .btn{min-height:40px;padding:0 14px;border:0;border-radius:8px;font:600 14px system-ui,sans-serif;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}
.balao .azul{background:#1D4ED8;color:#fff}.balao .preto{background:#111827;color:#fff}
.balao .fim{display:flex;flex-direction:column;gap:6px;border-top:1px solid #E5E7EB;padding-top:10px}
`;

/** Pedaço do texto que vale copiar (código de peça: letras e números, com pelo menos um dígito). */
export function codigoParaCopiar(texto: string): string | null {
  const achados = texto.match(/\b[A-Z0-9][A-Z0-9.\-/]{4,}[A-Z0-9]\b/g)?.filter((x) => /\d/.test(x) && /^[A-Z0-9.\-/]+$/.test(x)) ?? [];
  // Em "Trocar X pelo código atual Y", o certo é o último.
  return achados.length ? achados[achados.length - 1] : null;
}

export function BalaoCorrecao({ blingId, numero, cor, itens, graves }: { blingId: number; numero: string; cor: "verde" | "amarelo" | "vermelho" | null; itens: string[]; graves: boolean }) {
  const [modo, setModo] = useState<string | null>(null);
  const janela = useRef<Janela | null>(null);
  const caixa = useRef<HTMLDivElement | null>(null);
  const chave = `balao-os-${blingId}`;

  useEffect(() => () => { if (janela.current && !janela.current.closed) janela.current.close(); }, []);
  if (!itens.length) return null;

  function lerFeitos(): number[] {
    try { const v = JSON.parse(localStorage.getItem(chave) ?? "[]"); return Array.isArray(v) ? v.filter((x) => Number.isInteger(x)) : []; } catch { return []; }
  }
  function salvarFeitos(f: number[]) { try { localStorage.setItem(chave, JSON.stringify(f)); } catch { /* sem espaço: só não guarda */ } }

  function montar(d: Document): HTMLElement {
    const raiz = d.createElement("div");
    raiz.className = "balao";
    const desenhar = () => {
      const feitos = lerFeitos();
      raiz.textContent = "";
      const top = d.createElement("div"); top.className = "top";
      const tit = d.createElement("span"); tit.className = "tit"; tit.textContent = `OS ${numero} · correções no Bling`;
      const fechar = d.createElement("button"); fechar.type = "button"; fechar.className = "cp"; fechar.textContent = "Fechar ✕"; fechar.onclick = fecharBalao;
      top.append(tit);
      if (cor) { const s = d.createElement("span"); s.className = `sel sel-${cor}`; s.textContent = cor === "vermelho" ? "REPROVADO" : cor === "amarelo" ? "ATENÇÃO" : "APROVADO"; top.append(s); }
      top.append(fechar);
      const n = itens.filter((_, k) => feitos.includes(k)).length;
      const cont = d.createElement("div"); cont.className = "pq"; cont.textContent = `${n} de ${itens.length} feitos`;
      const barra = d.createElement("div"); barra.className = "barra"; const i = d.createElement("i"); i.style.width = `${(100 * n) / itens.length}%`; barra.append(i);
      const abrirBling = d.createElement("a"); abrirBling.className = "btn azul"; abrirBling.href = linkBling(blingId); abrirBling.target = "_blank"; abrirBling.rel = "noopener"; abrirBling.textContent = `Abrir o Bling (OS ${numero})`;
      const ul = d.createElement("ul");
      itens.forEach((t, k) => {
        const li = d.createElement("li");
        if (feitos.includes(k)) li.classList.add("feito");
        if (graves) li.classList.add("grave");
        const cb = d.createElement("input"); cb.type = "checkbox"; cb.checked = feitos.includes(k); cb.setAttribute("aria-label", `Feito: ${t}`);
        cb.onchange = () => { const f = lerFeitos(); salvarFeitos(cb.checked ? [...new Set([...f, k])] : f.filter((x) => x !== k)); desenhar(); };
        const txt = d.createElement("div"); txt.className = "txt"; txt.textContent = `${k + 1}. ${t}`;
        li.append(cb, txt);
        const cod = codigoParaCopiar(t);
        if (cod) {
          const cp = d.createElement("button"); cp.type = "button"; cp.className = "cp"; cp.textContent = `Copiar ${cod}`;
          cp.onclick = async () => {
            try { await (d.defaultView ?? window).navigator.clipboard.writeText(cod); } catch {
              const x = d.createElement("textarea"); x.value = cod; d.body.append(x); x.select(); d.execCommand("copy"); x.remove();
            }
            cp.textContent = "Copiado"; setTimeout(() => { cp.textContent = `Copiar ${cod}`; }, 1500);
          };
          li.append(cp);
        }
        ul.append(li);
      });
      const fim = d.createElement("div"); fim.className = "fim";
      const dica = d.createElement("div"); dica.className = "pq";
      dica.textContent = n === itens.length ? "Tudo feito. Volte ao relatório e aperte \"Revisar de novo\"." : "Corrija no Bling e marque cada item. Ao terminar, volte ao relatório e aperte \"Revisar de novo\".";
      const voltar = d.createElement("button"); voltar.type = "button"; voltar.className = "btn preto"; voltar.textContent = "Voltar ao relatório";
      voltar.onclick = () => { fecharBalao(); try { window.focus(); } catch { /* nada */ } };
      fim.append(dica, voltar);
      raiz.append(top, cont, barra, abrirBling, ul, fim);
    };
    desenhar();
    return raiz;
  }

  function preparar(d: Document, titulo: string) {
    d.title = titulo;
    const s = d.createElement("style"); s.textContent = ESTILO; d.head.append(s);
  }

  function fecharBalao() {
    if (janela.current && !janela.current.closed) janela.current.close();
    janela.current = null;
    if (caixa.current) caixa.current.textContent = "";
    setModo(null);
  }

  async function abrir() {
    if (janela.current && !janela.current.closed) { janela.current.focus(); return; }
    const titulo = `OS ${numero} · correções`;
    // 1) janela flutuante sempre por cima (Chrome 116+, fora de moldura)
    const dpip = (window as unknown as { documentPictureInPicture?: { requestWindow(o: { width: number; height: number }): Promise<Janela> } }).documentPictureInPicture;
    if (dpip && window.top === window) {
      try {
        const w = await dpip.requestWindow({ width: 400, height: 640 });
        preparar(w.document, titulo);
        w.document.body.append(montar(w.document));
        w.addEventListener("pagehide", () => { janela.current = null; setModo(null); });
        janela.current = w; setModo("janela flutuante, sempre por cima"); return;
      } catch { /* segue para o plano B */ }
    }
    // 2) janela pequena separada
    try {
      const w = window.open("", `balao${blingId}`, "width=420,height=680") as Janela | null;
      if (w && w.document) {
        w.document.body.textContent = "";
        preparar(w.document, titulo);
        w.document.body.append(montar(w.document));
        w.addEventListener("pagehide", () => { janela.current = null; setModo(null); });
        janela.current = w; setModo("janela pequena separada"); return;
      }
    } catch { /* segue para o plano C */ }
    // 3) fixo no canto desta página
    if (caixa.current) {
      caixa.current.textContent = "";
      const s = document.createElement("style"); s.textContent = ESTILO; caixa.current.append(s, montar(document));
      setModo("fixo no canto desta página");
    }
  }

  return (
    <>
      <button type="button" className="secundario" onClick={abrir} data-teste="abrir-balao" title="Abre uma lista por cima do Bling para corrigir e marcar cada item">
        🎈 Corrigir no Bling
      </button>
      {modo && <span className="suave pequeno" data-teste="modo-balao"> Balão aberto ({modo}).</span>}
      <div ref={caixa} className={modo === "fixo no canto desta página" ? "balao-canto" : undefined} />
    </>
  );
}
