"use client";

import { reais, type Atende, type Cotacao, type ItemCompra } from "@/lib/compras";
import type { LinhaVista } from "./Compra";
import "./tabela.css";

// Tabela única da compra (gestor, 26/12/2026): a OS, as peças dela, os fornecedores com preço e de quem comprar.
// Verde = dá para montar. Tudo por peça, sem resumo por fornecedor.

export type OsVista = Atende & { id: number; n: string; maq: string; saida: string; sacola: string[] };
const br = (n: number) => String(n).replace(".", ",");
const e = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l.at(-1)}`;

type Bloco = { os: OsVista | null; titulo: string; linhas: { l: LinhaVista; i: ItemCompra }[] };
/** Um bloco por OS, na ordem de saída; o estoque no fim. */
export function blocos(linhas: LinhaVista[], os: OsVista[]): Bloco[] {
  const todas = linhas.flatMap((l) => l.itens.map((i) => ({ l, i }))), ids = [...new Set([...os.map((o) => o.id), ...todas.map((x) => x.i.os)])];
  return ids.sort((a, b) => Number(a == null) - Number(b == null)).map((id) => {
    const o = os.find((x) => x.id === id) ?? null, minhas = todas.filter((x) => x.i.os === id);
    return { os: o, titulo: id == null ? "Estoque" : `OS ${o?.n ?? minhas[0]?.i.n ?? "?"}`, linhas: minhas };
  }).filter((b) => b.linhas.length);
}

function CabecaDaOs({ b, atrasa, espera }: { b: Bloco; atrasa: boolean; espera: boolean }) {
  const o = b.os;
  return (
    <th scope="rowgroup" rowSpan={b.linhas.length}><b className="tb-n">{b.titulo}</b>
      {o ? <><small>{o.maq}</small><span className="tb-sai">Saída prevista<b>{o.saida}</b></span>
        {o.tudo ? <span className={`of-tg ${atrasa ? "a" : "o"}`}>{atrasa ? "dá para montar, depois do prazo" : "dá para montar"}</span> : espera ? <span className="of-tg">esperando preço</span> : <span className="of-tg r">não dá para montar: falta {e(o.falta.map((c) => b.linhas.find((x) => x.i.codigo === c)?.l.nome.toLowerCase() ?? c))}</span>}
        {o.sacola.length > 0 && <small>já na sacola: {e(o.sacola.map((x) => x.toLowerCase()))}</small>}</> : <small>{b.titulo === "Estoque" ? "Reposição" : "Não está mais na oficina"}</small>}
    </th>
  );
}

export function TabelaDaCompra({ linhas, os, ocupado, escolher, retorno, corrigir, enviar, extras }: {
  linhas: LinhaVista[]; os: OsVista[]; ocupado: boolean; escolher: (l: LinhaVista, f: string) => void; retorno: (f: string) => void; corrigir: (l: LinhaVista) => void; enviar: (l: LinhaVista) => void;
  extras: (l: LinhaVista, i: ItemCompra) => React.ReactNode;
}) {
  return (
    <table className="tb" data-teste="tabela-compra">
      <thead><tr><th scope="col" className="tb-o">OS</th><th scope="col" className="tb-p">Peça</th><th scope="col">Fornecedores e preço</th><th scope="col" className="tb-c">Comprar de</th></tr></thead>
      {blocos(linhas, os).map((b) => {
        const atrasa = b.linhas.some(({ l, i }) => l.partes.some((p) => p.item === i.id && l.avisos[p.fornecedor]?.tarde.includes(i.n ?? "")));
        const espera = b.linhas.some(({ l, i }) => !i.hunterOs && l.cotacoes.some((c) => c.marcado && !c.respondido));
        return (
          <tbody key={b.titulo} className={b.os?.tudo ? "v" : undefined} data-teste={`bloco-${b.os?.n ?? "estoque"}`}>
            {b.linhas.map(({ l, i }, k) => {
              const minhas = l.partes.filter((p) => p.item === i.id), marcados = l.cotacoes.filter((c) => c.marcado), falta = l.sobras.find((x) => x.item === i.id)?.qtd ?? 0;
              const aPerguntar = marcados.filter((c) => !c.enviado && !c.respondido && c.fornecedor !== "Internet"), esperando = marcados.filter((c) => c.enviado && !c.respondido), quantasOs = new Set(l.itens.filter((x) => !x.hunterOs).map((x) => x.os)).size;
              return (
                <tr key={i.id} data-teste={`peca-${l.codigo}-${i.n ?? "estoque"}`}>
                  {k === 0 && <CabecaDaOs b={b} atrasa={atrasa} espera={espera} />}
                  <td className="tb-pe"><b>{br(i.qtd)} × {l.nome}</b><small>{l.codigo}{l.marca && `, ${l.marca}`}{l.codigo !== l.original && `, no lugar de ${l.original}`}</small>
                    {quantasOs > 1 && !i.hunterOs && <small>a mesma peça em {quantasOs} OS: pedir {br(l.qtd)}</small>}{extras(l, i)}</td>
                  <td><div className="tb-chs">{i.hunterOs ? <span className="tb-no">usada, reservada na OS {i.hunterN}</span> : marcados.map((c) => <Oferta key={c.fornecedor} c={c} l={l} i={i} q={minhas.find((p) => p.fornecedor === c.fornecedor)?.qtd ?? 0} ocupado={ocupado} escolher={escolher} retorno={retorno} />)}</div></td>
                  <td className="tb-co">
                    {i.hunterOs ? <b>Hunter, sem custo</b> : minhas.length > 0 ? <>{minhas.map((p) => <b key={p.fornecedor} className="tb-l">{(minhas.length > 1 || p.qtd !== 1 || falta > 0) && `${br(p.qtd)} × `}{p.fornecedor}</b>)}<b className="tb-l">{reais(minhas.reduce((s, p) => s + p.valor, 0))}</b></> : null}
                    {falta > 0 && <small data-teste={`falta-${l.codigo}`}>{l.ninguemTem ? "ninguém tem" : esperando.length ? `esperando ${e(esperando.map((c) => c.fornecedor))}` : aPerguntar.length ? `perguntar a ${e(aPerguntar.map((c) => c.fornecedor))}` : minhas.length ? `${falta === 1 ? "falta 1" : `faltam ${br(falta)}`}: fica para a próxima compra` : "fica para a próxima compra"}</small>}
                    {!i.hunterOs && l.motivo && <small>{l.motivo}</small>}
                    {!i.hunterOs && aPerguntar.length > 0 && <button type="button" className="of-b p" disabled={ocupado} onClick={() => enviar(l)} data-teste={`enviar-peca-${l.codigo}`}>Enviar esta peça</button>}
                    {!i.hunterOs && marcados.some((c) => c.respondido) && <button type="button" className="of-b" onClick={() => corrigir(l)} data-teste={`corrigir-${l.codigo}`}>Corrigir</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        );
      })}
    </table>
  );
}

function Oferta({ c, l, i, q, ocupado, escolher, retorno }: { c: Cotacao; l: LinhaVista; i: ItemCompra; q: number; ocupado: boolean; escolher: (l: LinhaVista, f: string) => void; retorno: (f: string) => void }) {
  if (!c.respondido) return <button type="button" className="tb-ch" onClick={() => retorno(c.fornecedor)} data-teste={`retorno-${c.fornecedor}`}><b>{c.fornecedor}</b><small>{c.enviado ? "esperando" : "a perguntar"}</small><em>colar resposta</em></button>;
  if (c.naoTem || c.preco == null) return <span className="tb-no"><b>{c.fornecedor}</b><small>não tem{c.antes?.preco != null && `, antes ${reais(c.antes.preco)}`}</small></span>;
  const a = l.avisos[c.fornecedor];
  return (
    <button type="button" className={`tb-ch${q > 0 ? " esc" : ""}`} aria-pressed={q > 0} disabled={ocupado} onClick={() => escolher(l, c.fornecedor)} data-teste={`oferta-${l.codigo}-${c.fornecedor}`}>
      <span className="tb-cq" aria-hidden>{q > 0 && "✓"}</span><b>{c.fornecedor}</b><b className="tb-l">{reais(c.preco)}{i.qtd > 1 && <span className="tb-cada"> cada</span>}</b><small>chega em {c.prazo}</small>
      {c.antes && <small>antes {c.antes.naoTem ? "não tinha" : reais(c.antes.preco ?? 0)}</small>}{a?.soTem != null && <em>só tem {br(a.soTem)}</em>}{i.n && a?.tarde.includes(i.n) && <em>depois do prazo</em>}
    </button>
  );
}

/** Depois da aprovação: a mesma tabela, só com o que falta pedir. */
export function TabelaDoPedido({ itens, os, pedir }: { itens: ItemCompra[]; os: OsVista[]; pedir: (ids: number[]) => void }) {
  const ids = [...new Set([...os.map((o) => o.id), ...itens.map((i) => i.os)])].filter((id) => itens.some((i) => i.os === id)).sort((a, b) => Number(a == null) - Number(b == null));
  return (
    <table className="tb p" data-teste="tabela-pedido">
      <thead><tr><th scope="col" className="tb-o">OS</th><th scope="col">Peça</th><th scope="col">Comprar de</th><th scope="col" className="tb-c">Pedido</th></tr></thead>
      {ids.map((id) => {
        const o = os.find((x) => x.id === id), l = itens.filter((i) => i.os === id);
        return <tbody key={id ?? "estoque"}>{l.map((i, k) => (
          <tr key={i.id}>{k === 0 && <th scope="rowgroup" rowSpan={l.length}><b className="tb-n">{id == null ? "Estoque" : `OS ${o?.n ?? i.n}`}</b>{o && <><small>{o.maq}</small><span className="tb-sai">Saída prevista<b>{o.saida}</b></span></>}</th>}
            <td className="tb-pe"><b>{br(i.qtd)} × {i.nome}</b><small>{i.usado || i.codigo}</small></td><td><b>{i.fornecedor}</b><small>{reais((i.preco ?? 0) * i.qtd)}{i.prazo && `, chega em ${i.prazo}`}</small></td>
            <td className="tb-co"><button type="button" className="of-b p" onClick={() => pedir([i.id])} data-teste={`pedir-peca-${i.usado || i.codigo}-${i.n ?? "estoque"}`}>Enviar pedido</button></td></tr>
        ))}</tbody>;
      })}
    </table>
  );
}
