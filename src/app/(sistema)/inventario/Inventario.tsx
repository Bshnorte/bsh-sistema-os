"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Painel, Posicao } from "@/lib/inventario";
import { dataHora, ler, mandar, useGravador } from "./ajuda";
import { Contagem } from "./Contagem";
import { Historico, PainelGeral, RelatorioFinal } from "./Acompanhar";
import { Folha, Recontar } from "./Folha";
import { Preparar } from "./Preparar";

type Aba = "contagem" | "painel" | "historico" | "relatorio" | "preparar" | "folha" | "recontar";
export type Eu = { nome: string; gestor: boolean };
export type Avisar = (texto: string, erro?: boolean) => void;

export function Inventario({ inicial, eu }: { inicial: Painel | null; eu: Eu }) {
  const [painel, setPainel] = useState(inicial);
  const sessao = painel?.sessao ?? null;
  const contando = sessao?.status === "aberta" || sessao?.status === "concluida";
  const [aba, setAba] = useState<Aba>(contando ? "contagem" : "preparar");
  const [posId, setPosId] = useState<number | null>(null);
  const [rede, setRede] = useState(true);
  const [aviso, setAviso] = useState<{ texto: string; erro: boolean } | null>(null);
  const avisar = useCallback<Avisar>((texto, erro = false) => setAviso({ texto, erro }), []);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), aviso.erro ? 10_000 : 5000);
    return () => clearTimeout(t);
  }, [aviso]);

  // O endereço guarda a posição aberta: atualizar a página ou mandar o link volta para ela.
  const lista = painel?.posicoes;
  useEffect(() => {
    const p = Number(new URLSearchParams(window.location.search).get("p"));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- na abertura ou quando o inventário muda
    setPosId((x) => (x && (!lista || lista.some((o) => o.id === x))) ? x : (lista?.some((o) => o.id === p) ? p : (lista?.find((o) => o.s !== "concluida") ?? lista?.[0])?.id ?? null));
  }, [lista]);
  const abrir = useCallback((id: number) => {
    setPosId(id); setAba("contagem");
    const u = new URL(window.location.href); u.searchParams.set("p", String(id)); window.history.replaceState(null, "", u);
  }, []);

  const id = sessao?.id;
  const atualizar = useCallback(async (nova?: number) => {
    const s = nova ?? id;
    if (!s) return;
    try { setPainel(await ler<Painel>({ ver: "painel", sessao: s })); setRede(true); } catch { setRede(false); }
  }, [id]);
  useEffect(() => {
    if (!contando) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") void atualizar(); }, 12_000);
    const volta = () => { if (document.visibilityState === "visible") void atualizar(); };
    document.addEventListener("visibilitychange", volta);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", volta); };
  }, [atualizar, contando]);

  // A loja está aberta: logo depois de contar, o sistema guarda o saldo do Bling daquela hora. Uma leitura por vez, com folga.
  const faltaLer = sessao?.status === "aberta" ? painel?.faltaLer ?? 0 : 0, lendo = useRef(false);
  useEffect(() => {
    if (!faltaLer || !id) return;
    const t = setInterval(async () => {
      if (lendo.current) return;
      lendo.current = true;
      try { const r = await mandar({ acao: "leitura", sessao: id }, 60_000); if (!r.erro) setPainel((p) => (p && p.sessao.id === id ? { ...p, faltaLer: r.faltam ?? 0 } : p)); } catch { /* tenta na próxima volta */ } finally { lendo.current = false; }
    }, 5000);
    return () => clearInterval(t);
  }, [faltaLer, id]);

  const ouvinte = useRef<Parameters<typeof useGravador>[0]>(() => {});
  const { fila, gravar } = useGravador((...a) => { ouvinte.current(...a); void atualizar(); }, (t) => avisar(t, true));
  const semRede = [...fila.values()].some((x) => x.estado === "sem-rede");

  const feitas = lista?.filter((o) => o.s === "concluida").length ?? 0, total = lista?.length ?? 0;
  const recontar = sessao?.status === "aberta" ? painel?.recontar ?? [] : [];
  const pos: Posicao | undefined = lista?.find((o) => o.id === posId);
  const abas: [Aba, string][] = [...(contando ? [["contagem", "Contagem"], ...(recontar.length ? [["recontar", `Recontar (${recontar.length})`]] : []), ["painel", "Painel"], ["historico", "Histórico"], ["relatorio", "Relatório"]] as [Aba, string][] : []), ...(eu.gestor && sessao?.status === "aberta" ? [["folha", "Folha de papel"]] as [Aba, string][] : []), ...(eu.gestor ? [["preparar", "Preparar"]] as [Aba, string][] : [])];

  return (
    <div className="of inv" data-teste="tela-inventario">
      <div className="of-tit">
        <h1>Inventário</h1>{sessao && <p>{sessao.nome}{sessao.ensaio && <span className="of-tg a inv-ensaio">Ensaio, não vale como oficial</span>}{sessao.status === "concluida" && <span className="of-tg o">Encerrado</span>}</p>}
        <p className="inv-sinc" role="status" data-teste="inv-sinc" data-estado={semRede || !rede ? "sem-rede" : fila.size ? "salvando" : "salvo"}>
          {semRede || !rede ? `Sem conexão com o banco${fila.size ? `: ${fila.size} contagem(ns) ainda não salva(s), não feche a página` : ""}` : fila.size ? "Salvando…" : "Tudo salvo no banco"}
        </p>
      </div>
      {contando && (
        <section className="inv-topo">
          <div className="inv-barra" role="progressbar" aria-valuenow={feitas} aria-valuemin={0} aria-valuemax={total} aria-label="Progresso geral"><i style={{ width: `${total ? (feitas / total) * 100 : 0}%` }} /></div>
          <p data-teste="inv-progresso"><b>{feitas}</b> de {total} posições concluídas ({total ? Math.floor((feitas / total) * 100) : 0}%), <b>{total - feitas}</b> pendentes</p>
          <p className="of-s">Operador: <b>{eu.nome}</b>. Saldos do Bling lidos em {dataHora(sessao?.base)}.{faltaLer > 0 && <span data-teste="inv-falta-ler"> Lendo o saldo da hora de {faltaLer} {faltaLer === 1 ? "contagem" : "contagens"}.</span>}</p>
        </section>
      )}
      {abas.length > 1 && <nav className="of-abas inv-abas" aria-label="Partes do inventário">{abas.map(([k, n]) => <button key={k} type="button" aria-current={aba === k ? "page" : undefined} onClick={() => setAba(k)} data-teste={`aba-${k}`}>{n}</button>)}</nav>}

      {contando && painel && pos && <div hidden={aba !== "contagem"}><Contagem painel={painel} pos={pos} abrir={abrir} fila={fila} gravar={gravar} ouvinteRef={ouvinte} atualizar={atualizar} avisar={avisar} /></div>}
      {contando && painel && aba === "painel" && <PainelGeral painel={painel} abrir={abrir} />}
      {contando && painel && aba === "historico" && <section className="of-cx"><h2>Tudo o que foi feito</h2><Historico sessao={painel.sessao.id} /></section>}
      {contando && painel && aba === "relatorio" && <RelatorioFinal painel={painel} />}
      {contando && painel && aba === "recontar" && <Recontar lista={recontar} faltaLer={faltaLer} fila={fila} gravar={gravar} avisar={avisar} />}
      {contando && painel && eu.gestor && <div hidden={aba !== "folha"}><Folha key={painel.sessao.id} painel={painel} avisar={avisar} atualizar={atualizar} /></div>}
      {aba === "preparar" && (eu.gestor ? <Preparar painel={painel} avisar={avisar} atualizar={atualizar} abriu={() => setAba("contagem")} />
        : <section className="of-cx" data-teste="inv-aviso"><h2>Nenhum inventário aberto</h2><p>O gestor ainda está preparando. Volte quando ele abrir a contagem.</p></section>)}
      <div role="status" aria-live="polite">{aviso && <button type="button" className={`of-balao${aviso.erro ? " erro" : ""}`} onClick={() => setAviso(null)} data-teste="of-aviso">{aviso.texto}</button>}</div>
    </div>
  );
}
