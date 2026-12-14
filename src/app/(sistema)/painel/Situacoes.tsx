"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Situações que o Painel carrega (gestor, 13/12/2026): marcar uma ou várias; só as
// marcadas entram nos cartões, na lista e nos totais. A escolha fica guardada neste
// computador (cookie) e vale nas próximas aberturas, até mudar de novo.

export type OpcaoSituacao = { nome: string; qtd: number; recusada: boolean; encerrada?: boolean };
const COOKIE = "painel_sits";
const UM_ANO = 60 * 60 * 24 * 365;

export default function FiltroSituacoes({ opcoes, valor, daUrl }: { opcoes: OpcaoSituacao[]; valor: string; daUrl: boolean }) {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLSpanElement>(null);
  const quadro = useRef<HTMLDivElement>(null);
  // O botão fica no cabeçalho da coluna Situação, dentro de uma área com rolagem:
  // o quadro abre por cima de tudo (posição fixa), junto ao botão.
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const padrao = () => new Set(opcoes.filter((o) => !o.recusada && !o.encerrada).map((o) => o.nome));
  const abertas = opcoes.filter((o) => !o.encerrada);
  const doValor = () =>
    valor === "todas" ? new Set(abertas.map((o) => o.nome)) : valor && valor !== "padrao" ? new Set(valor.split("|")) : padrao();
  const [marcadas, setMarcadas] = useState<Set<string>>(doValor);

  // A escolha que veio na URL (Filtrar, visão salva, ✕) fica guardada para as próximas aberturas.
  useEffect(() => {
    if (daUrl) document.cookie = `${COOKIE}=${encodeURIComponent(valor || "padrao")}; path=/; max-age=${UM_ANO}; samesite=lax`;
  }, [daUrl, valor]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      const alvo = e.target as Node;
      if (!caixa.current?.contains(alvo) && !quadro.current?.contains(alvo)) setAberto(false);
    };
    const mover = () => setAberto(false);
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("mousedown", fora);
    window.addEventListener("keydown", tecla);
    window.addEventListener("resize", mover);
    return () => { document.removeEventListener("mousedown", fora); window.removeEventListener("keydown", tecla); window.removeEventListener("resize", mover); };
  }, [aberto]);

  // Se não couber abaixo do botão, sobe o quadro até caber na tela.
  useLayoutEffect(() => {
    if (!aberto || !pos || !quadro.current) return;
    const h = quadro.current.offsetHeight;
    const top = Math.max(8, Math.min(pos.top, window.innerHeight - h - 8));
    if (top !== pos.top) setPos({ ...pos, top });
  }, [aberto, pos]);

  const trocar = (nome: string) =>
    setMarcadas((m) => { const n = new Set(m); if (n.has(nome)) n.delete(nome); else n.add(nome); return n; });
  const filtrar = () => {
    const f = document.getElementById("filtros") as HTMLFormElement | null;
    if (!f || marcadas.size === 0) return;
    const p = padrao();
    const todas = abertas.every((o) => marcadas.has(o.nome)) && opcoes.every((o) => !o.encerrada || !marcadas.has(o.nome));
    const igualPadrao = p.size === marcadas.size && [...p].every((n) => marcadas.has(n));
    const v = todas ? "todas" : igualPadrao ? "padrao" : [...marcadas].join("|");
    document.querySelector<HTMLInputElement>("input[name=sits][form=filtros]")!.value = v;
    document.cookie = `${COOKIE}=${encodeURIComponent(v)}; path=/; max-age=${UM_ANO}; samesite=lax`;
    setAberto(false);
    f.requestSubmit();
  };

  const atuais = doValor();
  const rotulo =
    valor === "todas" ? "todas as abertas" : !valor || valor === "padrao" ? "padrão" : atuais.size === 1 ? [...atuais][0] : `${atuais.size} marcadas`;
  const total = opcoes.filter((o) => marcadas.has(o.nome)).reduce((s, o) => s + o.qtd, 0);

  return (
    <span className="periodo" ref={caixa}>
      <input type="hidden" name="sits" form="filtros" defaultValue={daUrl ? valor : ""} />
      <button type="button" className={`secundario botao-periodo${valor && valor !== "padrao" ? " ativo" : ""}`} onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 396)) });
          setMarcadas(doValor()); setAberto((a) => !a);
        }}
        title="Escolher as situações que o Painel carrega" aria-expanded={aberto} data-teste="botao-situacoes">
        ☑ {rotulo === "padrão" ? "Todas (sem recusadas)" : rotulo} ▾
      </button>
      {aberto && pos && createPortal(
        <div ref={quadro} className="periodo-quadro quadro-situacoes" style={{ position: "fixed", top: pos.top, left: pos.left, right: "auto" }} role="dialog" aria-label="Situações que o Painel carrega" data-teste="quadro-situacoes">
          <div className="periodo-titulo">Situações <span className="suave pequeno">(marque as que quer ver)</span></div>
          <div className="atalhos-situacoes">
            <button type="button" className="botao-link pequeno" onClick={() => setMarcadas(new Set(abertas.map((o) => o.nome)))} data-teste="sit-todas">Marcar todas as abertas</button>
            <button type="button" className="botao-link pequeno" onClick={() => setMarcadas(new Set())} data-teste="sit-nenhuma">Desmarcar todas</button>
            <button type="button" className="botao-link pequeno" onClick={() => setMarcadas(padrao())} data-teste="sit-padrao">Padrão (sem as recusadas)</button>
          </div>
          <ul className="lista-situacoes">
            {opcoes.map((o, i) => (
              <li key={o.nome} className={o.encerrada ? "sit-encerrada" : undefined}>
                {o.encerrada && !opcoes[i - 1]?.encerrada && <div className="suave pequeno titulo-encerradas">Encerradas (carregam só se marcadas; até as 500 mais recentes)</div>}
                <label>
                  <input type="checkbox" checked={marcadas.has(o.nome)} onChange={() => trocar(o.nome)} data-sit={o.nome} />
                  <span>{o.nome}</span>
                  <span className="suave pequeno">{o.qtd}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="periodo-botoes">
            <span className="suave pequeno" style={{ marginRight: "auto", alignSelf: "center" }}>{marcadas.size} situações · {total} OS</span>
            <button type="button" className="secundario" onClick={() => setAberto(false)}>Cancelar</button>
            <button type="button" onClick={filtrar} disabled={marcadas.size === 0} data-teste="sit-filtrar">Filtrar</button>
          </div>
        </div>,
        document.body,
      )}
    </span>
  );
}
