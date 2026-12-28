"use client";

import { reais, type Atende, type ItemCompra } from "@/lib/compras";
import type { LinhaVista } from "./Compra";
import { BotaoSacola } from "../BotaoSacola";
import "./tabela.css";

// Blocos por OS da compra e a tabela do pedido, depois de aprovada. A cotação fica na matriz (Matriz.tsx).

export type OsVista = Atende & { id: number; n: string; maq: string; saida: string; sacola: string[]; bolsa: number | null; dentro: boolean };
const Sacola = ({ o }: { o: OsVista }) => (o.bolsa != null || o.dentro ? <BotaoSacola id={o.id} os={o.n} n={o.bolsa} cheia={o.tudo && !o.falta.length && o.dentro} /> : null);
const br = (n: number) => String(n).replace(".", ",");
export const e = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l.at(-1)}`;

export type Bloco = { os: OsVista | null; titulo: string; linhas: { l: LinhaVista; i: ItemCompra }[] };
/** Um bloco por OS, na ordem de saída; o estoque no fim. */
export function blocos(linhas: LinhaVista[], os: OsVista[]): Bloco[] {
  const todas = linhas.flatMap((l) => l.itens.map((i) => ({ l, i }))), ids = [...new Set([...os.map((o) => o.id), ...todas.map((x) => x.i.os)])];
  return ids.sort((a, b) => Number(a == null) - Number(b == null)).map((id) => {
    const o = os.find((x) => x.id === id) ?? null, minhas = todas.filter((x) => x.i.os === id);
    return { os: o, titulo: id == null ? "Estoque" : `OS ${o?.n ?? minhas[0]?.i.n ?? "?"}`, linhas: minhas };
  }).filter((b) => b.linhas.length);
}

export function CabecaDaOs({ b, atrasa, espera }: { b: Bloco; atrasa: boolean; espera: boolean }) {
  const o = b.os;
  return (
    <th scope="rowgroup" rowSpan={b.linhas.length}><b className="tb-n">{b.titulo}</b>
      {o ? <><small>{o.maq}</small><span className="tb-sai">Saída prevista<b>{o.saida}</b></span>
        {o.tudo ? <span className={`of-tg ${atrasa ? "a" : "o"}`}>{atrasa ? "dá para montar, depois do prazo" : "dá para montar"}</span> : espera ? <span className="of-tg">esperando preço</span> : <span className="of-tg r">não dá para montar: falta {e(o.falta.map((c) => b.linhas.find((x) => x.i.codigo === c)?.l.nome.toLowerCase() ?? c))}</span>}
        <Sacola o={o} />{o.sacola.length > 0 && <small>já na sacola: {e(o.sacola.map((x) => x.toLowerCase()))}</small>}</> : <small>{b.titulo === "Estoque" ? "Reposição" : "Não está mais na oficina"}</small>}
    </th>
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
          <tr key={i.id}>{k === 0 && <th scope="rowgroup" rowSpan={l.length}><b className="tb-n">{id == null ? "Estoque" : `OS ${o?.n ?? i.n}`}</b>{o && <><small>{o.maq}</small><span className="tb-sai">Saída prevista<b>{o.saida}</b></span><Sacola o={o} /></>}</th>}
            <td className="tb-pe"><b>{br(i.qtd)} × {i.nome}</b><small>{i.usado || i.codigo}</small></td><td><b>{i.fornecedor}</b><small>{reais((i.preco ?? 0) * i.qtd)}{i.prazo && `, chega em ${i.prazo}`}</small></td>
            <td className="tb-co"><button type="button" className="of-b p" onClick={() => pedir([i.id])} data-teste={`pedir-peca-${i.usado || i.codigo}-${i.n ?? "estoque"}`}>Enviar pedido</button></td></tr>
        ))}</tbody>;
      })}
    </table>
  );
}
