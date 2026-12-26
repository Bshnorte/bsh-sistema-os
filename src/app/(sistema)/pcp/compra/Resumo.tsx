import { porFornecedor, reais, type Atende, type PecaComprada } from "@/lib/compras";

/** O que será comprado em cada fornecedor, com o valor (gestor, 26/12/2026). */
export function PorFornecedor({ pecas, semPreco = [] }: { pecas: PecaComprada[]; semPreco?: { codigo: string; nome: string; qtd: number; os: string }[] }) {
  return (
    <div className="of-forn">
      {porFornecedor(pecas).map((f) => (
        <div key={f.fornecedor} className="of-f ret" data-teste={`comprar-${f.fornecedor}`}>
          <div className="of-entre"><b>{f.fornecedor === "Hunter" ? "Hunter (usada)" : f.fornecedor}</b><b className="of-total">{f.fornecedor === "Hunter" ? "sem custo" : reais(f.total)}</b></div>
          <ul>{f.pecas.map((p, i) => <li key={i}><span><b>{p.codigo}</b> · {p.qtd} un.<small>{p.nome}, {p.os}</small>{p.soTem != null && <small className="of-r">só tem {p.soTem}</small>}</span><span>{f.fornecedor === "Hunter" ? "" : reais(p.valor)}</span></li>)}</ul>
        </div>
      ))}
      {semPreco.length > 0 && (
        <div className="of-f env" data-teste="comprar-sem-preco">
          <div className="of-entre"><b>Ainda sem preço</b><span className="of-tg a">fica para o próximo lote</span></div>
          <ul>{semPreco.map((p, i) => <li key={i}><span><b>{p.codigo}</b> · {p.qtd} un.<small>{p.nome}, {p.os}</small></span></li>)}</ul>
        </div>
      )}
    </div>
  );
}

export const seloAtende = (a: Atende) => a.tudo ? { cor: "o", nome: "Completa" } : a.vai ? { cor: "a", nome: "Em parte" } : { cor: "r", nome: "Ainda não atende" };
export const textoAtende = (a: Atende) => a.tudo ? "vai ter todas as peças" : `vai ter ${a.vai} de ${a.total} ${a.total === 1 ? "peça" : "peças"}, falta ${a.falta.join(", ")}`;

/** As OS do lote e se cada uma será atendida por completo. */
export function OsAtendidas({ os }: { os: (Atende & { n: string; saida: string })[] }) {
  return (
    <ul className="of-atd">
      {os.map((a) => { const s = seloAtende(a); return <li key={a.n} data-teste={`atende-${a.n}`}><b>OS {a.n}</b><span className={`of-tg ${s.cor}`}>{s.nome}</span><span>{textoAtende(a)}</span><small>{a.saida}</small></li>; })}
    </ul>
  );
}
