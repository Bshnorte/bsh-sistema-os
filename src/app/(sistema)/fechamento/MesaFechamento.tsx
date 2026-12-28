"use client";

import "../painel/painel.css";
import "./fechamento.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { combinadoAReceber, momentoDa, outrasDoCliente, passosDaAprovacao, resumoDaOutra, type ContaRecusada, type Recusa } from "@/lib/fechamento";
import type { ClienteCotacao } from "@/lib/cotacao";
import { filasDeVendas, resumoDaVenda, type Venda } from "@/lib/fechamento-vendas";
import type { Estadia } from "@/lib/painel";
import { acaoDoContato, contatosPorOs, type Contato } from "@/lib/painel-contatos";
import { assuntoDe, contatoVale, diaBr, ehAntiga, emEspera, FILA_MAX_DIAS, ordenarPainel, proximoAberto, testeDaBusca } from "@/lib/painel-filtros";
import { desfazerContato } from "../painel/contatos-acoes";
import { Linhas, Registrar } from "../painel/Contatos";
import type { OsPainel } from "../painel/dados";
import Documentos from "../painel/Documentos";
import { abrirOs, desfazerRecusa, type OsAberta } from "./acoes";
import { Aprovar } from "./Aprovar";
import type { RecusaFeita } from "./dados";
import { MioloDaOs } from "./MioloDaOs";
import { ComConversa, PainelConversa } from "./Conversa";
import { FichaCliente } from "./FichaCliente";
import { MesaVenda } from "./MesaVenda";
import { Recusar } from "./Recusar";
import { acharClientes, clienteDaOs, novaVenda, type ClienteAchado } from "./vendas-acoes";
import { Abas, Copiar, FaltaNoBling, reais } from "./Partes";
import { mensagemDaRecusaFeita, passosDaRecusaFeita } from "./recusa-feita";

type Props = {
  hoje: string; feriados: string[]; estadia: Estadia; lista: OsPainel[]; contas: Record<number, ContaRecusada>;
  /** null = falta rodar o SQL dos contatos ou das recusas. */
  contatos: Contato[] | null; recusas: Record<number, RecusaFeita> | null;
  /** null = falta rodar o SQL das vendas. */
  vendas: Venda[] | null; vendaInicial: number | null; clienteInicial: string | null;
  inicial: number | null; meu: number | null; vendedores: Record<number, string>; eu: { id: string; nome: string; gestor: boolean };
};
type Aba = "negociar" | "prontas" | "recusadas" | "vendas";
/** O que está na mesa quando não é uma OS. */
type Foco = { venda: number } | { cliente: string } | null;
const VAZIOS: Contato[] = [];

export default function MesaFechamento(x: Props) {
  const { hoje, eu } = x, router = useRouter();
  const feriados = useMemo(() => new Set(x.feriados), [x.feriados]);
  const datas = useMemo(() => ({ hoje, proximo: proximoAberto(hoje, feriados) }), [hoje, feriados]);

  // O que se registra aparece na hora; a leitura nova do servidor chega depois e confirma.
  const [novos, setNovos] = useState<Contato[]>([]), [tirados, setTirados] = useState<number[]>([]);
  const [minhasRecusas, setMinhasRecusas] = useState<Record<number, RecusaFeita | null>>({});
  const base = x.contatos ?? VAZIOS;
  const contatos = useMemo(() => [...novos.filter((n) => !base.some((c) => c.id === n.id)), ...base].filter((c) => !tirados.includes(c.id)), [novos, base, tirados]);
  const recusaDe = useCallback((id: number): RecusaFeita | null => (id in minhasRecusas ? minhasRecusas[id] : x.recusas?.[id] ?? null), [minhasRecusas, x.recusas]);
  const lista = useMemo(() => { const m = contatosPorOs(contatos, hoje); return x.lista.map((o) => ({ ...o, contato: m.get(o.bling_id) ?? null })); }, [x.lista, contatos, hoje]);

  // A recusa registrada tira a OS da negociação antes mesmo de alguém mudar o Bling; se lá ela virou conserto, vale o Bling.
  const momento = useCallback((o: OsPainel) => { const m = momentoDa(o); return m === "negociar" && recusaDe(o.bling_id) ? "recusada" as const : m; }, [recusaDe]);

  const [vend, setVend] = useState(x.meu != null ? "minhas" : "todas"), [busca, setBusca] = useState("");
  const minhas = useMemo(() => lista.filter((o) => vend !== "minhas" || o.vendedor === x.meu), [lista, vend, x.meu]);
  /** O que a recusada ainda tem a pagar: taxa, motoboy e estadia. */
  const devido = useCallback((o: OsPainel) => combinadoAReceber(recusaDe(o.bling_id), o.taxaReceber) + (x.contas[o.bling_id]?.estadia ?? 0), [recusaDe, x.contas]);
  const filas = useMemo(() => {
    const negociar = ordenarPainel(minhas.filter((o) => momento(o) === "negociar"), "", datas);
    return {
      hoje: negociar.filter((o) => !emEspera(o, hoje) && !ehAntiga(o, hoje)), voltam: negociar.filter((o) => emEspera(o, hoje)), antigas: negociar.filter((o) => !emEspera(o, hoje) && ehAntiga(o, hoje)),
      prontas: ordenarPainel(minhas.filter((o) => momento(o) === "pronta"), "paradas", datas),
      // Quem deve mais primeiro; as sem nada a receber (como as que já são da BSH) no fim.
      recusadas: ordenarPainel(minhas.filter((o) => momento(o) === "recusada"), "paradas", datas).sort((a, b) => devido(b) - devido(a)),
    };
  }, [minhas, momento, datas, hoje, devido]);
  const achadas = useMemo(() => (busca.trim() ? ordenarPainel(lista.filter(testeDaBusca(busca)), "", datas).slice(0, 40) : null), [busca, lista, datas]);

  const abaDe = (o: OsPainel | undefined): Aba => { const m = o ? momento(o) : "negociar"; return m === "pronta" ? "prontas" : m === "recusada" ? "recusadas" : "negociar"; };
  const [aba, setAba] = useState<Aba>(() => x.vendaInicial ? "vendas" : abaDe(lista.find((o) => o.bling_id === x.inicial)));
  const [escolhida, setEscolhida] = useState<number | null>(x.inicial);
  const o = lista.find((l) => l.bling_id === escolhida) ?? (escolhida == null ? filas.hoje[0] ?? filas.voltam[0] ?? null : null);
  const [foco, setFoco] = useState<Foco>(x.vendaInicial ? { venda: x.vendaInicial } : x.clienteInicial ? { cliente: x.clienteInicial } : null);
  const abrir = (id: number) => { setEscolhida(id); setFoco(null); setJanela(""); window.history.replaceState(null, "", `/fechamento?os=${id}`); };

  // Vendas em andamento: a mudança desta tela vale na hora; a leitura do servidor chega depois.
  const [minhasVendas, setMinhasVendas] = useState<Record<number, Venda>>({});
  const vendas = useMemo(() => {
    const m = new Map((x.vendas ?? []).map((v) => [v.id, v]));
    for (const v of Object.values(minhasVendas)) if ((m.get(v.id)?.versao ?? 0) <= v.versao) m.set(v.id, v);
    return [...m.values()];
  }, [x.vendas, minhasVendas]);
  const filaVendas = useMemo(() => filasDeVendas(vendas.filter((v) => vend !== "minhas" || v.vendedor === x.meu || (v.vendedor == null && v.por === eu.id)), hoje), [vendas, vend, x.meu, eu.id, hoje]);
  const mudouVenda = useCallback((v: Venda) => setMinhasVendas((m) => ({ ...m, [v.id]: v })), []);
  const abrirVenda = (id: number) => { setFoco({ venda: id }); setAba("vendas"); setJanela(""); window.history.replaceState(null, "", `/fechamento?venda=${id}`); };
  const abrirCliente = (id: string) => { setFoco({ cliente: id }); setJanela(""); window.history.replaceState(null, "", `/fechamento?cliente=${id}`); };
  const criando = useRef(false);
  const vender = async (cliente: ClienteCotacao | null) => {
    if (criando.current) return;
    // Uma venda minha ainda em branco serve: a fila não enche de vendas vazias.
    const branca = cliente ? null : vendas.find((v) => v.situacao === "aberta" && v.por === eu.id && !v.cliente && !v.itens.length && !v.contatos.length);
    if (branca) { setBusca(""); return abrirVenda(branca.id); }
    criando.current = true;
    const r = await novaVenda({ cliente, vendedor: x.meu, itens: [] }).catch(() => ({ ok: false as const, erro: "Sem conexão. Tente de novo." }));
    criando.current = false;
    if (!r.ok) return setAviso(r.erro);
    mudouVenda(r.venda); setBusca(""); abrirVenda(r.venda.id);
  };
  const [clientes, setClientes] = useState<{ termo: string; bling: boolean; lista: ClienteAchado[]; aviso?: string } | null>(null);
  useEffect(() => {
    const termo = busca.trim();
    if (termo.length < 3) return;
    let vale = true;
    const t = setTimeout(() => acharClientes(termo, false).then((r) => vale && setClientes({ termo, bling: false, lista: r.clientes, aviso: r.aviso }), () => {}), 300);
    return () => { vale = false; clearTimeout(t); };
  }, [busca]);
  const noBling = async () => {
    const termo = busca.trim();
    setClientes({ termo, bling: true, lista: [], aviso: "Procurando no Bling…" });
    const r = await acharClientes(termo, true).catch(() => ({ clientes: [], aviso: "Sem conexão. Tente de novo." }));
    setClientes((c) => (c?.termo === termo ? { termo, bling: true, lista: r.clientes, aviso: r.aviso ?? (r.clientes.length ? undefined : "Nenhum cliente com isso no Bling.") } : c));
  };
  const abrirAchado = (c: ClienteAchado) => { if (c.id) abrirCliente(c.id); else if (c.blingId) void vender({ blingId: c.blingId, nome: c.nome, celular: c.celular }); };

  // Dados completos da OS: relê do Bling (só leitura). A resposta de uma OS nunca aparece em outra.
  const sel = o?.bling_id ?? null;
  const [aberta, setAberta] = useState<{ id: number; r: OsAberta } | null>(null), [vez, setVez] = useState(0);
  useEffect(() => {
    if (sel == null) return;
    let vale = true;
    const por = (r: OsAberta) => { if (vale) setAberta({ id: sel, r }); };
    abrirOs(sel).then(por, () => por({ ok: false, erro: "Sem conexão. Confira a internet e abra a OS de novo." }));
    return () => { vale = false; };
  }, [sel, vez]);
  const dados = aberta && aberta.id === sel ? aberta.r : null;

  const [janela, setJanela] = useState<"" | "contato" | "aprovar" | "recusar">("");
  const [aviso, setAviso] = useState("");
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(""), 8000); return () => clearTimeout(t); }, [aviso]);
  const registrou = (c: Contato, texto?: string) => { setNovos((l) => [c, ...l]); setJanela(""); setAviso(`OS ${c.numero}: registrado.${texto ? ` ${texto}` : ""}`); };
  const desfazer = async (c: Contato) => {
    const r = await desfazerContato(c.id).catch(() => ({ ok: false, erro: "Sem conexão. Tente de novo." }));
    if (r.ok) setTirados((l) => [...l, c.id]);
    setAviso(r.ok ? `OS ${c.numero}: registro desfeito.` : r.erro ?? "Não consegui desfazer.");
  };
  const recusou = (id: number, r: Recusa, recusaId: number) => {
    setMinhasRecusas((m) => ({ ...m, [id]: { ...r, id: recusaId, por: eu.id, quem: eu.nome, quando: hoje } }));
    setJanela(""); setAba("recusadas"); setAviso(`OS ${o?.numero}: recusa registrada. Falta mudar no Bling.`); router.refresh();
  };
  const voltarAtras = async (id: number, r: RecusaFeita) => {
    const d = await desfazerRecusa(r.id).catch(() => ({ ok: false, erro: "Sem conexão. Tente de novo." }));
    if (d.ok) { setMinhasRecusas((m) => ({ ...m, [id]: null })); router.refresh(); }
    setAviso(d.ok ? "Recusa desfeita. A OS voltou para a negociação." : d.erro ?? "Não consegui desfazer.");
  };

  const item = (l: OsPainel) => {
    const m = momento(l), r = recusaDe(l.bling_id), conta = x.contas[l.bling_id], valor = m === "recusada" ? devido(l) || null : m === "aguarda" ? null : l.falta;
    const nota = m === "recusada" ? r?.destino === "fica" ? "Fica com a BSH" : conta?.aviso ?? "Recusada" : m === "negociar" ? contatoVale(l)?.texto || (l.dias ? `${l.estimado ? "≥ " : ""}${l.dias} ${l.dias === 1 ? "dia" : "dias"} sem resposta` : l.dias === 0 ? "Entrou hoje na negociação" : l.situacao) : m === "pronta" ? l.acao : resumoDaOutra(l);
    return (
      <li key={l.bling_id}><button type="button" className={!foco && l.bling_id === sel ? "on" : ""} aria-current={!foco && l.bling_id === sel} onClick={() => abrir(l.bling_id)} data-teste="fila-os" data-os={l.numero}>
        <span className="fc-i1"><strong>{l.cliente}</strong>{valor != null && <b>{reais(valor)}</b>}</span>
        <small>OS {l.numero} · {l.maquina}</small><small className={m === "recusada" && (conta?.estadia ?? 0) > 0 ? "pn-verm" : ""}>{nota}</small>
      </button></li>
    );
  };
  const itemVenda = (v: Venda) => {
    const u = v.contatos[0], on = foco != null && "venda" in foco && foco.venda === v.id;
    return (
      <li key={v.id}><button type="button" className={on ? "on" : ""} aria-current={on} onClick={() => abrirVenda(v.id)} data-teste="fila-venda" data-venda={v.id}>
        <span className="fc-i1"><strong>{v.cliente?.nome ?? "Sem cliente ainda"}</strong>{v.total > 0 && <b>{reais(v.total)}</b>}</span>
        <small>{resumoDaVenda(v.itens)}</small><small>{u ? `${u.volta <= hoje ? "Combinado para" : "Volta"} ${diaBr(u.volta, hoje)}${u.segura ? ` · ${u.segura}` : ""}` : `Aberta ${diaBr(v.criada, hoje)}, sem retorno combinado`}</small>
      </button></li>
    );
  };
  const vendaAberta = foco && "venda" in foco ? vendas.find((v) => v.id === foco.venda) ?? null : null;
  const grupo = (titulo: string, l: OsPainel[], teste: string) => l.length > 0 && <section data-teste={teste}><h3>{titulo} <em>{l.length}</em></h3><ul>{l.map(item)}</ul></section>;

  const m = o ? momento(o) : "outra", recusa = o ? recusaDe(o.bling_id) : null, c = o ? contatoVale(o) : null, conta = o ? x.contas[o.bling_id] : undefined;
  const outras = o ? outrasDoCliente(lista, o) : [], destaOs = o ? contatos.filter((k) => k.bling_id === o.bling_id) : [];
  const acao = o ? acaoDoContato(o, hoje) : null, combinado = combinadoAReceber(recusa, o?.taxaReceber ?? null);
  const aceitou = m === "negociar" && c?.resultado === "aceitou" && c.dia;
  const recusaNoBling = recusa && o && (momentoDa(o) === "negociar" || (o.chave === "nao_aprovada" && recusa.destino !== "fica"));

  return (
    <div className="painel-novo fc">
      {eu.gestor && (!x.contatos || !x.recusas || !x.vendas) && <p className="mensagem aviso pequeno" data-teste="sem-sql">Falta rodar no banco o SQL {[!x.contatos && "dos contatos (painel_contatos)", !x.recusas && "das recusas (fechamento_recusas)", !x.vendas && "das vendas (fechamento_vendas)"].filter(Boolean).join(" e ")}. Até lá, essa parte não funciona.</p>}
      <div className="fc-mesa">
        <aside className="pn-cx fc-fila" aria-label="Fila">
          <div className="fc-topo">
            <h1>Fechamento</h1>
            {x.meu != null && <div className="pn-seg" role="group" aria-label="Vendedor">{([["minhas", "Minhas"], ["todas", "Todas"]] as const).map(([v, t]) => <button type="button" key={v} className={vend === v ? "on" : ""} aria-pressed={vend === v} onClick={() => setVend(v)}>{t}</button>)}</div>}
            {x.vendas && <button type="button" className="fc-b" onClick={() => void vender(null)} data-teste="nova-venda">Nova venda</button>}
            <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="OS, cliente ou máquina" aria-label="Buscar OS, cliente ou máquina" data-teste="busca" />
          </div>
          {achadas ? (
            <div className="fc-lista">
              {achadas.length ? <ul data-teste="achadas">{achadas.map(item)}</ul> : <p>Nenhuma OS aberta com essa busca.</p>}
              {clientes && clientes.termo === busca.trim() && (
                <section data-teste="clientes-achados"><h3>Clientes</h3>
                  <ul>{clientes.lista.map((c) => <li key={c.id ?? `b${c.blingId}`}><button type="button" onClick={() => abrirAchado(c)}><strong>{c.nome}</strong><small>{c.celular || "Sem celular"}{c.id ? "" : " · só no Bling, abre uma venda"}</small></button></li>)}</ul>
                  {clientes.aviso && <p role="status">{clientes.aviso}</p>}
                  {!clientes.bling && <button type="button" className="fc-link" onClick={noBling} data-teste="no-bling">Procurar no cadastro do Bling</button>}
                </section>
              )}
            </div>
          ) : (
            <>
              <Abas rotulo="Fila" atual={aba} mudar={setAba} abas={[["negociar", "Negociar", filas.hoje.length], ["prontas", "Prontas", filas.prontas.length], ["recusadas", "Recusadas", filas.recusadas.length], ...(x.vendas ? [["vendas", "Vendas", filaVendas.hoje.length + filaVendas.voltam.length] as [Aba, string, number]] : [])]} />
              <div className="fc-lista">
                {aba === "negociar" && <>{grupo("Falar hoje", filas.hoje, "fila-hoje")}{grupo("Voltam outro dia", filas.voltam, "fila-voltam")}{grupo(`Mais de ${FILA_MAX_DIAS} dias na loja`, filas.antigas, "fila-antigas")}{!filas.hoje.length && <p>Ninguém para ligar agora.</p>}</>}
                {aba === "prontas" && (grupo("Falta retirar e pagar", filas.prontas, "fila-prontas") || <p>Nenhuma máquina pronta esperando.</p>)}
                {aba === "recusadas" && (grupo("Ainda na loja", filas.recusadas, "fila-recusadas") || <p>Nenhuma recusada na loja.</p>)}
                {aba === "vendas" && ([["Falar hoje", filaVendas.hoje], ["Voltam outro dia", filaVendas.voltam]] as const).map(([titulo, l]) => l.length > 0 && <section key={titulo}><h3>{titulo} <em>{l.length}</em></h3><ul>{l.map(itemVenda)}</ul></section>)}
                {aba === "vendas" && !filaVendas.hoje.length && !filaVendas.voltam.length && <p>Nenhuma venda em andamento.</p>}
              </div>
            </>
          )}
        </aside>

        {foco && "cliente" in foco ? <FichaCliente key={foco.cliente} id={foco.cliente} hoje={hoje} lista={lista} vendas={x.vendas ? vendas : null} abrirOs={(id) => { abrir(id); setAba(abaDe(lista.find((l) => l.bling_id === id))); }} abrirVenda={abrirVenda} vender={x.vendas ? (c) => void vender(c) : null} />
          : foco ? vendaAberta ? <MesaVenda key={vendaAberta.id} inicial={vendaAberta} hoje={hoje} feriados={feriados} mudou={mudouVenda} fechar={() => { setFoco(null); window.history.replaceState(null, "", "/fechamento"); }} /> : <section className="pn-cx fc-os fc-vazia"><p>Não achei essa venda.</p></section>
          : !o ? <section className="pn-cx fc-os fc-vazia"><p>{escolhida != null ? "Esta OS não está entre as abertas. Ela pode ter sido encerrada no Bling." : "Escolha uma OS na fila."}</p></section> : (
          <ComConversa key={o.bling_id} destino={{ os: o.bling_id }}>
            <section className="pn-cx fc-os" aria-label={`OS ${o.numero}`} data-teste="mesa" data-os={o.numero}>
              <header className="fc-cab">
                <div><h2>{o.cliente}</h2><p><strong>OS {o.numero}</strong> · {o.maquina}{o.local ? ` · Prateleira ${o.local}` : ""}</p></div>
                <span className={`selo ${o.selo}`} data-teste="situacao">{o.situacao}</span>
                <Documentos blingId={o.bling_id} numero={o.numero} docs={o.docs} pago={o.pago} falta={o.falta} conferir={o.conferirPagamento} grupo={o.grupoPagamento} />
              </header>
              {dados?.ok && dados.aviso && <p className="fc-nota" role="status">{dados.aviso}</p>}

              {m === "aguarda" && <p className="fc-faixa am" data-teste="nao-liberada"><strong>Ainda não dá para negociar.</strong> {resumoDaOutra(o)}. Não passe valor ao cliente antes de a OS ficar em Liberado para negociação.</p>}
              {aceitou && <FaltaNoBling titulo={`Cliente aceitou, retirada ${diaBr(c.dia!, hoje)}`} blingId={o.bling_id} passos={passosDaAprovacao(c.dia!)} />}
              {recusa && (
                <div className="fc-faixa vm" data-teste="recusa">
                  <p><strong>{recusa.destino === "fica" ? "Recusada: a máquina fica com a BSH" : `Recusada: ${recusa.destino === "motoboy" ? "motoboy leva" : "cliente busca"} ${diaBr(recusa.dia!, hoje)}`}</strong> · {recusa.motivo}{recusa.detalhe ? ` (${recusa.detalhe})` : ""}</p>
                  <p>{recusa.isenta ? `Taxa isenta: ${recusa.porqueIsentou}. ` : ""}{combinado > 0 ? `A receber: ${reais(combinado)}${recusa.motoboy ? " com o motoboy" : ""}. ` : ""}{conta?.estadia ? `Estadia até hoje: ${reais(conta.estadia)}. ` : conta ? `${conta.aviso}. ` : ""}<small>Registrado por {recusa.quem}, {diaBr(recusa.quando, hoje)}</small>
                    {(eu.gestor || (recusa.por === eu.id && recusa.quando === hoje)) && <button type="button" className="fc-link" onClick={() => voltarAtras(o.bling_id, recusa)} data-teste="desfazer-recusa">Desfazer</button>}</p>
                </div>
              )}
              {recusaNoBling && <FaltaNoBling titulo="Falta mudar no Bling" blingId={o.bling_id} {...passosDaRecusaFeita(recusa)} />}
              {recusa?.destino === "fica" && <p className="fc-nota">Para passar a máquina à BSH, abra o resumo da OS (📋) e registre com a foto da conversa em que o cliente confirma.</p>}
              {m === "recusada" && !recusa && <p className="fc-faixa vm"><strong>Recusada no Bling.</strong> {combinado > 0 ? `Taxa de análise a receber: ${reais(combinado)}. ` : ""}{conta?.estadia ? `Estadia até hoje: ${reais(conta.estadia)}.` : conta ? `${conta.aviso}.` : ""}</p>}

              <MioloDaOs key={o.bling_id} o={o} dados={dados} mostraValor={m !== "aguarda"} gestor={eu.gestor} reler={() => setVez((v) => v + 1)} />

              <footer className="fc-pe">
                {(m === "negociar" || m === "recusada") && x.recusas && x.contatos && !recusa && dados?.ok && dados.podeRecusar && <button type="button" className="fc-b" onClick={() => setJanela("recusar")} data-teste="recusar">Não aprovado em definitivo</button>}
                {x.contatos && assuntoDe(o) && !recusa && <button type="button" className="fc-b" onClick={() => setJanela("contato")} data-teste="registrar">{m === "negociar" ? "Combinar retorno" : "Registrar contato"}</button>}
                {m === "negociar" && x.contatos && !aceitou && <button type="button" className="fc-b ok" onClick={() => setJanela("aprovar")} data-teste="aprovar">Cliente aprovou</button>}
              </footer>
            </section>

            <aside className="fc-lado">
              <section className="pn-cx" data-teste="cliente">
                <h2>Falar com o cliente</h2>
                {!dados ? <p role="status">Abrindo…</p> : !dados.ok ? <p className="pn-verm" role="alert">{dados.erro}</p> : (
                  <>
                    <p>{dados.celular ?? "Sem celular no cadastro"}</p>
                    {dados.semWhats && <p className="fc-nota">Empresa da lista de exceção: fale por e-mail, ou com a pessoa de contato da OS, e não cobre estadia.</p>}
                    <PainelConversa />
                    {recusa && <Copiar texto={mensagemDaRecusaFeita(recusa, o, hoje, x.estadia, dados.semWhats)} rotulo="Copiar mensagem da recusa" />}
                  </>
                )}
                {acao && !recusa && <p className="fc-nota"><strong>{acao.titulo}</strong>{acao.nota ? `: ${acao.nota}` : ""}</p>}
                {!acao && m !== "recusada" && <p className="fc-nota">{o.acao}</p>}
                {o.chance && <p className="fc-nota">Chance de fechar: <strong>{o.chance.rotulo}</strong></p>}
                {o.vendedor != null && <p className="fc-nota">Vendedor: {x.vendedores[o.vendedor]}</p>}
                <div className="pn-l">
                  {o.cliente_id && <button type="button" className="fc-link" onClick={() => abrirCliente(o.cliente_id!)} data-teste="ver-cliente">Ver o cliente</button>}
                  {x.vendas && <button type="button" className="fc-link" onClick={async () => { const c = await clienteDaOs(o.bling_id).catch(() => null); void vender(c); }} data-teste="vender-junto">Vender mais para este cliente</button>}
                </div>
              </section>
              {outras.length > 0 && (
                <section className="pn-cx" data-teste="outras">
                  <h2>Mais {outras.length} na loja</h2>
                  <ul className="fc-outras">{outras.map((l) => <li key={l.bling_id}><button type="button" onClick={() => { abrir(l.bling_id); setAba(abaDe(l)); }}><strong>{recusaDe(l.bling_id) ? "Recusada, ainda na loja" : resumoDaOutra(l)}</strong><small>OS {l.numero} · {l.maquina}</small></button></li>)}</ul>
                </section>
              )}
              {destaOs.length > 0 && <section className="pn-cx"><h2>Contatos desta OS</h2><Linhas contatos={destaOs} hoje={hoje} eu={eu.id} gestor={eu.gestor} desfazer={recusa ? () => setAviso("Para desfazer, use o Desfazer da recusa.") : desfazer} /></section>}
            </aside>
          </ComConversa>
        )}
      </div>

      {o && !foco && janela === "contato" && <Registrar o={o} feriados={feriados} hoje={hoje} eu={eu.id} gestor={eu.gestor} contatos={destaOs} desfazer={desfazer} salvou={registrou} onFechar={() => setJanela("")} />}
      {o && !foco && janela === "aprovar" && <Aprovar o={o} combinado={dados?.ok && !dados.combinado?.mudou ? dados.combinado?.c ?? null : null} hoje={hoje} feriados={feriados} salvou={registrou} onFechar={() => setJanela("")} />}
      {o && !foco && janela === "recusar" && dados?.ok && <Recusar o={o} taxa={dados.taxa} hoje={hoje} feriados={feriados} salvou={(r, id) => recusou(o.bling_id, r, id)} onFechar={() => setJanela("")} />}
      {aviso && <div className="pn-aviso" role="status" data-teste="aviso">{aviso}</div>}
    </div>
  );
}
