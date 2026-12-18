"use client";

import { useEffect, useRef, useState } from "react";
import { codigosParaCopiar, linkBling } from "@/lib/revisao-ia";

// Balão de correção no Bling (desenho aprovado por Marcus em 17/12/2026).
// Abre por cima de tudo (Document Picture-in-Picture do Chrome); se o navegador não deixar,
// abre uma janela pequena; se nem isso, fica fixo no canto desta página.
// Só ajuda a corrigir à mão no Bling: não grava nada. As marcações ficam guardadas neste navegador.

type Janela = Window & { close(): void };

const ESTILO = `
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#fff;color:#111827}
.balao{font-size:12px;display:flex;flex-direction:column;gap:6px;padding:8px;background:#fff;min-height:100%}
.balao .top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.balao .tit{font-weight:700;font-size:12px}
.balao .sel{color:#fff;font-weight:700;font-size:10px;padding:2px 6px;border-radius:5px}
.balao .sel-vermelho{background:#B91C1C}.balao .sel-amarelo{background:#B45309}.balao .sel-verde{background:#15803D}
.balao .pq{font-size:11px;color:#6B7280}
.balao .barra{height:5px;background:#E5E7EB;border-radius:4px;overflow:hidden}
.balao .barra i{display:block;height:100%;background:#15803D;width:0}
.balao ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.balao li{border:1px solid #E5E7EB;border-radius:6px;padding:5px 6px;display:flex;gap:6px;align-items:flex-start}
.balao li.grave{border-left:4px solid #B91C1C}
.balao li.feito{background:#F0FDF4;border-color:#86EFAC}
.balao li.feito .txt{color:#6B7280;text-decoration:line-through}
.balao input[type=checkbox]{width:16px;height:16px;margin-top:1px;flex:none}
.balao .txt{flex:1}
.balao .cp{min-height:24px;padding:0 6px;border:1px solid #D1D5DB;border-radius:5px;background:#fff;font:600 11px system-ui,sans-serif;cursor:pointer;flex:none}
.balao .btn{min-height:30px;padding:0 10px;border:0;border-radius:6px;font:600 12px system-ui,sans-serif;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}
.balao .azul{background:#1D4ED8;color:#fff}.balao .preto{background:#111827;color:#fff}
.balao .pulsar{outline:3px solid #F59E0B;animation:p 1s ease-in-out infinite alternate}@keyframes p{from{outline-color:#F59E0B}to{outline-color:transparent}}
.balao .fim{display:flex;flex-direction:column;gap:4px;border-top:1px solid #E5E7EB;padding-top:6px}
`;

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
      const abrirBling = d.createElement("a"); abrirBling.className = "btn azul"; abrirBling.href = linkBling(blingId); abrirBling.target = "bling-os"; abrirBling.textContent = `Abrir o Bling (OS ${numero})`;
      // Link clicado dentro da janela flutuante (Picture-in-Picture) não abre aba no Chrome:
      // quem abre é a janela do relatório (a mesma aba "bling-os" é reaproveitada a cada clique).
      abrirBling.onclick = (e) => {
        e.preventDefault();
        if (abrirOsNoBling()) { abrirBling.textContent = `Abrir o Bling (OS ${numero})`; abrirBling.classList.remove("pulsar"); }
        else abrirBling.textContent = "O Chrome bloqueou: permita pop-ups deste site";
      };
      const ul = d.createElement("ul");
      itens.forEach((t, k) => {
        const li = d.createElement("li");
        if (feitos.includes(k)) li.classList.add("feito");
        if (graves) li.classList.add("grave");
        const cb = d.createElement("input"); cb.type = "checkbox"; cb.checked = feitos.includes(k); cb.setAttribute("aria-label", `Feito: ${t}`);
        cb.onchange = () => { const f = lerFeitos(); salvarFeitos(cb.checked ? [...new Set([...f, k])] : f.filter((x) => x !== k)); desenhar(); };
        const txt = d.createElement("div"); txt.className = "txt"; txt.textContent = `${k + 1}. ${t}`;
        li.append(cb, txt);
        const botoes = d.createElement("div"); botoes.style.cssText = "display:flex;flex-direction:column;gap:4px";
        for (const cod of codigosParaCopiar(t)) {
          const cp = d.createElement("button"); cp.type = "button"; cp.className = "cp"; cp.textContent = `Copiar ${cod}`;
          cp.onclick = async () => {
            try { await (d.defaultView ?? window).navigator.clipboard.writeText(cod); } catch {
              const x = d.createElement("textarea"); x.value = cod; d.body.append(x); x.select(); d.execCommand("copy"); x.remove();
            }
            cp.textContent = "Copiado"; setTimeout(() => { cp.textContent = `Copiar ${cod}`; }, 1500);
          };
          botoes.append(cp);
        }
        if (botoes.childElementCount) li.append(botoes);
        ul.append(li);
      });
      const fim = d.createElement("div"); fim.className = "fim";
      const dica = d.createElement("div"); dica.className = "pq";
      dica.textContent = n === itens.length ? "Tudo feito. Volte ao relatório e aperte \"Revisar de novo\"." : "Corrija no Bling e marque cada item. Ao terminar, volte ao relatório e aperte \"Revisar de novo\".";
      const voltar = d.createElement("button"); voltar.type = "button"; voltar.className = "btn preto"; voltar.textContent = "Voltar ao sistema";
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

  /** Abre (ou reaproveita) a aba "bling-os" na OS. Sem clique disponível, o Chrome só deixa reaproveitar a aba. */
  function abrirOsNoBling(): boolean {
    const aba = window.open(linkBling(blingId), "bling-os");
    if (aba) { try { aba.focus(); } catch { /* nada */ } }
    return !!aba;
  }

  /** Um botão só (gestor, 18/12/2026): abre o balão e já carrega a OS na aba do Bling. O Chrome deixa abrir uma
   * janela por clique e não traz outra aba para a frente sem clique: o balão usa o clique e mostra o botão
   * azul piscando; um toque nele leva ao Bling. */
  async function abrir() {
    await abrirBalao();
    // Depois do balão, a aba do Bling até vai para a OS, mas fica ATRÁS: o Chrome não troca de aba sem
    // um clique novo (teste do gestor, OS 95055). Por isso o balão sempre pede um toque no botão azul.
    abrirOsNoBling();
    marcarBlingPendente();
  }

  function marcarBlingPendente() {
    const d = janela.current?.document ?? (caixa.current ? document : null);
    const b = d?.querySelector<HTMLAnchorElement>("a.btn.azul");
    if (b) { b.textContent = `👉 Toque aqui para ir ao Bling (OS ${numero})`; b.classList.add("pulsar"); }
  }

  async function abrirBalao() {
    if (janela.current && !janela.current.closed) { janela.current.focus(); return; }
    const titulo = `OS ${numero} · correções`;
    // 1) janela flutuante sempre por cima (Chrome 116+, fora de moldura)
    const dpip = (window as unknown as { documentPictureInPicture?: { requestWindow(o: { width: number; height: number }): Promise<Janela> } }).documentPictureInPicture;
    if (dpip && window.top === window) {
      try {
        const w = await dpip.requestWindow({ width: 300, height: 420 });
        preparar(w.document, titulo);
        w.document.body.append(montar(w.document));
        w.addEventListener("pagehide", () => { janela.current = null; setModo(null); });
        janela.current = w; setModo("janela flutuante, sempre por cima"); return;
      } catch { /* segue para o plano B */ }
    }
    // 2) janela pequena separada
    try {
      const w = window.open("", `balao${blingId}`, "width=320,height=460") as Janela | null;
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
