"use client";

import { useEffect, useState } from "react";
import { codigoOriginal, estoqueDa, mesmoCodigo, NOME_ESTOQUE, rolamento, type acharReferencias, type Achado, type Disponivel, type ItemDaVista, type PecaOrc } from "@/lib/orcamento-tecnico";
import type { Equivalente, PecaAchada } from "@/lib/pecas-base";
import { procurarPecas, verEquivalentes, verPecas } from "../orcamento-acoes";

export type Pedido = { codigo: string; nome: string; posicao?: string; desenho?: string; qtd?: number; troca?: PecaOrc["troca"] };
type Por = (a: PecaAchada | null, p: Pedido) => boolean;

/** As formas de lançar que não são o desenho: números em lote, código ou nome, e peça sem cadastro. */
export function Lancar({ id, lista, postas, achar, por, porDaLista }: { id: number; lista: ItemDaVista[]; postas: string[]; achar: typeof acharReferencias; por: Por; porDaLista: (l: ItemDaVista[]) => Promise<void> }) {
  const [nums, setNums] = useState(""), [achados, setAchados] = useState<Achado[] | null>(null), [escolha, setEscolha] = useState<Record<string, string>>({}), [pondo, setPondo] = useState(false);
  const [q, setQ] = useState(""), [l, setL] = useState<PecaAchada[] | null>(null), [erro, setErro] = useState(""), [lendo, setLendo] = useState(false);
  const [livre, setLivre] = useState({ nome: "", codigo: "", ref: "", qtd: "1" });
  const buscar = async () => { setLendo(true); setErro(""); const r = await procurarPecas(id, q).catch(() => ({ erro: "Sem internet. Lance em “Peça sem cadastro”." })); setLendo(false); if ("erro" in r) { setErro(r.erro); setL(null); } else setL(r.pecas); };
  const certas = (achados ?? []).flatMap((a) => (a.tipo === "certa" ? [a.itens[0]] : a.tipo === "escolher" ? a.itens.filter((i) => i.codigo === escolha[a.ref]) : []));
  const falta = (achados ?? []).some((a) => a.tipo === "escolher" && !escolha[a.ref]);
  const confirmar = async () => {
    setPondo(true); await porDaLista(certas); setPondo(false);
    // O que não deu certo continua à vista, para corrigir só aquilo.
    const ruins = (achados ?? []).filter((a) => a.tipo === "nao");
    setAchados(ruins.length ? ruins : null); setNums(ruins.map((a) => a.ref).join(" ")); setEscolha({});
  };
  return (
    <div className="orc-lancar">
      <form onSubmit={(e) => { e.preventDefault(); setEscolha({}); setAchados(achar(nums, lista, postas)); }}>
        <label htmlFor="orc-nums">Números da vista explodida</label>
        <div className="of-form"><input id="orc-nums" inputMode="text" autoComplete="off" placeholder={lista.length ? "Ex.: 1 2 4 8 98" : "Abra a vista explodida primeiro"} disabled={!lista.length} value={nums} onChange={(e) => { setNums(e.target.value); setAchados(null); }} data-teste="orc-nums" /><button className="of-b p" disabled={!nums.trim() || !lista.length} data-teste="orc-nums-ver">Conferir</button></div>
      </form>
      {achados && <div className="of-comb" data-teste="orc-lote">
        {achados.map((a, i) => <div key={`${a.ref}-${i}`} className={`orc-achado ${a.tipo}`} data-teste={`orc-lote-${a.ref}`}><b>{a.ref}</b>
          {a.tipo === "certa" ? <span>{a.itens[0].nome} <small>{a.itens[0].codigo}</small></span>
            : a.tipo === "nao" ? <span className="of-r">Não está na lista desta máquina. Confira o número.</span>
              : a.tipo === "repetida" ? <span className="of-am">Número repetido. Conta uma vez só.</span>
                : a.tipo === "ja" ? <span className="of-am">{a.itens[0].nome} já está no orçamento.</span>
                  : <span><span className="of-am">Mais de uma opção. Escolha:</span>{a.itens.map((x) => <label key={x.codigo} className="of-ch"><input type="radio" name={`alt-${a.ref}`} checked={escolha[a.ref] === x.codigo} onChange={() => setEscolha((e) => ({ ...e, [a.ref]: x.codigo }))} />{x.nome} <small>{x.codigo}</small></label>)}</span>}</div>)}
        {achados.some((a) => a.tipo !== "nao") && <div className="of-acoes orc-lote-acoes"><button type="button" className="of-b ok" disabled={!certas.length || falta || pondo} onClick={() => void confirmar()} data-teste="orc-lote-por">{pondo ? "Lançando…" : certas.length === 1 ? "Lançar 1 peça" : `Lançar ${certas.length} peças`}</button><button type="button" className="of-b" onClick={() => setAchados(null)}>Cancelar</button></div>}
      </div>}
      <form onSubmit={(e) => { e.preventDefault(); void buscar(); }}><label htmlFor="orc-busca">Código completo ou nome da peça</label>
        <div className="of-form"><input id="orc-busca" placeholder="Ex.: 1 619 P11 352 ou rolamento" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} data-teste="orc-busca" /><button className="of-b" disabled={lendo || q.trim().length < 3}>{lendo ? "Procurando…" : "Procurar"}</button></div></form>
      {erro && <p className="of-r">{erro}</p>}
      {l && !l.length && <p className="of-s" data-teste="orc-nada">Não achei no cadastro. Use “Peça sem cadastro”.</p>}
      {l?.map((p) => <button key={p.produtoId} type="button" className="of-b orc-achada" onClick={() => { por(p, p); setL(null); setQ(""); }} data-teste="orc-achada"><span><b>{p.nome}</b><br /><span className="of-s">{p.codigo}</span></span><span>Lançar</span></button>)}
      <details><summary>Peça sem cadastro</summary>
        <form className="orc-livre" onSubmit={(e) => { e.preventDefault(); if (por(null, { codigo: livre.codigo.trim(), nome: livre.nome.trim(), qtd: Math.max(1, Number(livre.qtd) || 1), ...(livre.ref.trim() ? { posicao: livre.ref.trim() } : {}) })) setLivre({ nome: "", codigo: "", ref: "", qtd: "1" }); }}>
          <label>Descrição<input value={livre.nome} onChange={(e) => setLivre({ ...livre, nome: e.target.value })} data-teste="orc-livre-nome" /></label>
          <label>Código, se souber<input value={livre.codigo} onChange={(e) => setLivre({ ...livre, codigo: e.target.value })} data-teste="orc-livre-codigo" /></label>
          <label>Nº na vista<input value={livre.ref} onChange={(e) => setLivre({ ...livre, ref: e.target.value })} /></label>
          <label>Quantidade<input inputMode="numeric" value={livre.qtd} onChange={(e) => setLivre({ ...livre, qtd: e.target.value.replace(/\D/g, "") })} /></label>
          <button className="of-b" disabled={livre.nome.trim().length < 3} data-teste="orc-livre">Lançar</button></form></details>
    </div>
  );
}

/** Uma peça do orçamento: quantidade, estoque, equivalente e o porquê de estar fora da lista. */
export function Peca({ id, p, disp, lista, outras, trocar, tirar, avisar }: { id: number; p: PecaOrc; disp: Disponivel | null | undefined; lista: ItemDaVista[]; outras: PecaOrc[]; trocar: (f: (p: PecaOrc) => PecaOrc) => void; tirar: () => void; avisar: (t: string) => void }) {
  const e = estoqueDa(p, disp), semPreco = p.produtoId != null && !(p.lista && p.lista > 0), ajuda = !p.original && (p.produtoId == null || rolamento(p.nome) != null);
  const [abre, setAbre] = useState(false), [eq, setEq] = useState<Equivalente[] | null>(null), [ref, setRef] = useState("");
  const original = { codigo: p.original?.codigo ?? p.desenho ?? p.codigo, nome: p.original?.nome ?? p.nome };
  const { codigo, nome } = original, outro = codigoOriginal(p), semOrigem = Boolean(outro && !outro.origem), ver = abre || ajuda || semOrigem;
  // Rascunho antigo não guardou de onde veio a troca: procura no cadastro.
  const origem = outro?.origem || (semOrigem ? eq?.find((x) => x.produtoId === p.produtoId)?.motivo ?? "" : "");
  useEffect(() => { if (!ver || !codigo) return; let vivo = true; void verEquivalentes(id, { codigo, nome }).then((r) => { if (vivo) setEq("pecas" in r ? r.pecas : []); }).catch(() => { if (vivo) setEq([]); }); return () => { vivo = false; }; }, [id, ver, codigo, nome]);
  const usar = (x: Equivalente) => {
    if (outras.some((o) => o.uid !== p.uid && o.produtoId === x.produtoId)) return avisar(`${x.nome} já está no orçamento em outra linha. Tire esta peça e aumente a quantidade da outra.`);
    avisar(""); setAbre(false); trocar(({ fora: _f, troca: _t, ...y }) => { void _f; void _t; return { ...y, original: { ...original, origem: `${x.motivo}, confirmado pelo técnico` }, produtoId: x.produtoId, codigo: x.codigo, nome: x.nome, lista: x.preco }; });
  };
  const voltar = async () => { const r = await verPecas(id, [codigo]).catch(() => null), a = r && "pecas" in r ? r.pecas[codigo] : undefined; trocar(({ original: o, ...y }) => ({ ...y, produtoId: a?.produtoId ?? null, codigo: a?.codigo ?? o?.codigo ?? y.codigo, nome: a?.nome ?? o?.nome ?? y.nome, lista: a?.preco ?? null, ...(a?.no_lugar_de ? { troca: { codigo: a.no_lugar_de, origem: a.origem ?? "" } } : {}) })); };
  const noLugar = () => {
    const item = lista.find((x) => x.posicao.toUpperCase() === ref.trim().toUpperCase());
    if (!item) return avisar(`O número ${ref.trim()} não está na lista desta máquina.`);
    if (outras.some((o) => o.uid !== p.uid && o.desenho && mesmoCodigo(o.desenho, item.codigo))) return avisar(`${item.nome}, nº ${item.posicao}, já está no orçamento. Tire uma das duas.`);
    avisar(""); trocar(({ fora: _f, troca: _t, ...y }) => { void _f; void _t; return { ...y, posicao: item.posicao, desenho: item.codigo, original: { codigo: item.codigo, nome: item.nome, origem: "Informada pelo técnico" } }; });
  };
  const sugestoes = (eq ?? []).filter((x) => x.produtoId !== p.produtoId);
  return (
    <div className={`orc-peca${p.fora && !p.original && (p.porque ?? "").trim().length < 5 ? " falta" : ""}`} data-teste="orc-peca">
      <div className="orc-linha">
        <b className="orc-ref">{p.posicao || "–"}</b>
        <span><b>{p.nome}</b><br />{!outro && <><span className="of-s">{p.codigo || "sem código"}</span> </>}<span className={`of-tg ${e === "disponivel" ? "o" : e === "sem_cadastro" || e === "sem_estoque" ? "a" : ""}`} data-teste="orc-estoque">{e === "nao_confirmada" && disp === undefined ? "Consultando estoque…" : NOME_ESTOQUE[e]}</span>{semPreco && <span className="of-tg a">Sem preço</span>}{(p.produtoId == null || semPreco) && <span className="of-s"> O consultor resolve.</span>}</span>
        <span className="orc-qtd"><button type="button" className="of-b" aria-label={`Menos uma: ${p.nome}`} disabled={p.qtd <= 1} onClick={() => trocar((y) => ({ ...y, qtd: Math.max(1, y.qtd - 1) }))}>−</button><b>{p.qtd}</b><button type="button" className="of-b" aria-label={`Mais uma: ${p.nome}`} onClick={() => trocar((y) => ({ ...y, qtd: y.qtd + 1 }))}>+</button><button type="button" className="of-b v" aria-label={`Tirar: ${p.nome}`} onClick={tirar}>Tirar</button></span>
      </div>
      {outro && <div className="orc-eq orc-cods" data-teste="orc-codigos"><span>Original do fabricante: <b>{outro.codigo}</b></span><span>Lançado, do Bling: <b>{p.codigo}</b></span>
        <span className={origem ? "" : "of-am"}>{origem ? `Origem: ${origem}.` : semOrigem && !eq ? "Procurando a origem…" : "Troca sem origem no cadastro. Confira se serve."}{p.original && <> No lugar de {p.original.nome}. <button type="button" className="of-ln" onClick={() => void voltar()}>Voltar à original</button></>}</span></div>}
      {ver && sugestoes.length > 0 && <div className="orc-eq" data-teste="orc-equivalentes">{p.original ? "Outras equivalentes:" : "Equivalente que a loja tem:"}{sugestoes.slice(0, abre ? 6 : 1).map((x) => <span key={x.produtoId} className="orc-sug"><span><b>{x.nome}</b> <small>{x.codigo}. {x.motivo}. {NOME_ESTOQUE[estoqueDa({ produtoId: x.produtoId, qtd: p.qtd }, x.disp)]}</small></span><button type="button" className="of-b" onClick={() => usar(x)} data-teste="orc-usar">Usar esta</button></span>)}</div>}
      {abre && eq && !sugestoes.length && <p className="of-s">Não achei equivalente no cadastro. Procure pelo nome em “Código completo ou nome da peça” e diga o número que ela substitui.</p>}
      {!abre && <button type="button" className="of-ln" onClick={() => setAbre(true)} data-teste="orc-eq-ver">{sugestoes.length > 1 ? "Ver outras equivalentes" : p.original ? "Trocar a equivalente" : "Usar equivalente"}</button>}
      {p.fora && !p.original && <div className="orc-fora" data-teste="orc-fora"><b>Não está na lista desta máquina.</b>
        <div className="of-form"><input className="orc-fora-ref" aria-label="Número da peça que ela substitui" placeholder="Nº que substitui" value={ref} onChange={(y) => setRef(y.target.value)} data-teste="orc-fora-ref" /><button type="button" className="of-b" disabled={!ref.trim()} onClick={noLugar} data-teste="orc-fora-ok">É equivalente</button></div>
        <input className="orc-largo" aria-label="Por que usar esta peça" placeholder="Ou explique por que usar esta peça" maxLength={200} value={p.porque ?? ""} onChange={(y) => { const t = y.target.value; trocar((z) => ({ ...z, porque: t })); }} data-teste="orc-fora-porque" /></div>}
    </div>
  );
}
