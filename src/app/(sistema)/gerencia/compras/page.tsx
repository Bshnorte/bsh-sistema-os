import type { Metadata } from "next";
import Link from "next/link";
import { exigirGestor } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { reais } from "@/lib/compras";
import { freteDaLoja } from "@/lib/compras-servidor";
import { AbasGerencia } from "../Abas";
import { Avaliar } from "./Avaliar";
import { carregarCompras } from "./dados";
import { Condicoes } from "./Condicoes";
import { Frete } from "./Frete";
import "../../pcp/oficina.css";
import "./compras.css";

export const metadata: Metadata = { title: "Gerência · Compras para aprovar" };

// Aprovação da compra na Gerência (gestor, 26/12/2026: "uma tela no gerencial onde possa avaliar e autorizar,
// não no Chavinha, o Chavinha só avisa"). Só o gestor abre.
export default async function PaginaCompras({ searchParams }: { searchParams: Promise<{ lote?: string }> }) {
  await exigirGestor();
  const pedido = Number((await searchParams).lote) || undefined, [d, frete, forn] = await Promise.all([carregarCompras(pedido), freteDaLoja(), clienteAdmin().from("fornecedores").select("nome, condicao, prazo_dias").eq("ativo", true).order("nome")]);
  return (
    <div className="of av" data-teste="compras-para-aprovar">
      <AbasGerencia aqui="compras" compras={d.esperando.length} />
      {d.erro && <p className="of-av v">{d.erro}</p>}
      {d.esperando.length > 1 && <nav className="of-acoes" aria-label="Compras esperando">{d.esperando.map((l) => <Link key={l.id} href={`/gerencia/compras?lote=${l.id}`} className={`of-b${l.id === d.avaliar?.lote ? " p" : ""}`}>Compra {l.id}{l.urgente ? ", urgente" : ""}</Link>)}</nav>}
      {d.avaliar ? <Avaliar key={d.avaliar.lote} d={d.avaliar} /> : !d.erro && (
        <section className="of-cx" data-teste="nada-a-aprovar"><h1>{d.esperando.length ? "Esta compra já foi decidida" : "Nenhuma compra para aprovar"}</h1>
          <p className="of-s">{d.esperando.length ? "Escolha acima a que está esperando." : "A Chavinha avisa quando o Henrique mandar uma."}</p></section>
      )}
      {d.acompanhar.length > 0 && <h2 className="av-h">Compras já aprovadas</h2>}
      {d.acompanhar.map((a) => (
        <section key={a.lote} className="of-cx" data-teste={`acompanhar-${a.lote}`}>
          <div className="of-entre"><h2>Compra {a.lote}</h2><span className="of-s">{a.decidido && `aprovada ${a.decidido}`}</span></div>
          <p><b>{reais(a.valor)}</b>, {a.chegou > 0 ? `${reais(a.chegou)} já chegou` : "nada chegou ainda"}</p>
          <ul className="of-lista">{a.fornecedores.map((f) => <li key={f.nome}><span><b>{f.nome}</b><br /><small>{f.pecas}</small></span><span className="dir"><b>{reais(f.valor)}</b><br /><small>{f.situacao}</small></span></li>)}</ul>
          <p className="of-s">{a.os.map((o, i) => <span key={o.n}>{i > 0 && " · "}<b className={o.pronta ? "of-o" : undefined}>OS {o.n}</b> {o.texto}</span>)}</p>
        </section>
      ))}
      {(forn.data ?? []).length > 0 && <Condicoes lista={(forn.data ?? []).map((f) => ({ nome: String(f.nome), condicao: f.condicao ?? null, dias: f.prazo_dias == null ? null : Number(f.prazo_dias) }))} />}
      <Frete key={frete} frete={frete} />
    </div>
  );
}
