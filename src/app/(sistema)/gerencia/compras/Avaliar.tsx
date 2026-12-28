"use client";

import { useState } from "react";
import { reais } from "@/lib/compras";
import {
  depoisDoPrazo, faltaDaPeca, faltaReceber, ficaCompleta, marcacaoInicial, margemDaOs, MARGEM_MINIMA, partesDaOs, pct, pecasFaltando, porFornecedor, resumir, vencimento, type Caixa, type OsAvaliada, type ParteAvaliada, type PecaAvaliada,
} from "@/lib/aprovacao";
import { decidirCompra } from "../../pcp/compra/acoes";
import { useAcao } from "../../pcp/ui";
import type { ParaAprovar } from "./dados";

const n = (q: number) => String(q).replace(".", ",");
const Margem = ({ v }: { v: number | null }) => v == null ? <>–</> : <b className={v < MARGEM_MINIMA ? "of-r" : "of-o"}>{v}%</b>;

const RECUSADA = "Compra recusada. Não peça nada; os preços ficam guardados.";

/** O gestor avalia OS por OS, peça por peça, e aprova só o que marcar. */
export function Avaliar({ d }: { d: ParaAprovar }) {
  const { rodar, ocupado, balao } = useAcao();
  const [sim, setSim] = useState<Set<number>>(() => new Set(marcacaoInicial(d.os, d.estoque)));
  const [ver, setVer] = useState<number | null>(d.os[0]?.id ?? null), [motivo, setMotivo] = useState<string | null>(null), [visao, setVisao] = useState<"os" | "fornecedor">("os"), [recusando, setRecusando] = useState(false);
  const c = resumir(d.os, d.estoque, sim), cx = porFornecedor(d.os, d.estoque, sim, d.condicoes), aberta = d.os.find((o) => o.id === ver) ?? null;
  const trocar = (ids: number[], marca: boolean) => setSim((x) => { const y = new Set(x); for (const i of ids) if (marca) y.add(i); else y.delete(i); return y; });
  const numeros: [string, string, string][] = [
    ["Compra agora", reais(cx.pecas + cx.buscas), `${reais(cx.pecas)} em peças, ${reais(cx.buscas)} em buscas${c.estoque ? `; inclui ${reais(c.estoque)} de estoque` : ""}`],
    ["Sai do caixa hoje", reais(cx.hoje), cx.semCondicao ? `falta a condição de ${reais(cx.semCondicao)}` : "à vista e buscas"],
    ["Vence depois", reais(cx.depois), "boletos e faturados"],
    ["OS completas", `${c.completas} de ${c.os}`, !c.completas ? "nenhuma com o que está marcado" : c.tarde ? `${c.tarde} depois do prazo` : "todas no prazo"],
    ["A receber delas", reais(c.aReceber), "o que os clientes ainda devem"],
  ];
  return (
    <div data-teste="aprovacao">
      <h1>Compra {d.lote}{d.urgente && <span className="of-tg r">urgente</span>}</h1>
      <p className="of-s">{d.quem ? `${d.quem} enviou` : "Enviada"}{d.enviado && ` em ${d.enviado}`}, já com preço.{d.decidaAte && <b> Decida até {d.decidaAte} para não atrasar a OS mais apertada.</b>}</p>
      {d.porque && <p className="of-av v" data-teste="porque-voltou"><b>Esta compra voltou.</b> {d.porque}</p>}
      {d.semCusto && <p className="of-av v">Não consegui ler os custos no Bling agora: a margem das OS com peça do estoque não aparece.</p>}
      <div className="of-cx av-nums">{numeros.map(([a, b, x]) => <div key={a}><span>{a}</span><b>{b}</b><small>{x}</small></div>)}</div>
      <div className="of-entre av-visao"><p className="of-s">Margem das peças: <b>{c.margem == null ? "–" : `${c.margem}%`}</b>. Faturamento das completas: <b>{reais(c.faturamento)}</b>.{c.incompletas > 0 && <> Em OS que continua incompleta: <b className="of-r">{reais(c.incompletas)}</b>.</>}</p>
        <span className="of-acoes" role="group" aria-label="Ver a compra">{(["os", "fornecedor"] as const).map((v) => <button key={v} type="button" className={`of-b${visao === v ? " p" : ""}`} aria-pressed={visao === v} onClick={() => setVisao(v)} data-teste={`visao-${v}`}>{v === "os" ? "Por OS" : "Por fornecedor"}</button>)}</span></div>
      {visao === "fornecedor" ? <Fornecedores cx={cx} agora={d.agora} /> : <div className="av-duas">
        <div className="of-cx av-lista">
          <div className="av-li ct"><span /><span>OS, toque para analisar</span><span className="n">Compra</span><span className="n">Margem</span><span className="n">Terá peças</span></div>
          {d.os.map((o) => {
            const l = partesDaOs(o), on = l.filter((x) => sim.has(x.id)), falta = pecasFaltando(o, sim), nunca = pecasFaltando(o, new Set(l.map((x) => x.id)));
            return (
              <div key={o.id} className={`av-li${ver === o.id ? " on" : ""}`} data-teste={`avaliar-${o.n}`}>
                <label><input type="checkbox" checked={on.length === l.length} ref={(e) => { if (e) e.indeterminate = on.length > 0 && on.length < l.length; }} onChange={(e) => trocar(l.map((x) => x.id), e.target.checked)} aria-label={`Comprar para a OS ${o.n}`} data-teste={`aprovar-os-${o.n}`} /></label>
                <button type="button" className="os" onClick={() => setVer(ver === o.id ? null : o.id)} aria-expanded={ver === o.id}><b>OS {o.n}</b><small>{o.maq}</small><small>{o.saida}</small></button>
                <span className="n" data-l="Compra"><b>{reais((on.length ? on : l).reduce((s, x) => s + x.qtd * x.preco, 0))}</b></span>
                <span className="n" data-l="Margem"><Margem v={margemDaOs(o, sim.size && on.length ? sim : new Set(l.map((x) => x.id)))?.pct ?? null} /></span>
                <span className="n" data-l="Terá peças"><b>{o.pecas.length - falta.length} de {o.pecas.length}</b></span>
                <div className="av-din"><span>Valor da OS <b>{o.total == null ? "–" : reais(o.total)}</b></span><span>Já recebido <b>{reais(o.recebido)}</b></span><span>Falta receber <b>{o.total == null ? "–" : reais(faltaReceber(o))}</b></span>{o.conferir && <span className="of-tg a">conferir o pagamento</span>}</div>
                <div className="st">
                  {!on.length ? <span className="of-tg">fica pendente</span> : falta.length ? <span className="of-tg r">vai faltar {falta.map((p) => p.nome.toLowerCase()).join(", ")}</span>
                    : depoisDoPrazo(o, sim) ? <span className="of-tg a">completa, mas depois do prazo</span> : <span className="of-tg o">fica completa no prazo</span>}
                  {!on.length && nunca.length > 0 && <span className="of-tg r">falta {nunca.map((p) => p.nome.toLowerCase()).join(", ")}, sem fornecedor</span>}
                  {o.recusada && <span className="of-tg a">você não aprovou antes</span>}
                </div>
                {ver === o.id && <div className="av-dentro"><Detalhe o={o} d={d} sim={sim} trocar={trocar} /></div>}
              </div>
            );
          })}
          {d.estoque.length > 0 && <div className="av-est"><h3>Para o estoque</h3>{d.estoque.map((e) => <label key={e.id} className="of-entre"><span><input type="checkbox" checked={sim.has(e.id)} onChange={(x) => trocar([e.id], x.target.checked)} /> <b>{e.codigo}</b> {e.nome}, {n(e.qtd)} un. da {e.fornecedor}</span><b>{reais(e.qtd * e.preco)}</b></label>)}</div>}
        </div>
        <div className="of-cx av-lado">{aberta ? <Detalhe o={aberta} d={d} sim={sim} trocar={trocar} /> : <p className="of-s">Toque em uma OS para ver peça por peça.</p>}</div>
      </div>}
      {motivo != null && <div className="of-cx" data-teste="motivo"><label htmlFor="av-motivo"><b>O que o Henrique deve rever?</b> <small>opcional</small></label>
        <textarea id="av-motivo" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: pedir desconto no estator" />
        <div className="of-acoes"><button type="button" className="of-b p" disabled={ocupado} onClick={() => rodar(() => decidirCompra(d.lote, "devolver", motivo))} data-teste="confirmar-devolver">Devolver a compra</button><button type="button" className="of-b" onClick={() => setMotivo(null)}>Cancelar</button></div></div>}
      <div className="av-barra"><p><b>{sim.size ? reais(cx.pecas + cx.buscas) : "Escolha uma peça"}</b><small>{!sim.size ? "" : c.passaEstoque ? "O estoque passa de 10% das OS. É só um aviso." : `${c.completas} de ${c.os} OS completas. O que não marcar guarda o preço e volta quando a OS puder ficar completa.`}</small></p>
        <button type="button" className="of-b" disabled={ocupado || motivo != null} onClick={() => { if (recusando) rodar(() => decidirCompra(d.lote, "devolver", RECUSADA)); else setRecusando(true); }} onBlur={() => setRecusando(false)} data-teste="recusar">{recusando ? "Confirmar a recusa" : "Recusar"}</button>
        <button type="button" className="of-b" disabled={ocupado || motivo != null} onClick={() => setMotivo("")} data-teste="devolver">Pedir revisão</button>
        <button type="button" className="of-b ok" disabled={ocupado || !sim.size} onClick={() => rodar(() => decidirCompra(d.lote, [...sim]))} data-teste="aprovar">Aprovar</button></div>
      {balao}
    </div>
  );
}

function Detalhe({ o, d, sim, trocar }: { o: OsAvaliada; d: ParaAprovar; sim: ReadonlySet<number>; trocar: (ids: number[], marca: boolean) => void }) {
  const m = margemDaOs(o, sim), falta = pecasFaltando(o, new Set(partesDaOs(o).map((x) => x.id)));
  const linha = (k: string, p: PecaAvaliada, q: number, custo: number | null, texto: React.ReactNode, x?: ParteAvaliada) => (
    <div key={k} className={`av-pc${x && !sim.has(x.id) ? " off" : ""}`}>
      {x ? <label><input type="checkbox" checked={sim.has(x.id)} onChange={(e) => trocar([x.id], e.target.checked)} aria-label={`Comprar ${p.nome} da ${x.fornecedor}`} data-teste={`peca-${p.codigo}-${x.fornecedor}`} /></label> : <span />}
      <span className="q"><b>{p.nome}</b>{q !== 1 && ` × ${n(q)}`}<small>{p.codigo}</small>{texto}</span>
      <span className="n" data-l="Custo">{custo == null ? "–" : reais(custo * q)}</span><span className="n" data-l="Venda">{p.venda ? reais(p.venda * q) : "–"}</span><span className="n" data-l="Margem"><Margem v={custo == null ? null : pct(custo, p.venda)} /></span>
    </div>
  );
  return (
    <div data-teste="detalhe-os">
      <h2>OS {o.n}</h2><p className="of-s">{o.maq}, {o.saida}</p>
      <div className="av-pc ct"><span /><span>Peça</span><span className="n">Custo</span><span className="n">Venda</span><span className="n">Margem</span></div>
      {o.pecas.flatMap((p) => {
        const resto = faltaDaPeca(p, new Set(p.partes.map((x) => x.id)));
        return [
          ...(p.tem > 0 ? [linha(`${p.chave}-t`, p, Math.min(p.tem, p.qtd), p.custo, <small>já na sacola ou comprada</small>)] : []),
          ...p.partes.map((x) => linha(`${p.chave}-${x.id}`, p, x.qtd, x.preco, <><small className={x.tarde ? "of-r" : undefined}>{x.fornecedor}, {x.chega}{x.tarde && ", depois do prazo"}</small>{x.ultima != null && <small>última compra {reais(x.ultima)}{x.preco > x.ultima && `, subiu ${Math.round((x.preco / x.ultima - 1) * 100)}%`}</small>}</>, x)),
          ...(resto > 0 ? [linha(`${p.chave}-f`, p, resto, null, <small className="of-r">sem fornecedor</small>)] : []),
        ];
      })}
      <p className="av-som"><span>Todas as peças da OS<br /><small>{m ? `lucro bruto de ${reais(m.lucro)}` : ficaCompleta(o, sim) ? "falta a venda ou o custo de uma peça no Bling" : "aparece quando a OS ficar completa"}</small></span><Margem v={m?.pct ?? null} /></p>
      {falta.length > 0 && <p className="av-nota">Ainda não há fornecedor para tudo o que falta de {falta.map((p) => p.nome.toLowerCase()).join(", ")}. Comprar o resto agora deixa {reais(partesDaOs(o).reduce((s, x) => s + x.qtd * x.preco, 0))} parados.</p>}
      {o.avisos.map((a) => <p key={a} className="av-nota">{a}</p>)}
      {(d.cotacoes[o.id] ?? []).length > 0 && <details><summary>Ver as cotações</summary>{d.cotacoes[o.id].map((c) => <p key={c.codigo}><b>{c.nome}.</b> {c.precos.map((p) => `${p.fornecedor}: ${p.texto}`).join(". ")}.</p>)}</details>}
    </div>
  );
}

/** A mesma compra vista por fornecedor: o que pede, quanto custa com a busca, como paga e quando vence. */
function Fornecedores({ cx, agora }: { cx: Caixa; agora: number }) {
  if (!cx.fornecedores.length) return <div className="of-cx"><p className="of-s">Nada marcado para comprar.</p></div>;
  return (
    <div className="av-forn">{cx.fornecedores.map((f) => (
      <div key={f.fornecedor} className="of-cx" data-teste={`fornecedor-${f.fornecedor}`}><h2>{f.fornecedor}</h2>
        <ul>{f.itens.map((i) => <li key={i.codigo}><span>{n(i.qtd)} × {i.nome}<small>{i.codigo}, {i.os.join(", ")}</small></span><b>{reais(i.valor)}</b></li>)}
          {f.busca > 0 && <li><span>Busca</span><b>{reais(f.busca)}</b></li>}<li><b>Total</b><b>{reais(f.pecas + f.busca)}</b></li></ul>
        {f.dias == null ? <p className="of-am">Condição de pagamento não informada. Preencha no fim desta página.</p> : <p>{f.condicao || (f.dias ? "A prazo" : "À vista")}, vence {f.dias ? vencimento(f.dias, agora) : "hoje"}</p>}
        <p className={f.tarde ? "of-r" : "of-s"}>Entrega: {f.chega.join(", ")}{f.tarde && ", parte depois do prazo"}</p></div>
    ))}</div>
  );
}
