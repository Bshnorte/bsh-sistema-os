"use client";

import { useMemo, useRef, useState } from "react";
import { diaMes, lerFolha, PROBLEMA_FOLHA, textoQtd, type ConferenciaFolha, type Painel } from "@/lib/inventario";
import { dataHora, mandar, novaOperacao, SEM_REDE } from "./ajuda";
import type { Avisar } from "./Inventario";

const hoje = () => new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);

/** Contagem feita em papel: digita, confere com o cadastro e lança de uma vez. Nada é gravado com linha errada. */
export function Folha({ painel, avisar, atualizar }: { painel: Painel; avisar: Avisar; atualizar: () => Promise<void> }) {
  const [texto, setTexto] = useState(""), [dia, setDia] = useState(""), [contador, setContador] = useState(""), [parciais, setParciais] = useState<Set<number>>(new Set());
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
      const r = await mandar({ acao: "folha", op: op.current, sessao: painel.sessao.id, dia, contador, gravar, concluir, itens: folha.linhas.map(({ n, pos, codigo, qtd }) => ({ n, pos, codigo, qtd })) }, 90_000);
      if (r.erro) avisar(r.erro, true);
      else if (r.gravou || r.repetida) { setTexto(""); setParciais(new Set()); mudou(); avisar("Folha lançada. A diferença para o Bling aparece no relatório."); await atualizar(); }
      else setConf(r);
    } catch { avisar(SEM_REDE, true); } finally { setOcupado(false); }
  }
  const achado = new Map((conf?.linhas ?? []).map((x) => [x.n, x]));
  return (<>
    <section className="of-cx inv-folha" data-teste="inv-folha">
      <h2>Lançar contagem feita em papel</h2>
      <p>Escreva a posição em uma linha e, embaixo, o código e a quantidade de cada peça. Posição sem nada: &quot;LOC 28 vazia&quot;. Também dá para colar uma planilha com posição, código e quantidade.</p>
      <label>Dia em que foi contada <input type="date" value={dia} max={hoje()} onChange={(e) => { setDia(e.target.value); mudou(); }} data-teste="folha-dia" /></label>
      <label>Quem contou <input value={contador} maxLength={80} onChange={(e) => setContador(e.target.value)} placeholder="Nome" data-teste="folha-contador" /></label>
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
    <Lancadas painel={painel} avisar={avisar} atualizar={atualizar} />
  </>);
}

/** Folhas já lançadas e quem contou cada uma. O nome pode ser corrigido depois; a contagem não muda. */
function Lancadas({ painel, avisar, atualizar }: { painel: Painel; avisar: Avisar; atualizar: () => Promise<void> }) {
  const [nomes, setNomes] = useState<Record<string, string>>({}), [ocupado, setOcupado] = useState(false);
  async function salvar(lote: string, nome: string) {
    if (ocupado) return;
    setOcupado(true);
    try { const r = await mandar({ acao: "contador", sessao: painel.sessao.id, lote, nome }); if (r.erro) avisar(r.erro, true); else { avisar(`Contada por ${nome.trim()}.`); await atualizar(); } } catch { avisar(SEM_REDE, true); } finally { setOcupado(false); }
  }
  if (!painel.folhas?.length) return null;
  return (
    <section className="of-cx" data-teste="folhas-lancadas">
      <h2>Folhas já lançadas</h2>
      <ul className="of-lista">{painel.folhas.map((f) => { const n = nomes[f.lote] ?? f.contador ?? ""; return (
        <li key={f.lote}><span><b>Contada em {diaMes(f.dia)}{f.contador ? ` por ${f.contador}` : ""}</b><small>{f.pos.length} {f.pos.length === 1 ? "posição concluída" : "posições concluídas"}. Lançada por {f.por} em {dataHora(f.em)}.</small></span>
          <form className="of-acoes" onSubmit={(e) => { e.preventDefault(); void salvar(f.lote, n); }}><input value={n} maxLength={80} onChange={(e) => setNomes({ ...nomes, [f.lote]: e.target.value })} placeholder="Quem contou" aria-label={`Quem contou a folha de ${diaMes(f.dia)}`} data-teste="folha-nome" /><button className="of-b" disabled={ocupado || !n.trim() || n.trim() === f.contador} data-teste="folha-nome-salvar">Salvar nome</button></form></li>); })}</ul>
    </section>
  );
}
