"use client";

import { useState } from "react";
import { freteDe, mudaTudo, reais, type Cotacao, type ItemCompra } from "@/lib/compras";
import type { Fornecedor } from "@/lib/compras-servidor";
import type { LinhaVista } from "./Compra";
import { blocos, CabecaDaOs, e, type OsVista } from "./Tabela";
import "./matriz.css";

// Matriz da compra (gestor, 28/12/2026, protótipo aprovado): a OS e as peças dela nas linhas, uma coluna para o Hunter
// e uma para cada fornecedor. Marcar = perguntar; o preço aparece na mesma célula; o verde é de quem comprar.

const br = (n: number) => String(n).replace(".", ",");

/** Colunas: os dois primeiros fornecedores de cada marca, quem já está marcado e os que a pessoa acrescentar. */
export function colunas(linhas: LinhaVista[], mais: string[]): string[] {
  const nomes = [...linhas.flatMap((l) => l.ordem.slice(0, 2)), ...linhas.flatMap((l) => l.cotacoes.filter((c) => c.marcado || c.respondido).map((c) => c.fornecedor)), ...mais];
  return [...new Set(nomes)].sort((a, b) => Number(a === "Internet") - Number(b === "Internet"));
}

type Acoes = {
  perguntar: (l: LinhaVista, f: string, sim: boolean) => void; tudo: (f: string, sim: boolean) => void; escolher: (l: LinhaVista, f: string) => void; retorno: (f: string) => void; corrigir: (l: LinhaVista) => void;
  enviar: (l: LinhaVista) => void; frete: (f: string, v: number | null) => void;
};

export function Matriz({ linhas, os, fornecedores, fretes, frete, ocupado, hunter, extras, topo, acoes }: {
  linhas: LinhaVista[]; os: OsVista[]; fornecedores: Fornecedor[]; fretes: Record<string, number>; frete: number; ocupado: boolean;
  hunter: (l: LinhaVista, i: ItemCompra) => React.ReactNode; extras: (l: LinhaVista, i: ItemCompra) => React.ReactNode; topo: React.ReactNode; acoes: Acoes;
}) {
  const [mais, setMais] = useState<string[]>([]);
  const cols = colunas(linhas, mais), temPreco = linhas.some((l) => l.cotacoes.some((c) => c.respondido));
  const total = (f: string) => linhas.reduce((s, l) => s + l.partes.filter((p) => p.fornecedor === f).reduce((x, p) => x + p.valor, 0), 0);
  const daqui = (f: string) => linhas.some((l) => l.partes.some((p) => p.fornecedor === f));
  const pendente = (f: string) => linhas.some((l) => l.qtd > 0 && l.cotacoes.some((c) => c.fornecedor === f && c.marcado && !c.respondido));
  return (
    <>
      <div className="of-entre"><p className="of-s">{temPreco ? "A melhor combinação já vem em verde, contando a busca em cada fornecedor. Toque em outro preço para trocar." : "Os fornecedores da marca já vêm marcados. Marque ou desmarque à vontade."}</p>
        <span className="of-acoes">{topo}{fornecedores.filter((f) => !cols.includes(f.nome)).map((f) => <button key={f.nome} type="button" className="of-b" onClick={() => setMais([...mais, f.nome])} data-teste={`mais-${f.nome}`}>+ {f.nome}</button>)}</span></div>
      <div className="mz-rola" tabIndex={0} role="region" aria-label="Peças de cada OS e fornecedores"><table className="mz" data-teste="tabela-compra">
        <thead><tr><th scope="col" className="mz-os">OS, por data de saída</th><th scope="col" className="mz-pe">Peça</th><th scope="col" className="mz-hu">Hunter<small>peça usada, sem custo</small></th>
          {cols.map((f) => <th key={f} scope="col" className="mz-f">{f}{pendente(f) && <button type="button" className="of-ln" onClick={() => acoes.retorno(f)} data-teste={`retorno-${f}`}>pôr a resposta</button>}
            {[true, false].map((sim) => mudaTudo(linhas, f, sim).length > 0 && <button key={String(sim)} type="button" className="of-ln" disabled={ocupado} aria-label={`${sim ? "Marcar" : "Desmarcar"} tudo na ${f}`} onClick={() => acoes.tudo(f, sim)} data-teste={`${sim ? "marcar" : "desmarcar"}-tudo-${f}`}>{sim ? "marcar tudo" : "desmarcar tudo"}</button>)}</th>)}</tr></thead>
        {blocos(linhas, os).map((b) => {
          const atrasa = b.linhas.some(({ l, i }) => l.partes.some((p) => p.item === i.id && l.avisos[p.fornecedor]?.tarde.includes(i.n ?? "")));
          const espera = b.linhas.some(({ l, i }) => !i.hunterOs && l.cotacoes.some((c) => c.marcado && !c.respondido));
          return (
            <tbody key={b.titulo} className={b.os?.tudo ? "v" : undefined} data-teste={`bloco-${b.os?.n ?? "estoque"}`}>
              {b.linhas.map(({ l, i }, k) => (
                <tr key={i.id} data-teste={`peca-${l.codigo}-${i.n ?? "estoque"}`}>
                  {k === 0 && <CabecaDaOs b={b} atrasa={atrasa} espera={espera} />}
                  <td className="mz-pe"><b>{br(i.qtd)} × {l.nome}</b><small>{l.codigo}{l.marca && `, ${l.marca}`}{l.codigo !== l.original && `, no lugar de ${l.original}`}</small><Falta l={l} i={i} ocupado={ocupado} acoes={acoes} />{extras(l, i)}</td>
                  <td className="mz-hu">{hunter(l, i)}</td>
                  {cols.map((f) => <td key={f} className="mz-f"><Celula f={f} l={l} i={i} ocupado={ocupado} acoes={acoes} /></td>)}
                </tr>
              ))}
            </tbody>
          );
        })}
        {temPreco && (
          <tfoot><tr><th scope="row" className="mz-os">Total por fornecedor</th><td colSpan={2}><small>Peças escolhidas mais a busca. Troque o valor da busca pelo real quando souber.</small></td>
            {cols.map((f) => { const busca = freteDe({ frete, fretes }, f); return (
              <td key={f} className="mz-f" data-teste={`total-${f}`}>{daqui(f) ? <><b>{reais(total(f) + busca)}</b><small>{reais(total(f))} em peças</small></> : <small>nada daqui</small>}
                {f !== "Internet" && <Busca key={busca} f={f} v={busca} ocupado={ocupado} salvar={acoes.frete} />}</td>
            ); })}</tr></tfoot>
        )}
      </table></div>
    </>
  );
}

/** O que ainda falta nesta peça e o porquê da escolha. */
function Falta({ l, i, ocupado, acoes }: { l: LinhaVista; i: ItemCompra; ocupado: boolean; acoes: Acoes }) {
  if (i.hunterOs) return null;
  const falta = l.sobras.find((x) => x.item === i.id)?.qtd ?? 0, marcados = l.cotacoes.filter((c) => c.marcado), minhas = l.partes.filter((p) => p.item === i.id);
  const aPerguntar = marcados.filter((c) => !c.enviado && !c.respondido && c.fornecedor !== "Internet"), esperando = marcados.filter((c) => c.enviado && !c.respondido), quantasOs = new Set(l.itens.filter((x) => !x.hunterOs).map((x) => x.os)).size;
  return (
    <>
      {quantasOs > 1 && <small>a mesma peça em {quantasOs} OS: pedir {br(l.qtd)}</small>}
      {falta > 0 && <small className="of-am" data-teste={`falta-${l.codigo}`}>{l.ninguemTem ? "ninguém tem" : esperando.length ? `esperando ${e(esperando.map((c) => c.fornecedor))}` : aPerguntar.length ? `perguntar a ${e(aPerguntar.map((c) => c.fornecedor))}` : minhas.length ? `${falta === 1 ? "falta 1" : `faltam ${br(falta)}`}: fica para a próxima compra` : "fica para a próxima compra"}</small>}
      {l.motivo && <small>{l.motivo}</small>}
      {aPerguntar.length > 0 && <button type="button" className="of-ln" disabled={ocupado} onClick={() => acoes.enviar(l)} data-teste={`enviar-peca-${l.codigo}`}>Pedir só esta peça</button>}
      {marcados.some((c) => c.respondido) && <button type="button" className="of-ln" onClick={() => acoes.corrigir(l)} data-teste={`corrigir-${l.codigo}`}>Corrigir resposta</button>}
    </>
  );
}

function Celula({ f, l, i, ocupado, acoes }: { f: string; l: LinhaVista; i: ItemCompra; ocupado: boolean; acoes: Acoes }) {
  const c: Cotacao | undefined = l.cotacoes.find((x) => x.fornecedor === f);
  if (i.hunterOs) return <span className="mz-no">usa a do Hunter</span>;
  if (c?.respondido && (c.naoTem || c.preco == null)) return <span className="mz-no">não tem{c.daPlanilha && <small>pela planilha</small>}{c.antes?.preco != null && <small>antes {reais(c.antes.preco)}</small>}</span>;
  if (!c?.respondido || !c.marcado) {
    const espera = Boolean(c?.marcado && c.enviado);
    return <label className="mz-ck" data-teste={`perguntar-${l.codigo}-${f}`}><input type="checkbox" checked={Boolean(c?.marcado)} disabled={ocupado || espera} aria-label={`Perguntar ${l.nome} para ${f}`} onChange={(x) => acoes.perguntar(l, f, x.target.checked)} /><span>{espera ? "esperando preço" : c?.marcado ? "perguntar" : ""}</span></label>;
  }
  const q = l.partes.find((p) => p.item === i.id && p.fornecedor === f)?.qtd ?? 0, a = l.avisos[f];
  return (
    <button type="button" className={`mz-of${q > 0 ? " esc" : ""}`} aria-pressed={q > 0} disabled={ocupado} onClick={() => acoes.escolher(l, f)} data-teste={`oferta-${l.codigo}-${f}`}>
      <b>{q > 0 && "✓ "}{reais(c.preco!)}</b>{i.qtd > 1 && " cada"}<small>chega em {c.prazo}{c.daPlanilha && ", pela planilha"}</small>
      {c.antes && <small>antes {c.antes.naoTem ? "não tinha" : reais(c.antes.preco ?? 0)}</small>}{a?.soTem != null && <em>só tem {br(a.soTem)}</em>}{i.n && a?.tarde.includes(i.n) && <em>depois do prazo</em>}
      {q > 0 && q < i.qtd && <em>{br(q)} de {br(i.qtd)} daqui</em>}
    </button>
  );
}

function Busca({ f, v, ocupado, salvar }: { f: string; v: number; ocupado: boolean; salvar: Acoes["frete"] }) {
  const [t, setT] = useState(br(v));
  const guardar = () => { const x = t.trim().replace(",", "."), n = Number(x); if (!x) salvar(f, null); else if (!Number.isFinite(n) || n < 0) setT(br(v)); else if (n !== v) salvar(f, n); };
  return <label className="mz-fr">busca R$<input inputMode="decimal" value={t} disabled={ocupado} aria-label={`Valor da busca na ${f}`} onChange={(x) => setT(x.target.value)} onBlur={guardar} onKeyDown={(x) => { if (x.key === "Enter") x.currentTarget.blur(); }} data-teste={`busca-${f}`} /></label>;
}
