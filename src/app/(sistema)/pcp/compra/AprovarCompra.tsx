"use client";

import "../oficina.css";
import { useCallback, useEffect, useState } from "react";
import { passaDoLimite, reais } from "@/lib/compras";
import { useAcao } from "../ui";
import { PorFornecedor, seloAtende, textoAtende } from "./Resumo";
import { decidirCompra, lerAprovacao, type Aprovacao } from "./acoes";

/** Aprovação da compra com todos os dados, dentro da Chavinha (decisão do gestor, 24/12/2026). */
export function AprovarCompra({ lote }: { lote: number }) {
  const { rodar, ocupado, balao } = useAcao();
  const [d, setD] = useState<Aprovacao | null>(null);
  const [erro, setErro] = useState("");
  const [porOs, setPorOs] = useState(false);
  const [fora, setFora] = useState<Set<string>>(new Set());
  const ler = useCallback(() => lerAprovacao(lote).then((r) => { if (r.dados) setD(r.dados); else setErro(r.erro ?? ""); }).catch(() => setErro("Não consegui abrir o lote agora.")), [lote]);
  useEffect(() => { ler(); }, [ler]);
  if (erro) return <div className="of of-apr"><p className="of-r">{erro}</p></div>;
  if (!d) return <div className="of of-apr"><p className="of-s">Abrindo o lote {lote}…</p></div>;
  if (d.situacao !== "marcus") return <div className="of of-apr" data-teste="aprovacao"><p className="of-o">{d.situacao === "cotando" ? `O lote ${lote} voltou para o PCP.` : `Lote ${lote} já liberado para compra.`}</p>{balao}</div>;

  const vaiOs = d.os.filter((o) => !porOs || !fora.has(`o${o.id}`)), vaiEst = d.estoque.filter((e) => !porOs || !fora.has(`e${e.id}`));
  const vOs = vaiOs.reduce((s, o) => s + o.valor, 0), vEst = vaiEst.reduce((s, e) => s + e.valor, 0), passa = passaDoLimite(vOs, vEst), tudo = vaiOs.filter((o) => o.tudo).length;
  const troca = (k: string) => setFora((x) => { const n = new Set(x); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const decidir = (q: number[] | "tudo" | "devolver") => rodar(() => decidirCompra(lote, q), () => { ler(); });
  return (
    <div className="of of-apr" data-teste="aprovacao">
      <b>Compra do lote {lote}{d.urgente && <span className="of-tg r">urgente</span>}</b>
      <div className="of-acoes">
        <button type="button" className={`of-b${porOs ? "" : " p"}`} aria-pressed={!porOs} onClick={() => setPorOs(false)}>Lote inteiro</button>
        <button type="button" className={`of-b${porOs ? " p" : ""}`} aria-pressed={porOs} onClick={() => setPorOs(true)} data-teste="por-os">Por OS</button>
      </div>
      {vaiOs.length > 0 && <p className={`of-av ${tudo === vaiOs.length ? "o" : "v"}`}>{porOs ? "O que você marcou" : "O lote inteiro"} atende tudo em {tudo} de {vaiOs.length} OS.</p>}
      <PorFornecedor pecas={[...vaiOs.flatMap((o) => o.itens.map((i) => i.peca)), ...vaiEst.map((e) => e.peca)]} />
      {d.os.map((o) => (
        <div key={o.id} className="of-apr-o">
          {porOs ? <label className="of-ch lg"><input type="checkbox" checked={!fora.has(`o${o.id}`)} onChange={() => troca(`o${o.id}`)} data-teste={`aprovar-os-${o.n}`} /><b>OS {o.n}</b><b className="dir">{reais(o.valor)}</b></label> : <p className="of-entre"><b>OS {o.n}</b><b>{reais(o.valor)}</b></p>}
          <p className="of-s">{o.maq}, {o.saida}</p>
          <p><span className={`of-tg ${seloAtende(o).cor}`}>{seloAtende(o).nome}</span> {textoAtende(o)}{o.margem && <span className={`of-tg ${o.margem.depois < 30 ? "r" : ""}`}>margem das peças {o.margem.antes}%, fica {o.margem.depois}%</span>}</p>
          {o.itens.map((i) => <p key={i.id} className="of-s">{i.texto}</p>)}
        </div>
      ))}
      {d.estoque.length > 0 && <><h3>Para o estoque</h3>{d.estoque.map((e) => <div key={e.id} className="of-apr-o">{porOs && <label className="of-ch lg"><input type="checkbox" checked={!fora.has(`e${e.id}`)} onChange={() => troca(`e${e.id}`)} /><b>Estoque</b><b className="dir">{reais(e.valor)}</b></label>}<p className="of-s">{e.texto}</p></div>)}</>}
      <p className="of-total">{reais(vOs + vEst)}</p><p className="of-s">OS: {reais(vOs)}. Estoque: {reais(vEst)}.{porOs && " O que você não marcar passa para o próximo lote."}</p>
      {passa && <p className="of-av v">O estoque passa de 10% das OS escolhidas. Desmarque uma sugestão ou escolha mais OS.</p>}
      {d.podeDecidir && (
        <div className="of-acoes">
          <button type="button" className="of-b ok" disabled={ocupado || passa || !vaiOs.length} data-teste="aprovar" onClick={() => decidir(porOs ? [...vaiOs.flatMap((o) => o.itens.map((i) => i.id)), ...vaiEst.map((e) => e.id)] : "tudo")}>{porOs ? `Liberar ${vaiOs.length} OS` : "Liberar o lote inteiro"}</button>
          <button type="button" className="of-b" disabled={ocupado} onClick={() => decidir("devolver")}>Devolver ao PCP</button>
        </div>
      )}
      {balao}
    </div>
  );
}
