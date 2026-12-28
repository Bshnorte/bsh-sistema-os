"use client";

import { useEffect, useState } from "react";
import type { ClienteCotacao } from "@/lib/cotacao";
import { resumoDaVenda, type Venda } from "@/lib/fechamento-vendas";
import { diaBr } from "@/lib/painel-filtros";
import type { OsPainel } from "../painel/dados";
import { reais } from "./Partes";
import { abrirFicha, comprasDoCliente, type Compra, type FichaAberta } from "./vendas-acoes";

/** Entrada pelo cliente: o que está aberto, as máquinas, os consertos e as compras, e a venda nova já com ele. */
export function FichaCliente({ id, hoje, lista, vendas, abrirOs, abrirVenda, vender }: {
  id: string; hoje: string; lista: OsPainel[]; vendas: Venda[] | null; abrirOs: (id: number) => void; abrirVenda: (id: number) => void; vender: ((c: ClienteCotacao) => void) | null;
}) {
  const [f, setF] = useState<FichaAberta | null>(null), [compras, setCompras] = useState<{ compras: Compra[]; aviso?: string } | null>(null);
  useEffect(() => {
    let vale = true;
    abrirFicha(id).then((r) => {
      if (!vale) return;
      setF(r);
      if (r.ok && r.cliente) comprasDoCliente(r.cliente.blingId).then((c) => vale && setCompras(c), () => vale && setCompras({ compras: [], aviso: "Não consegui ler as compras agora." }));
      else setCompras({ compras: [], aviso: "Cliente sem cadastro ligado ao Bling." });
    }, () => vale && setF({ ok: false, erro: "Sem conexão. Tente de novo." }));
    return () => { vale = false; };
  }, [id]);
  if (!f) return <section className="pn-cx fc-os fc-vazia"><p role="status">Abrindo o cliente…</p></section>;
  if (!f.ok) return <section className="pn-cx fc-os fc-vazia"><p className="pn-verm" role="alert">{f.erro}</p></section>;
  const os = lista.filter((o) => o.cliente_id === id), dele = (vendas ?? []).filter((v) => f.cliente && v.situacao === "aberta" && v.cliente?.blingId === f.cliente.blingId), r = f.resumo;
  return (
    <>
      <section className="pn-cx fc-os" aria-label={f.nome} data-teste="ficha-cliente">
        <header className="fc-cab"><div><h2>{f.nome}</h2><p>{r.primeira ? `Cliente desde ${r.primeira.slice(0, 4)}` : "Ainda sem conserto na loja"}{r.aprovadas > 0 ? ` · ${r.aprovadas} ${r.aprovadas === 1 ? "conserto" : "consertos"}, ${reais(r.gasto)}` : ""}</p></div></header>
        <div className="fc-miolo">
          <h3>Em aberto agora</h3>
          {!os.length && !dele.length && <p>Nada em aberto.</p>}
          <ul className="fc-outras">
            {os.map((o) => <li key={o.bling_id}><button type="button" onClick={() => abrirOs(o.bling_id)}><strong>{o.maquina}</strong><small>OS {o.numero} · {o.situacao}</small></button></li>)}
            {dele.map((v) => <li key={`v${v.id}`}><button type="button" onClick={() => abrirVenda(v.id)}><strong>{resumoDaVenda(v.itens)}</strong><small>Venda em andamento · {reais(v.total)}</small></button></li>)}
          </ul>
          {f.maquinas.length > 0 && <><h3>Máquinas que já trouxe</h3><table className="fc-itens"><thead><tr><th>Máquina</th><th>Consertos</th><th>Última vez</th></tr></thead><tbody>{f.maquinas.map((m) => <tr key={m.nome}><td>{m.nome}{m.retornos > 0 && <small> · {m.retornos} {m.retornos === 1 ? "retorno" : "retornos"}</small>}</td><td>{m.os}</td><td>{m.ultima ? diaBr(m.ultima.slice(0, 10), hoje) : ""}</td></tr>)}</tbody></table></>}
          {f.consertos.length > 0 && <><h3>Últimas OS</h3><table className="fc-itens"><tbody>{f.consertos.map((c) => <tr key={c.numero}><td>OS {c.numero} · {c.maquina}<small> · {c.situacao}</small></td><td>{c.data ? diaBr(c.data.slice(0, 10), hoje) : ""}</td></tr>)}</tbody></table></>}
          <h3>Compras</h3>
          {!compras ? <p role="status">Lendo no Bling…</p> : compras.compras.length ? <table className="fc-itens"><tbody>{compras.compras.map((c) => <tr key={c.id}><td>Pedido {c.numero}</td><td>{c.data ? diaBr(c.data, hoje) : ""}</td><td>{reais(c.total)}</td></tr>)}</tbody></table> : <p>{compras.aviso ?? "Nenhum pedido de venda no Bling."}</p>}
        </div>
        <footer className="fc-pe"><a className="fc-b" href={`/clientes/${f.id}`}>Cadastro completo</a>{vender && f.cliente && <button type="button" className="fc-b ok" onClick={() => vender(f.cliente!)} data-teste="vender-cliente">Nova venda</button>}</footer>
      </section>
      <aside className="fc-lado"><section className="pn-cx"><h2>Falar com o cliente</h2><p>{f.celular}</p>{f.semWhats && <p className="fc-nota">Empresa da lista de exceção: fale por e-mail, sem WhatsApp.</p>}{f.kommo && !f.semWhats && <a className="fc-b" href={f.kommo} target="_blank" rel="noreferrer">Abrir a conversa no Kommo</a>}</section></aside>
    </>
  );
}
