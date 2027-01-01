"use client";

import { useEffect, useMemo, useState } from "react";
import VisorDesenho from "@/componentes/VisorDesenho";
import { abrirBiblioteca, type BibliotecaAberta } from "@/app/(sistema)/biblioteca/acoes";

/** A mesma peça pode aparecer em vários lugares do desenho (GBH 2-24 D, nº 17): a marca é pelo código, não pelo lugar.
 * Vista explodida com as peças tocáveis, para o técnico montar o orçamento. Tocar de novo tira a peça. */
export type PecaDoDesenho = { codigo: string; nome: string; posicao: string; substituto: string | null };
type Versao = { id: string; nome: string; etiqueta: string | null };

export function EscolherNoDesenho({ versoes, certeza, marcadas, escolher }: { versoes: Versao[]; certeza: boolean; marcadas: string[]; escolher: (p: PecaDoDesenho) => Promise<void> | void }) {
  const [versao, setVersao] = useState(versoes[0].id);
  return (
    <>
      {!certeza && <p className="of-am">Modelo parecido. Confira se o desenho é desta máquina.</p>}
      {versoes.length > 1 && <div className="of-acoes">{versoes.map((v) => <button key={v.id} type="button" className={`of-b${v.id === versao ? " p" : ""}`} onClick={() => setVersao(v.id)}>{v.nome}{v.etiqueta === "mais_recente" ? " (mais recente)" : v.etiqueta === "mais_antiga" ? " (mais antiga)" : ""}</button>)}</div>}
      <Desenho key={versao} versao={versao} marcadas={marcadas} escolher={escolher} />
    </>
  );
}

function Desenho({ versao, marcadas, escolher }: { versao: string; marcadas: string[]; escolher: (p: PecaDoDesenho) => Promise<void> | void }) {
  const [d, setD] = useState<BibliotecaAberta | null>(null), [erro, setErro] = useState(""), [pagina, setPagina] = useState<number | null>(null), [grande, setGrande] = useState(false), [filtro, setFiltro] = useState(""), [pondo, setPondo] = useState("");
  useEffect(() => { let vivo = true; abrirBiblioteca(versao).then((r) => { if (vivo) { if ("pecas" in r) setD(r); else setErro(r.erro); } }).catch(() => { if (vivo) setErro("Não consegui abrir o desenho."); }); return () => { vivo = false; }; }, [versao]);
  const sel = useMemo(() => new Set(marcadas), [marcadas]);
  if (erro) return <p className="of-am">{erro} Procure a peça pelo nome ou código.</p>;
  if (!d) return <p className="of-s">Abrindo o desenho…</p>;
  const pg = d.paginas.find((p) => p.pagina === pagina) ?? d.paginas[0], alvo = filtro.trim().toLowerCase();
  const tocar = async (p: BibliotecaAberta["pecas"][number]) => { setPondo(p.codigoFormatado); try { await escolher({ codigo: p.codigoFormatado, nome: p.nome, posicao: p.posicao, substituto: p.substitutoFormatado }); } finally { setPondo(""); } };
  const lista = d.pecas.filter((p) => (alvo ? `${p.posicao} ${p.nome} ${p.codigoFormatado}`.toLowerCase().includes(alvo) : p.pagina === pg?.pagina)).filter((p, i, l) => l.findIndex((y) => y.codigoFormatado === p.codigoFormatado && y.posicao === p.posicao) === i);
  return (
    <div className={`orc-vista${grande ? " grande" : ""}`} data-teste="orc-vista">
      <div className="of-acoes">{d.paginas.length > 1 && d.paginas.map((p) => <button key={p.pagina} type="button" className={`of-b${p === pg ? " p" : ""}`} onClick={() => setPagina(p.pagina)}>Desenho {p.pagina}</button>)}<button type="button" className="of-b" onClick={() => setGrande(!grande)}>{grande ? "Voltar" : "Ampliar"}</button></div>
      {pg?.url && <div className="biblio-desenho">
        <VisorDesenho key={pg.pagina} desenho={{ largura: pg.largura, altura: pg.altura }} telaCheia={grande} foco={null}>
          {/* eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado */}
          <img src={pg.url} alt={`Vista explodida, desenho ${pg.pagina}`} width={pg.largura} height={pg.altura} draggable={false} />
          {d.pecas.filter((p) => p.pagina === pg.pagina && p.caixa).map((p) => { const [x1, y1, x2, y2] = p.caixa!, l = Math.max(x2 - x1, 14), a = Math.max(y2 - y1, 14); return (
            <button key={p.ordem} type="button" title={`${p.posicao}, ${p.nome}`} aria-label={`Peça ${p.posicao}, ${p.nome}`} aria-pressed={sel.has(p.codigoFormatado)} disabled={Boolean(pondo)} className={`orc-ponto${sel.has(p.codigoFormatado) ? " sim" : ""}`} onClick={() => void tocar(p)}
              style={{ left: `${(x1 / pg.largura) * 100}%`, top: `${(y1 / pg.altura) * 100}%`, width: `${(l / pg.largura) * 100}%`, height: `${(a / pg.altura) * 100}%` }} />); })}
        </VisorDesenho></div>}
      <input className="orc-largo" aria-label="Filtrar a lista do desenho" placeholder="Número ou nome da peça no desenho" value={filtro} onChange={(e) => setFiltro(e.target.value)} data-teste="orc-filtro" />
      <div className="orc-lista">{lista.map((p) => <button key={`${p.pagina}-${p.ordem}`} type="button" aria-pressed={sel.has(p.codigoFormatado)} disabled={Boolean(pondo)} className={sel.has(p.codigoFormatado) ? "sim" : ""} onClick={() => void tocar(p)} data-teste={`orc-pos-${p.posicao}`}><b>{p.posicao}</b><span>{p.nome}<br /><small>{p.codigoFormatado}</small></span><span>{pondo === p.codigoFormatado ? "…" : sel.has(p.codigoFormatado) ? "✓" : ""}</span></button>)}</div>
    </div>
  );
}
