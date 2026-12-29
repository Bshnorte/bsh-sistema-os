"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { diaMes, GRUPOS, lerQuantidade, nomeGrupo, ordenarItens, textoQtd, type Contagem as Cont, type Item, type Painel, type Posicao } from "@/lib/inventario";
import PecaInventariada from "@/componentes/PecaInventariada";
import { Janela } from "../pcp/ui";
import { chaveFila, dataHora, ler, mandarSeguro, SEM_REDE, type Fila } from "./ajuda";
import { Devolver } from "./Devolver";
import { Historico } from "./Acompanhar";
import type { Avisar } from "./Inventario";

const POR_VEZ = 100;
type Gravar = (pos: number, produto: number, qtd: number | null, versao: number) => void;
const marca = (p: Posicao) => (p.s === "concluida" ? "✓ " : p.s === "em_contagem" ? "… " : "");

export function Contagem({ painel, pos, abrir, fila, gravar, ouvinteRef, atualizar, avisar }: {
  painel: Painel; pos: Posicao; abrir: (id: number) => void; fila: Fila; gravar: Gravar;
  ouvinteRef: RefObject<(pos: number, produto: number, c: Cont) => void>; atualizar: () => Promise<void>; avisar: Avisar;
}) {
  const aberta = painel.sessao.status === "aberta", lista = painel.posicoes, i = lista.findIndex((p) => p.id === pos.id);
  const [dados, setDados] = useState<{ id: number; versao: number; itens: Item[] } | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [filtro, setFiltro] = useState(""), [soPendentes, setSoPendentes] = useState(false), [quantos, setQuantos] = useState(POR_VEZ);
  const [janela, setJanela] = useState<{ tipo: "devolver" | "historico"; item: Item } | { tipo: "concluir" | "reabrir" | "historico-pos" } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const vez = useRef(0), folha = painel.folhas?.find((f) => f.pos.includes(pos.id));

  const carregar = useCallback(async () => {
    const minha = ++vez.current;
    try {
      const r = await ler<{ id: number; versao: number; itens: Item[] }>({ ver: "posicao", pos: pos.id });
      if (minha === vez.current) { setDados(r); setFalhou(false); }
    } catch { if (minha === vez.current) setFalhou(true); }
  }, [pos.id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- trocou de posição: a lista anterior não serve
    setDados((d) => (d?.id === pos.id ? d : null)); setFiltro(""); setSoPendentes(false); setQuantos(POR_VEZ); void carregar();
  }, [carregar, pos.id]);
  // Outra pessoa mexeu nesta posição: a versão do banco passou da que esta tela conhece.
  const minhaVersao = dados?.id === pos.id ? dados.versao : null, gravando = [...fila.keys()].some((k) => k.startsWith(`${pos.id}|`));
  // eslint-disable-next-line react-hooks/set-state-in-effect -- só quando o banco mudou
  useEffect(() => { if (minhaVersao != null && pos.v > minhaVersao && !gravando) void carregar(); }, [pos.v, minhaVersao, gravando, carregar]);
  useEffect(() => {
    ouvinteRef.current = (p, produto, c) => setDados((d) => (d && d.id === p ? { ...d, versao: c.qtd == null ? d.versao : d.versao + 1, itens: d.itens.map((x) => (x.id === produto ? { ...x, cont: c, devolvidas: c.qtd == null ? x.devolvidas : null } : x)) } : d));
  }, [ouvinteRef]);

  const itens = useMemo(() => (dados?.id === pos.id ? ordenarItens(dados.itens, pos.t === "sem_local") : []), [dados, pos.id, pos.t]);
  const qtdDe = (x: Item) => { const f = fila.get(chaveFila(pos.id, x.id)); return f ? f.qtd : x.cont.qtd; };
  const daqui = (x: Item) => x.pos === pos.id || x.esperado != null || x.cont.qtd != null || x.devolvidas != null || fila.has(chaveFila(pos.id, x.id));
  const contaveis = itens.filter(daqui), pendentes = contaveis.filter((x) => qtdDe(x) == null);
  const f = filtro.trim().toLowerCase();
  const visiveis = contaveis.filter((x) => (!soPendentes || qtdDe(x) == null) && (!f || `${x.sku} ${x.nome} ${x.local}`.toLowerCase().includes(f) || x.sku.toLowerCase().replace(/[^a-z0-9]/g, "").includes(f.replace(/[^a-z0-9]/g, "") || "\0")));
  const saiu = itens.filter((x) => !daqui(x) && x.saiu);
  const grupos = GRUPOS.filter((g) => lista.some((p) => p.g === g)), doGrupo = lista.filter((p) => p.g === pos.g);
  const proxima = lista.slice(i + 1).find((p) => p.s !== "concluida") ?? lista.find((p) => p.s !== "concluida" && p.id !== pos.id);

  const fazer = async (acao: "concluir" | "reabrir") => {
    setOcupado(true);
    try {
      const r = await mandarSeguro({ acao, pos: pos.id });
      if (r.erro) { avisar(r.erro, true); await carregar(); }
      else if (acao === "concluir") { avisar(`${pos.l} concluída${r.zeros ? `, ${r.zeros} item(ns) com zero` : ""}.`); setJanela(null); await atualizar(); if (proxima) { abrir(proxima.id); window.scrollTo({ top: 0 }); } else await carregar(); }
      else { avisar(`${pos.l} reaberta.`); setJanela(null); await atualizar(); await carregar(); }
    } catch { avisar(SEM_REDE, true); } finally { setOcupado(false); }
  };
  const irPara = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const campos = [...document.querySelectorAll<HTMLInputElement>(".inv-lista input.inv-qtd")], k = campos.indexOf(e.target as HTMLInputElement);
    (campos[k + 1] ?? (e.target as HTMLInputElement)).focus(); if (!campos[k + 1]) (e.target as HTMLInputElement).blur();
  };

  return (
    <>
      <Busca painel={painel} pos={pos} aberta={aberta} abrir={abrir} achei={(item) => setJanela({ tipo: "devolver", item })} />
      <section className="of-cx inv-nav">
        <label>Grupo<select value={pos.g} onChange={(e) => { const l = lista.filter((p) => p.g === e.target.value); abrir((l.find((p) => p.s !== "concluida") ?? l[0]).id); }} data-teste="inv-grupo">{grupos.map((g) => <option key={g} value={g}>{nomeGrupo(g)}</option>)}</select></label>
        <label>Posição<select value={pos.id} onChange={(e) => abrir(Number(e.target.value))} data-teste="inv-posicao">{doGrupo.map((p) => <option key={p.id} value={p.id}>{marca(p)}{p.l}{p.os && p.t === "sacola" ? ` · OS ${p.os}` : ""} ({p.n})</option>)}</select></label>
        <div className="inv-setas"><button type="button" className="of-b" disabled={i <= 0} onClick={() => abrir(lista[i - 1].id)} data-teste="inv-anterior">‹ Anterior</button><button type="button" className="of-b" disabled={i >= lista.length - 1} onClick={() => abrir(lista[i + 1].id)} data-teste="inv-proxima">Próxima ›</button></div>
      </section>

      <section className="of-cx inv-pos" data-teste="inv-posicao-atual" data-status={pos.s}>
        <header className="of-entre">
          <h2>{pos.t === "sacola" ? "SACOLA" : "POSIÇÃO"}: {pos.l}{pos.os && pos.t === "sacola" && <small> da OS {pos.os}</small>}</h2>
          <span className={`of-tg ${pos.s === "concluida" ? "o" : pos.s === "em_contagem" ? "a" : ""}`}>{pos.s === "concluida" ? (folha ? `Contada na folha${folha.contador ? ` por ${folha.contador}` : ""}, ${diaMes(folha.dia)}` : `Concluída por ${pos.por}, ${dataHora(pos.em)}`) : pos.s === "em_contagem" ? `Em contagem, ${pos.por}` : "Pendente"}</span>
        </header>
        {pos.t === "sem_local" && <p className="of-am">Estes produtos não têm no Bling um endereço que exista na loja. Conte cada um na posição em que ele aparecer, pela busca acima. Esta lista fecha por último.</p>}
        {pos.s === "concluida" && aberta && <p className="of-s">Posição concluída. Mudar uma quantidade aqui é uma correção e fica no histórico.</p>}
        {falhou && <p className="of-r">Não consegui ler esta posição. <button type="button" className="of-ln" onClick={() => void carregar()}>Tentar de novo</button></p>}
        {!dados || dados.id !== pos.id ? !falhou && <p className="of-s">Abrindo…</p> : !contaveis.length ? (
          <p data-teste="inv-vazia">Nenhum produto cadastrado aqui. {aberta && pos.s !== "concluida" && "Se a posição estiver mesmo vazia, é só concluir. Se houver peça, procure por ela na busca acima."}</p>
        ) : (
          <>
            {contaveis.length > 12 && <div className="of-acoes"><input type="search" placeholder="Filtrar nesta posição" aria-label="Filtrar nesta posição" value={filtro} onChange={(e) => setFiltro(e.target.value)} /><label className="inv-caixa"><input type="checkbox" checked={soPendentes} onChange={(e) => setSoPendentes(e.target.checked)} /> Só o que falta contar</label></div>}
            <div className="inv-lista" role="table" aria-label={`Produtos da posição ${pos.l}`} onKeyDown={irPara}>
              <div className="inv-l inv-cab" role="row"><span role="columnheader">SKU</span><span role="columnheader">Descrição</span><span role="columnheader">Bling</span><span role="columnheader">{pos.t === "sacola" ? "Esperado" : "Sacolas"}</span><span role="columnheader">Contado</span><span role="columnheader" aria-label="Ações" /></div>
              {visiveis.slice(0, quantos).map((x) => <Linha key={x.id} item={x} pos={pos} aberta={aberta} naFila={fila.get(chaveFila(pos.id, x.id))} gravar={gravar} avisar={avisar} devolver={() => setJanela({ tipo: "devolver", item: x })} historico={() => setJanela({ tipo: "historico", item: x })} />)}
            </div>
            {!visiveis.length && <p className="of-s">Nada com esse filtro.</p>}
            {visiveis.length > quantos && <button type="button" className="of-b" onClick={() => setQuantos((q) => q + POR_VEZ)}>Mostrar mais ({visiveis.length - quantos})</button>}
          </>
        )}
        {saiu.length > 0 && <p className="of-s" data-teste="inv-saiu">Devolvido daqui para o lugar certo: {saiu.map((x) => `${x.sku} (${textoQtd(x.saiu)})`).join(", ")}.</p>}
        <div className="inv-fim">
          <button type="button" className="of-b" onClick={() => setJanela({ tipo: "historico-pos" })}>Histórico da posição</button>
          {aberta && (pos.s === "concluida" ? <><button type="button" className="of-b" onClick={() => setJanela({ tipo: "reabrir" })} data-teste="inv-reabrir">Reabrir</button>{proxima && <button type="button" className="of-b p" onClick={() => abrir(proxima.id)}>Ir para {proxima.l}</button>}</>
            : <button type="button" className="of-b ok inv-concluir" disabled={!dados || dados.id !== pos.id} onClick={() => setJanela({ tipo: "concluir" })} data-teste="inv-concluir">Concluir {pos.l}</button>)}
        </div>
      </section>

      {janela?.tipo === "devolver" && <Devolver item={janela.item} pos={pos} painel={painel} fechar={() => setJanela(null)} avisar={avisar} feito={async () => { setJanela(null); await atualizar(); await carregar(); }} />}
      {janela?.tipo === "historico" && <Janela titulo={`Histórico de ${janela.item.sku}`} fechar={() => setJanela(null)}><Historico sessao={painel.sessao.id} produto={janela.item.id} /></Janela>}
      {janela?.tipo === "historico-pos" && <Janela titulo={`Histórico de ${pos.l}`} fechar={() => setJanela(null)}><Historico sessao={painel.sessao.id} pos={pos.id} /></Janela>}
      {janela?.tipo === "reabrir" && <Janela titulo={`Reabrir ${pos.l}?`} fechar={() => setJanela(null)}><p>Os zeros postos pelo sistema voltam a pendente. O que alguém contou continua.</p><div className="of-acoes"><button type="button" className="of-b p" disabled={ocupado} onClick={() => void fazer("reabrir")} data-teste="inv-reabrir-sim">Reabrir</button><button type="button" className="of-b" onClick={() => setJanela(null)}>Voltar</button></div></Janela>}
      {janela?.tipo === "concluir" && (
        <Janela titulo={`Concluir ${pos.l}?`} fechar={() => setJanela(null)}>
          {pendentes.length ? <><p data-teste="inv-zerar"><b>{pendentes.length} {pendentes.length === 1 ? "produto não foi contado" : "produtos não foram contados"}</b> e {pendentes.length === 1 ? "vai" : "vão"} ficar com quantidade <b>zero</b>.</p>
            <ul className="inv-zeros">{[...pendentes].sort((a, b) => Number(!(a.bling || a.esperado)) - Number(!(b.bling || b.esperado))).slice(0, 40).map((x) => <li key={x.id}><b>{x.sku || "sem código"}</b> {x.nome} {x.bling || x.esperado ? <span className="of-tg a">{x.esperado ? `esperado ${textoQtd(x.esperado)}` : `Bling ${textoQtd(x.bling)}`}</span> : null}</li>)}{pendentes.length > 40 && <li>e mais {pendentes.length - 40}</li>}</ul></>
            : <p>{contaveis.length ? "Todos os produtos foram contados." : "A posição fica registrada como vazia."}</p>}
          <div className="of-acoes"><button type="button" className="of-b ok" disabled={ocupado || gravando} onClick={() => void fazer("concluir")} data-teste="inv-concluir-sim">{gravando ? "Salvando as contagens…" : "Concluir posição"}</button><button type="button" className="of-b" onClick={() => setJanela(null)}>Voltar e contar</button></div>
        </Janela>
      )}
    </>
  );
}

function Linha({ item: x, pos, aberta, naFila, gravar, avisar, devolver, historico }: { item: Item; pos: Posicao; aberta: boolean; naFila?: { qtd: number | null; estado: string }; gravar: Gravar; avisar: Avisar; devolver: () => void; historico: () => void }) {
  const valor = naFila ? naFila.qtd : x.cont.qtd;
  // Enquanto a pessoa digita, vale o que está no campo; fora disso, vale o banco.
  const [texto, setTexto] = useState<string | null>(null);
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noCampo = texto ?? (valor == null ? "" : String(valor).replace(".", ","));
  const salvar = (t: string, sair: boolean) => {
    if (relogio.current) clearTimeout(relogio.current);
    const q = lerQuantidade(t);
    if (q === undefined) { if (sair) { avisar("Quantidade só com números, como 3 ou 2,5.", true); setTexto(null); } return; }
    if (q === null && pos.s === "concluida") { if (sair) setTexto(null); return; }
    if (sair) setTexto(null);
    if (q !== valor || (q === 0 && x.cont.auto && !naFila && sair && texto !== null)) gravar(pos.id, x.id, q, x.cont.versao);
  };
  const mudar = (t: string, espera: number) => { setTexto(t); if (relogio.current) clearTimeout(relogio.current); relogio.current = setTimeout(() => salvar(t, espera < 1000), espera); };
  const ultimo = useRef({ texto, salvar });
  useEffect(() => { ultimo.current = { texto, salvar }; });
  // Trocou de posição com o campo aberto: não perde o que foi digitado.
  useEffect(() => () => { const u = ultimo.current; if (u.texto !== null) u.salvar(u.texto, false); }, []);
  const somar = (n: number) => mudar(String(Math.max(0, (lerQuantidade(noCampo) ?? 0) + n)).replace(".", ","), 700);
  const casaOutra = x.pos !== pos.id && x.esperado == null;
  return (
    <div className={`inv-l${valor == null ? " pend" : ""}`} role="row" data-teste="inv-item" data-sku={x.sku}>
      <b className="inv-sku" role="cell">{x.sku || "sem código"}</b>
      <span className="inv-nome" role="cell">{x.nome}
        {x.local && x.local !== pos.l && !casaOutra && <small>{x.local}</small>}
        {casaOutra && <small className="of-am">{x.casa ? `Endereço no Bling: ${x.casa}` : "Sem cadastro no Bling"}</small>}
        {x.devolvidas ? <small className="of-am">{textoQtd(x.devolvidas)} devolvida(s) para cá: conte junto</small> : null}
        {x.cls === "duvidoso" && <small className="of-am">Classificação a validar</small>}
        {x.outros.length > 0 && <small>Também em {x.outros.map((o) => `${o.l} (${textoQtd(o.q)})`).join(", ")}</small>}
      </span>
      <span className="inv-n" role="cell" data-rotulo="Bling">{x.bling == null ? "?" : textoQtd(x.bling)}</span>
      <span className="inv-n" role="cell" data-rotulo={pos.t === "sacola" ? "Esperado" : "Sacolas"}>{pos.t === "sacola" ? textoQtd(x.esperado ?? 0) : textoQtd(x.sacolas.reduce((s, y) => s + y.q, 0))}{pos.t !== "sacola" && x.sacolas.length > 0 && <small>{x.sacolas.map((y) => y.s).join(" ")}</small>}</span>
      <span className="inv-c" role="cell">
        <button type="button" className="of-b" disabled={!aberta} aria-label={`Menos um ${x.sku}`} onClick={() => somar(-1)}>−</button>
        <input className="inv-qtd" inputMode="decimal" autoComplete="off" placeholder="—" aria-label={`Contado de ${x.sku}`} disabled={!aberta} value={noCampo} onFocus={(e) => e.target.select()} onChange={(e) => mudar(e.target.value, 2500)} onBlur={() => texto !== null && salvar(texto, true)} />
        <button type="button" className="of-b" disabled={!aberta} aria-label={`Mais um ${x.sku}`} onClick={() => somar(1)}>+</button>
        <small className={naFila?.estado === "sem-rede" ? "of-r" : ""}>{naFila ? (naFila.estado === "sem-rede" ? "não salvo" : "salvando") : x.cont.qtd == null ? "pendente" : x.cont.auto ? "zero automático" : `salvo, ${x.cont.por}`}</small>
      </span>
      <span className="inv-a" role="cell">{aberta && <button type="button" className="of-ln" onClick={devolver} data-teste="inv-mover">Mudar de lugar</button>}<button type="button" className="of-ln" onClick={historico}>Histórico</button></span>
    </div>
  );
}

/** Um campo só: procura no inventário todo. O produto achado aqui pode voltar para a casa dele ou ser contado aqui. */
function Busca({ painel, pos, aberta, abrir, achei }: { painel: Painel; pos: Posicao; aberta: boolean; abrir: (id: number) => void; achei: (x: Item) => void }) {
  const [t, setT] = useState(""), [r, setR] = useState<{ t: string; l: Item[] } | null>(null), [erro, setErro] = useState(false);
  const sessao = painel.sessao.id;
  useEffect(() => {
    const q = t.trim();
    if (q.length < 2) return;
    let vale = true;
    const x = setTimeout(() => ler<Item[]>({ ver: "busca", sessao, pos: pos.id, q }).then((l) => { if (vale) { setR({ t: q, l }); setErro(false); } }).catch(() => vale && setErro(true)), 250);
    return () => { vale = false; clearTimeout(x); };
  }, [t, sessao, pos.id]);
  const mostra = t.trim().length >= 2;
  return (
    <section className="of-cx inv-busca">
      <label htmlFor="inv-busca">Buscar SKU ou descrição{aberta && <small>. Achou em {pos.l} uma peça de outro lugar? Procure por ela aqui.</small>}</label>
      <input id="inv-busca" type="search" autoComplete="off" value={t} onChange={(e) => setT(e.target.value)} data-teste="inv-busca" />
      {mostra && erro && <p className="of-r">Não consegui buscar agora.</p>}
      {mostra && !erro && (r?.t !== t.trim() ? <p className="of-s">Procurando…</p> : !r.l.length ? <p className="of-s">Nenhum produto com esse código ou nome na base deste inventário.</p> : (
        <ul className="of-lista" data-teste="inv-resultados">{r.l.map((x) => (
          <li key={x.id}><span><b>{x.sku || "sem código"}</b> {x.nome}<small>{x.casa ? `Endereço: ${x.casa}` : "Sem cadastro no Bling"}. Bling {textoQtd(x.bling)}{x.outros.length ? `. Contado em ${x.outros.map((o) => `${o.l} (${textoQtd(o.q)})`).join(", ")}` : ""}</small><PecaInventariada codigo={x.sku} /></span>
            <span className="of-acoes">{aberta && x.pos !== pos.id && <button type="button" className="of-b p" onClick={() => { achei(x); setT(""); }} data-teste="inv-achei">Achei em {pos.l}</button>}{x.pos && (x.pos !== pos.id ? <button type="button" className="of-b" onClick={() => { abrir(x.pos!); setT(""); }}>Abrir {x.casa}</button> : <span className="of-s">É daqui: está na lista abaixo</span>)}</span></li>))}</ul>
      ))}
    </section>
  );
}
