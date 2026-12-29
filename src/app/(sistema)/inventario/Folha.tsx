"use client";

import { useMemo, useRef, useState } from "react";
import { lerFolha, lerQuantidade, PROBLEMA_FOLHA, textoQtd, type ConferenciaFolha, type DaFolha, type Painel } from "@/lib/inventario";
import { chaveFila, mandar, novaOperacao, SEM_REDE, type Fila } from "./ajuda";
import type { Avisar } from "./Inventario";

const hoje = () => new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);

/** Contagem feita em papel: digita, confere com o cadastro e lança de uma vez. Nada é gravado com linha errada. */
export function Folha({ painel, avisar, atualizar }: { painel: Painel; avisar: Avisar; atualizar: () => Promise<void> }) {
  const [texto, setTexto] = useState(""), [dia, setDia] = useState(""), [parciais, setParciais] = useState<Set<number>>(new Set());
  const [conf, setConf] = useState<ConferenciaFolha | null>(null), [ocupado, setOcupado] = useState(false);
  // O mesmo id até dar certo: se a resposta se perder, lançar de novo não duplica.
  const op = useRef("");
  const folha = useMemo(() => lerFolha(texto, painel.posicoes), [texto, painel.posicoes]);
  const erros = folha.linhas.filter((l) => l.erro), tipo = new Map(painel.posicoes.map((p) => [p.id, p.t]));
  const concluir = folha.posicoes.filter((p) => !parciais.has(p.id) && tipo.get(p.id) === "posicao").map((p) => p.id);
  const mudou = () => { setConf(null); op.current = ""; };
  async function enviar(gravar: boolean) {
    if (ocupado) return;
    setOcupado(true);
    op.current ||= novaOperacao();
    try {
      const r = await mandar({ acao: "folha", op: op.current, sessao: painel.sessao.id, dia, gravar, concluir, itens: folha.linhas.map(({ n, pos, codigo, qtd }) => ({ n, pos, codigo, qtd })) }, 90_000);
      if (r.erro) avisar(r.erro, true);
      else if (r.gravou || r.repetida) { setTexto(""); setParciais(new Set()); mudou(); avisar("Folha lançada. O que não bater com o Bling aparece na aba Recontar em instantes."); await atualizar(); }
      else setConf(r);
    } catch { avisar(SEM_REDE, true); } finally { setOcupado(false); }
  }
  const achado = new Map((conf?.linhas ?? []).map((x) => [x.n, x]));
  return (
    <section className="of-cx inv-folha" data-teste="inv-folha">
      <h2>Lançar contagem feita em papel</h2>
      <p>Escreva a posição em uma linha e, embaixo, o código e a quantidade de cada peça. Posição sem nada: &quot;LOC 28 vazia&quot;. Também dá para colar uma planilha com posição, código e quantidade.</p>
      <label>Dia em que foi contada <input type="date" value={dia} max={hoje()} onChange={(e) => { setDia(e.target.value); mudou(); }} data-teste="folha-dia" /></label>
      <textarea value={texto} onChange={(e) => { setTexto(e.target.value); mudou(); }} aria-label="Contagem da folha" placeholder={"LOC 25\n1607000D4Y 13\nLOC 28 vazia"} spellCheck={false} data-teste="folha-texto" />
      {folha.posicoes.length > 0 && <>
        <p className="of-s">Marque só as posições contadas por inteiro. Nelas, a peça cadastrada que não está na folha vira zero.</p>
        <div className="of-acoes">{folha.posicoes.filter((p) => tipo.get(p.id) === "posicao").map((p) => <label key={p.id} className="inv-caixa"><input type="checkbox" checked={!parciais.has(p.id)} onChange={(e) => { const s = new Set(parciais); if (e.target.checked) s.delete(p.id); else s.add(p.id); setParciais(s); mudou(); }} data-teste={`folha-inteira-${p.l}`} /> {p.l}</label>)}</div>
      </>}
      {folha.linhas.length > 0 && <ul className="of-lista" data-teste="folha-linhas">{folha.linhas.map((l) => { const a = achado.get(l.n), ruim = l.erro ?? (a?.problema ? PROBLEMA_FOLHA[a.problema] ?? "confira esta linha" : ""); return (
        <li key={l.n}><span>{l.erro ? <b>{l.texto}</b> : <><b>{l.l}: {a?.sku ?? l.codigo} = {textoQtd(l.qtd)}</b> {a?.nome}</>}{a?.casa && a.casa !== l.l && !ruim && <small>O lugar dela no Bling é {a.casa}</small>}{ruim && <small className="inv-ruim">Linha {l.n}: {ruim}</small>}</span></li>); })}</ul>}
      {conf?.ok && <p className="of-o" role="status" data-teste="folha-certa">Tudo certo: {folha.linhas.length} linhas, {concluir.length} posições completas. Ainda não foi lançado.</p>}
      {(erros.length > 0 || !!conf?.problemas) && <p className="inv-ruim" role="status" data-teste="folha-problemas">{erros.length || conf?.problemas} linha(s) para corrigir. Nada foi lançado.</p>}
      <div className="of-acoes">{conf?.ok
        ? <button type="button" className="of-b ok" disabled={ocupado} onClick={() => void enviar(true)} data-teste="folha-lancar">Lançar a folha</button>
        : <button type="button" className="of-b p" disabled={ocupado || !dia || !folha.posicoes.length || erros.length > 0} onClick={() => void enviar(false)} data-teste="folha-conferir">{dia ? "Conferir com o cadastro" : "Escolha o dia para conferir"}</button>}</div>
    </section>
  );
}

function LinhaRecontar({ x, fila, gravar, avisar }: { x: DaFolha; fila: Fila; gravar: (pos: number, produto: number, qtd: number | null, versao: number) => void; avisar: Avisar }) {
  const [q, setQ] = useState(""), salvando = fila.has(chaveFila(x.pos, x.produto));
  return (
    <form className="inv-rec" data-teste="rec-item" onSubmit={(e) => { e.preventDefault(); const n = lerQuantidade(q); if (n == null) { avisar("Digite a quantidade que está na posição.", true); return; } gravar(x.pos, x.produto, n, x.versao); }}>
      <span><b>{x.l}</b>{x.local && x.local !== x.l && ` (${x.local})`}: <b>{x.sku}</b> <small>{x.nome}</small></span>
      <input className="inv-qtd" inputMode="decimal" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Quantidade de ${x.sku} em ${x.l}`} disabled={salvando} />
      <button className="of-b p" disabled={salvando || !q.trim()}>{salvando ? "Salvando…" : "Salvar"}</button>
    </form>
  );
}

/** Peças da folha que não bateram. Não mostra quanto estava na folha nem no Bling, para a recontagem ser de verdade. */
export function Recontar({ lista, faltaLer, ...resto }: { lista: DaFolha[]; faltaLer: number; fila: Fila; gravar: (pos: number, produto: number, qtd: number | null, versao: number) => void; avisar: Avisar }) {
  return (
    <section className="of-cx" data-teste="inv-recontar">
      <h2>Contar de novo</h2>
      <p>Estas peças da folha de papel não bateram com o Bling e as sacolas. Conte de novo e salve: vale a nova contagem.{faltaLer > 0 && " Ainda estamos lendo o Bling, e a lista pode crescer."}</p>
      {lista.length ? lista.map((x) => <LinhaRecontar key={`${x.pos}|${x.produto}|${x.versao}`} x={x} {...resto} />) : <p className="of-o">Nada para recontar agora.</p>}
    </section>
  );
}
