"use client";

import "../painel/painel.css";
import "./fechamento.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { combinadoAReceber, momentoDa, outrasDoCliente, passosDaAprovacao, resumoDaOutra, type ContaRecusada, type Recusa } from "@/lib/fechamento";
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
import { Recusar } from "./Recusar";
import { Abas, Copiar, FaltaNoBling, reais } from "./Partes";
import { mensagemDaRecusaFeita, passosDaRecusaFeita } from "./recusa-feita";

type Props = {
  hoje: string; feriados: string[]; estadia: Estadia; lista: OsPainel[]; contas: Record<number, ContaRecusada>;
  /** null = falta rodar o SQL dos contatos ou das recusas. */
  contatos: Contato[] | null; recusas: Record<number, RecusaFeita> | null;
  inicial: number | null; meu: number | null; vendedores: Record<number, string>; eu: { id: string; nome: string; gestor: boolean };
};
type Aba = "negociar" | "prontas" | "recusadas";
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
  const [aba, setAba] = useState<Aba>(() => abaDe(lista.find((o) => o.bling_id === x.inicial)));
  const [escolhida, setEscolhida] = useState<number | null>(x.inicial);
  const o = lista.find((l) => l.bling_id === escolhida) ?? (escolhida == null ? filas.hoje[0] ?? filas.voltam[0] ?? null : null);
  const abrir = (id: number) => { setEscolhida(id); setJanela(""); window.history.replaceState(null, "", `/fechamento?os=${id}`); };

  // Dados completos da OS: relê do Bling (só leitura). A resposta de uma OS nunca aparece em outra.
  const sel = o?.bling_id ?? null;
  const [aberta, setAberta] = useState<{ id: number; r: OsAberta } | null>(null);
  useEffect(() => {
    if (sel == null) return;
    let vale = true;
    const por = (r: OsAberta) => { if (vale) setAberta({ id: sel, r }); };
    abrirOs(sel).then(por, () => por({ ok: false, erro: "Sem conexão. Confira a internet e abra a OS de novo." }));
    return () => { vale = false; };
  }, [sel]);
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
      <li key={l.bling_id}><button type="button" className={l.bling_id === sel ? "on" : ""} aria-current={l.bling_id === sel} onClick={() => abrir(l.bling_id)} data-teste="fila-os" data-os={l.numero}>
        <span className="fc-i1"><strong>{l.cliente}</strong>{valor != null && <b>{reais(valor)}</b>}</span>
        <small>OS {l.numero} · {l.maquina}</small><small className={m === "recusada" && (conta?.estadia ?? 0) > 0 ? "pn-verm" : ""}>{nota}</small>
      </button></li>
    );
  };
  const grupo = (titulo: string, l: OsPainel[], teste: string) => l.length > 0 && <section data-teste={teste}><h3>{titulo} <em>{l.length}</em></h3><ul>{l.map(item)}</ul></section>;

  const m = o ? momento(o) : "outra", recusa = o ? recusaDe(o.bling_id) : null, c = o ? contatoVale(o) : null, conta = o ? x.contas[o.bling_id] : undefined;
  const outras = o ? outrasDoCliente(lista, o) : [], destaOs = o ? contatos.filter((k) => k.bling_id === o.bling_id) : [];
  const acao = o ? acaoDoContato(o, hoje) : null, combinado = combinadoAReceber(recusa, o?.taxaReceber ?? null);
  const aceitou = m === "negociar" && c?.resultado === "aceitou" && c.dia;
  const recusaNoBling = recusa && o && (momentoDa(o) === "negociar" || (o.chave === "nao_aprovada" && recusa.destino !== "fica"));

  return (
    <div className="painel-novo fc">
      {eu.gestor && (!x.contatos || !x.recusas) && <p className="mensagem aviso pequeno" data-teste="sem-sql">Falta rodar no banco o SQL {[!x.contatos && "dos contatos (painel_contatos)", !x.recusas && "das recusas (fechamento_recusas)"].filter(Boolean).join(" e ")}. Até lá, a tela só mostra.</p>}
      <div className="fc-mesa">
        <aside className="pn-cx fc-fila" aria-label="Fila">
          <div className="fc-topo">
            <h1>Fechamento</h1>
            {x.meu != null && <div className="pn-seg" role="group" aria-label="Vendedor">{([["minhas", "Minhas"], ["todas", "Todas"]] as const).map(([v, t]) => <button type="button" key={v} className={vend === v ? "on" : ""} aria-pressed={vend === v} onClick={() => setVend(v)}>{t}</button>)}</div>}
            <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="OS, cliente ou máquina" aria-label="Buscar OS, cliente ou máquina" data-teste="busca" />
          </div>
          {achadas ? <div className="fc-lista">{achadas.length ? <ul data-teste="achadas">{achadas.map(item)}</ul> : <p>Nenhuma OS aberta com essa busca.</p>}</div> : (
            <>
              <Abas rotulo="Fila" atual={aba} mudar={setAba} abas={[["negociar", "Negociar", filas.hoje.length], ["prontas", "Prontas", filas.prontas.length], ["recusadas", "Recusadas", filas.recusadas.length]]} />
              <div className="fc-lista">
                {aba === "negociar" && <>{grupo("Falar hoje", filas.hoje, "fila-hoje")}{grupo("Voltam outro dia", filas.voltam, "fila-voltam")}{grupo(`Mais de ${FILA_MAX_DIAS} dias na loja`, filas.antigas, "fila-antigas")}{!filas.hoje.length && <p>Ninguém para ligar agora.</p>}</>}
                {aba === "prontas" && (grupo("Falta retirar e pagar", filas.prontas, "fila-prontas") || <p>Nenhuma máquina pronta esperando.</p>)}
                {aba === "recusadas" && (grupo("Ainda na loja", filas.recusadas, "fila-recusadas") || <p>Nenhuma recusada na loja.</p>)}
              </div>
            </>
          )}
        </aside>

        {!o ? <section className="pn-cx fc-os fc-vazia"><p>{escolhida != null ? "Esta OS não está entre as abertas. Ela pode ter sido encerrada no Bling." : "Escolha uma OS na fila."}</p></section> : (
          <>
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

              <MioloDaOs key={o.bling_id} o={o} dados={dados} mostraValor={m !== "aguarda"} gestor={eu.gestor} />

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
                    {dados.semWhats && <p className="fc-nota">Empresa da lista de exceção: fale por e-mail, sem WhatsApp, e não cobre estadia.</p>}
                    {dados.kommo && !dados.semWhats && <a className="fc-b" href={dados.kommo} target="_blank" rel="noreferrer" data-teste="kommo">Abrir a conversa no Kommo</a>}
                    {recusa && <Copiar texto={mensagemDaRecusaFeita(recusa, o, hoje, x.estadia, dados.semWhats)} rotulo="Copiar mensagem da recusa" />}
                  </>
                )}
                {acao && !recusa && <p className="fc-nota"><strong>{acao.titulo}</strong>{acao.nota ? `: ${acao.nota}` : ""}</p>}
                {!acao && m !== "recusada" && <p className="fc-nota">{o.acao}</p>}
                {o.chance && <p className="fc-nota">Chance de fechar: <strong>{o.chance.rotulo}</strong></p>}
                {o.vendedor != null && <p className="fc-nota">Vendedor: {x.vendedores[o.vendedor]}</p>}
              </section>
              {outras.length > 0 && (
                <section className="pn-cx" data-teste="outras">
                  <h2>Mais {outras.length} na loja</h2>
                  <ul className="fc-outras">{outras.map((l) => <li key={l.bling_id}><button type="button" onClick={() => { abrir(l.bling_id); setAba(abaDe(l)); }}><strong>{recusaDe(l.bling_id) ? "Recusada, ainda na loja" : resumoDaOutra(l)}</strong><small>OS {l.numero} · {l.maquina}</small></button></li>)}</ul>
                </section>
              )}
              {destaOs.length > 0 && <section className="pn-cx"><h2>Contatos desta OS</h2><Linhas contatos={destaOs} hoje={hoje} eu={eu.id} gestor={eu.gestor} desfazer={recusa ? () => setAviso("Para desfazer, use o Desfazer da recusa.") : desfazer} /></section>}
            </aside>
          </>
        )}
      </div>

      {o && janela === "contato" && <Registrar o={o} feriados={feriados} hoje={hoje} eu={eu.id} gestor={eu.gestor} contatos={destaOs} desfazer={desfazer} salvou={registrou} onFechar={() => setJanela("")} />}
      {o && janela === "aprovar" && <Aprovar o={o} hoje={hoje} feriados={feriados} salvou={registrou} onFechar={() => setJanela("")} />}
      {o && janela === "recusar" && dados?.ok && <Recusar o={o} taxa={dados.taxa} hoje={hoje} feriados={feriados} salvou={(r, id) => recusou(o.bling_id, r, id)} onFechar={() => setJanela("")} />}
      {aviso && <div className="pn-aviso" role="status" data-teste="aviso">{aviso}</div>}
    </div>
  );
}
