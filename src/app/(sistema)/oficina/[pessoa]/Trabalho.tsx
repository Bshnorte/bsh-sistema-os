"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MOTIVO_COM_PECA, MOTIVOS_PARADA, type Tipo } from "@/lib/oficina";
import type { OsVista } from "@/lib/oficina-visao";
import { VistaColorida } from "@/app/(sistema)/revisao-ia/[blingId]/VistaColorida";
import { comecarOrcamento, pausarOrcamento, type NaTela } from "../orcamento-acoes";
import { maiuscula } from "@/lib/programacao";
import { PESSOA_TESTE } from "@/lib/os-teste";
import { Cronometro, insistir } from "./Cronometro";
import { Orcamento } from "./Orcamento";
import type { NaFila } from "./OrcPartes";
import { Janela, Maquina, useAcao } from "../../pcp/ui";
import { abrirOs, anotarPeca, apagarAnotacao, comecar, desfazerFalta, marcarFalta, parar, terminar, type Detalhe } from "../../pcp/acoes";

export type Item = { k: string; t: Tipo; id: number; os: OsVista; horario: string; sub: string; /** Prateleira da máquina: vazio = sem local no Bling. */ local: string; critica: string; fazendo: boolean; falta: { chave: string; nome: string; chega: string | null }[]; /** Prazo do orçamento definido pelo PCP. */ prazo: string; atrasado: boolean; /** Horário na programação de agora, em minutos de Manaus. */ plano: { s: number; e: number } | null; /** Orçamento feito aqui no sistema. null = como antes, no Bling. */ orc: NaTela | null };
export type Bloco = { chave: string; t: Tipo; dia: number; titulo: string; ini: string; fim: string; itens: Item[] };
/** OS que não está na sequência desta pessoa: só aparece na busca, dizendo onde está. */
export type Fora = { id: number; n: string; maq: string; marca: string; onde: string; lavar: boolean; local: string };
type Acao = ReturnType<typeof useAcao>;
type Pessoa = { id: string; nome: string; auxiliar: boolean };
const NOME: Record<Tipo, string> = { o: "Orçamento", m: "Montagem", l: "Lavagem", r: "Remontagem" };

/** Onde pegar a máquina. */
const Pegar = ({ local }: { local: string }) => <span className={`of-pegar${local ? "" : " vazia"}`} data-teste="local">{local ? local.toUpperCase() : "sem local"}</span>;

/** Tela de quem trabalha na oficina: a máquina de agora e a sequência. Sem valores. */
export function Trabalho({ pessoa, blocos, fora, atual, hojeIso, falta, enviados, comecados }: { pessoa: Pessoa; blocos: Bloco[]; fora: Fora[]; atual: Item | null; hojeIso: string; falta: string | null; enviados: Item[]; /** Orçamentos desta pessoa começados e não finalizados. */ comecados: Item[] }) {
  const router = useRouter(), acao = useAcao(), { rodar, ocupado } = acao;
  const [janela, setJanela] = useState<{ tipo: "vista" | "terminar" | "parar" | "guardar" | "orcamento"; item: Item } | null>(null);
  const [indisponivel, setIndisponivel] = useState(false);
  const [motivo, setMotivo] = useState("");
  const itens = blocos.flatMap((b) => b.itens), proxima = atual ? null : itens.find((i) => i.orc?.estado !== "rascunho") ?? itens[0] ?? null;
  const abrirOrc = (item: Item) => setJanela({ tipo: "orcamento", item });
  // Começar ou retomar liga o cronômetro e já abre a tela; a máquina anterior pausa sozinha.
  const orcar = (item: Item) => (["nada", "rascunho"].includes(item.orc!.estado) ? rodar(() => insistir(() => comecarOrcamento(item.id, pessoa.id, item.plano)), () => abrirOrc(item)) : abrirOrc(item));
  const deAgora = (id: number) => [...(atual ? [atual] : []), ...comecados, ...itens].find((i) => i.id === id && i.t === "o");
  const naFila: NaFila[] = [...comecados.filter((c) => !itens.some((i) => i.k === c.k)), ...itens].map((i) => ({ k: i.k, id: i.id, n: i.os.n, maq: i.os.maq, tipo: NOME[i.t], quando: i.horario ? `${blocos.find((b) => b.itens.includes(i))?.titulo.split(":")[0].toLowerCase() ?? ""} ${i.horario}`.trim() : "", prazo: i.prazo, atrasado: i.atrasado, estado: i.orc?.relogio && !i.orc.relogio.desde ? "pausa" : "", pode: i.t === "o" && Boolean(i.orc) && !(atual && atual.t !== "o") }));
  const verbo = (i: Item) => (i.orc!.estado === "rascunho" || i.orc!.relogio ? "Retomar" : "Começar");
  // Sábado de manhã o Gabriel monta: a máquina dele abre como a dos técnicos.
  const tec = !pessoa.auxiliar, monta = tec || (atual ?? proxima)?.t === "m";
  const fechar = () => setJanela(null);
  // Busca pelo número da OS: filtra a sequência e, com 3 números ou mais, procura também fora dela.
  const [busca, setBusca] = useState(""), campo = useRef<HTMLInputElement>(null);
  const num = busca.replace(/\D/g, ""), limpar = () => { setBusca(""); campo.current?.focus(); };
  const vistos = num ? blocos.map((b) => ({ ...b, itens: b.itens.filter((i) => i.os.n.includes(num)) })).filter((b) => b.itens.length) : blocos;
  const outras = num.length >= 3 ? fora.filter((o) => o.n.includes(num)).slice(0, 8) : [];
  const limpa = (id: number, n: string) => <button type="button" className="of-b ok" disabled={ocupado} onClick={() => rodar(() => terminar(id, "l", pessoa.id), () => { if (num) limpar(); })} data-teste={`limpa-${n}`}>Está limpa</button>;
  return (
    <>
      {falta != null ? (
        <section className="of-cx"><h2>{pessoa.nome} não está disponível hoje</h2><p>{falta || "Sem motivo anotado."}</p><button type="button" className="of-b ok" disabled={ocupado} onClick={() => rodar(() => desfazerFalta(pessoa.id, hojeIso))}>Voltei</button></section>
      ) : monta && atual ? (
        atual.t === "m" ? <Servico key={atual.k} item={atual} acao={acao} abrir={(tipo) => setJanela({ tipo, item: atual })} /> : (
          <section className="of-cx k" data-teste="maquina-atual"><p className="of-s">{NOME[atual.t]} em andamento</p><h2 className="of-g">OS {atual.os.n}, {atual.os.maq}</h2><p>{atual.os.cli}</p><Pegar local={atual.local} />
            {atual.orc ? <><p className="orc-agora"><b><Cronometro relogio={atual.orc.relogio} /></b> de trabalho{atual.prazo && <>. Prazo do orçamento: <b className={atual.atrasado ? "of-r" : ""}>{atual.prazo}</b></>}</p><p className="of-s" data-teste="atual-horario">{maiuscula(atual.horario)}</p>
              <div className="of-acoes"><button type="button" className="of-b p gd" onClick={() => abrirOrc(atual)} data-teste="abrir-orcamento">Abrir o orçamento</button><button type="button" className="of-b gd" disabled={ocupado} onClick={() => rodar(() => pausarOrcamento(atual.id, pessoa.id, ""))} data-teste="pausar">Pausar</button></div></> : <>
            <p>Faça o orçamento como hoje, no Bling. Quando acabar, toque em Terminei.</p>
            <div className="of-acoes"><button type="button" className="of-b ok" disabled={ocupado} onClick={() => rodar(() => terminar(atual.id, atual.t, pessoa.id))} data-teste="terminei">Terminei o orçamento</button></div></>}</section>
        )
      ) : monta && proxima && (
        <section className={`of-cx k${proxima.critica ? " r" : ""}`} data-teste="proxima"><p className="of-s">Sua próxima máquina</p><h2 className="of-g">{NOME[proxima.t]}, OS {proxima.os.n}</h2><p><b>{proxima.os.maq}</b></p><p>{proxima.os.cli}. <b>{proxima.sub}</b></p>{proxima.t === "o" && proxima.prazo && <p>Prazo do orçamento: <b className={proxima.atrasado ? "of-r" : ""}>{proxima.prazo}</b></p>}<Pegar local={proxima.local} />
          <PecaACaminho item={proxima} />
          <div className="of-acoes"><button type="button" className="of-b p" disabled={ocupado} onClick={() => (proxima.orc ? orcar(proxima) : rodar(() => comecar(proxima.id, proxima.t, pessoa.id)))} data-teste="comecar">{proxima.orc ? verbo(proxima) : "Começar"}</button>
            {proxima.t === "m" && <button type="button" className="of-b" onClick={() => setJanela({ tipo: "vista", item: proxima })}>Abrir vista explodida</button>}
            {pessoa.id !== PESSOA_TESTE && <button type="button" className="of-b" onClick={() => setIndisponivel(true)}>Estou indisponível</button>}</div>
        </section>
      )}
      {comecados.length > 0 && <section className="of-cx" data-teste="orc-comecados"><h2>Orçamentos começados e não finalizados ({comecados.length})</h2>
        {comecados.map((i) => <div key={i.k} className="of-entre of-li" data-teste={`comecado-${i.os.n}`}><span><b>OS {i.os.n}</b>, {i.os.maq}<br /><span className="of-s"><Cronometro relogio={i.orc!.relogio} /> de trabalho{i.orc!.relogio?.pausas.length ? `. ${i.orc!.relogio.pausas.at(-1)!.motivo}` : ""}</span>{i.prazo && <span className={i.atrasado ? "of-r" : "of-s"}>. Prazo: {i.prazo}</span>}{i.orc!.falta.length > 0 && <><br /><span className="of-s">Falta: {i.orc!.falta.join(" ")}</span></>}</span><button type="button" className="of-b p" disabled={ocupado} onClick={() => orcar(i)} data-teste={`retomar-${i.os.n}`}>Retomar</button></div>)}</section>}
      <section className="of-cx" data-teste="sequencia"><div className="of-entre"><h2>Sua sequência</h2>{!tec && falta == null && pessoa.id !== PESSOA_TESTE && <button type="button" className="of-b" onClick={() => setIndisponivel(true)}>Estou indisponível</button>}</div>
        {!tec && <p className="of-s">Limpeza primeiro. A remontagem entra nos horários livres e não precisa lavar. Montagem, só no sábado de manhã.</p>}
        <div className="of-form of-buscaos" role="search"><input ref={campo} type="search" inputMode="numeric" autoComplete="off" aria-label="Buscar OS pelo número" placeholder="Buscar OS pelo número" value={busca} onChange={(e) => setBusca(e.target.value)} data-teste="busca-os" />{busca && <button type="button" className="of-b" onClick={limpar}>Limpar busca</button>}</div>
        {num && !vistos.length && !outras.length && <p data-teste="busca-nada">{num.length < 3 ? "Não está na sua sequência. Digite mais números para procurar nas outras." : `Não achei a OS ${num} entre as que estão em trabalho.`}</p>}
        {!blocos.length && !num && <p>Nada programado. Quando o PCP mandar, aparece aqui.</p>}
        {vistos.map((b) => (
          <div key={b.chave}><div className={`of-bl t-${b.t}`}>{b.titulo}, {b.ini} às {b.fim}</div>
            {b.itens.map((i) => (
              <div key={i.k} className={`of-seq${i.t === "l" && i.os.esperaLavar ? " pisca" : ""}`} data-teste={`seq-${i.os.n}`}>
                <div><b>OS {i.os.n}</b><Pegar local={i.local} /></div><Maquina maq={i.os.maq} marca={i.os.marca} />
                <span><b>{i.horario}</b> {i.os.maq}{i.t === "l" && i.os.esperaLavar && <><br /><b className="of-r">Só falta lavar para entrar na montagem</b></>}<br /><span className="of-s">{i.sub}</span>{i.t === "o" && i.prazo && <span className={i.atrasado ? "of-r" : "of-s"}>{i.sub && " · "}prazo {i.prazo}</span>}{i.critica && <span className="of-r"> · {i.critica}</span>}{i.falta.length > 0 && <span className="of-tg a">peça a caminho</span>}</span>
                {tec || i.t === "m" ? <span>{i.orc && i.k !== atual?.k && <button type="button" className="of-b" disabled={ocupado} onClick={() => orcar(i)} data-teste={`orcar-${i.os.n}`}>{verbo(i)}</button>} {i.fazendo ? <span className="of-tg o">fazendo agora</span> : i.k === proxima?.k ? <span className="of-tg o">próxima</span> : null}</span>
                  : i.t === "l" ? limpa(i.id, i.os.n)
                    : <button type="button" className="of-b ok" onClick={() => setJanela({ tipo: "guardar", item: i })}>Terminei</button>}
              </div>
            ))}
          </div>
        ))}
        {outras.length > 0 && <div data-teste="busca-fora"><h3>Fora da sua sequência</h3>
          {outras.map((o) => <div key={o.id} className="of-seq" data-teste={`fora-${o.n}`}><div><b>OS {o.n}</b><Pegar local={o.local} /></div><Maquina maq={o.maq} marca={o.marca} /><span>{o.maq}<br /><span className="of-s">{o.onde}</span></span>{!tec && o.lavar ? limpa(o.id, o.n) : <span />}</div>)}</div>}
      </section>
      {enviados.length > 0 && <section className="of-cx" data-teste="orc-enviados"><h2>Orçamentos concluídos</h2>
        {enviados.map((i) => <div key={i.k} className="of-entre of-li"><span><b>OS {i.os.n}</b>, {i.os.maq}<br /><span className={`of-tg ${i.orc!.estado === "divergente" ? "r" : "a"}`}>{i.orc!.estado === "divergente" ? "O consultor precisa conferir no Bling" : "Orçamento concluído — aguardando sincronização"}</span></span><button type="button" className="of-b" onClick={() => abrirOrc(i)}>Abrir</button></div>)}</section>}
      {janela?.tipo === "orcamento" && <Orcamento key={janela.item.id} id={janela.item.id} n={janela.item.os.n} pessoa={pessoa} prazo={janela.item.prazo} horarios={{ planejado: janela.item.orc?.relogio ? null : janela.item.plano, previsao: deAgora(janela.item.id)?.fazendo ? deAgora(janela.item.id)!.plano?.e ?? null : null }} fila={naFila} trocarPara={(o) => { const i = deAgora(o); if (i) orcar(i); }} fechar={() => { fechar(); router.refresh(); }} pronto={(texto) => { fechar(); acao.avisar(texto); router.refresh(); }} />}
      {janela?.tipo === "vista" && <Janela titulo={`OS ${janela.item.os.n}, vista explodida`} fechar={fechar} larga><VistaDaOs item={janela.item} acao={acao} /></Janela>}
      {janela?.tipo === "terminar" && <JanelaTerminar item={janela.item} pessoa={pessoa.id} acao={acao} fechar={fechar} />}
      {janela?.tipo === "parar" && <JanelaParar item={janela.item} pessoa={pessoa.id} acao={acao} fechar={fechar} />}
      {janela?.tipo === "guardar" && <JanelaGuardar item={janela.item} pessoa={pessoa.id} acao={acao} fechar={fechar} />}
      {indisponivel && (
        <Janela titulo="Estou indisponível hoje" fechar={() => setIndisponivel(false)}>
          <form onSubmit={(e) => { e.preventDefault(); rodar(() => marcarFalta(pessoa.id, hojeIso, motivo), () => setIndisponivel(false)); }}>
            <label htmlFor="of-motivo">Por quê?</label><textarea id="of-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} /><p className="of-s">O sistema refaz a programação do dia sem você.</p>
            <button className="of-b p" disabled={ocupado || !motivo.trim()}>Confirmar</button>
          </form>
        </Janela>
      )}
      {acao.balao}
    </>
  );
}

function PecaACaminho({ item, posicoes }: { item: Item; posicoes?: Record<string, string> }) {
  if (!item.falta.length) return null;
  return <div className="of-comb">{item.falta.map((f) => <p key={f.chave}><b>Falta {f.nome}{posicoes?.[f.chave] && `, posição ${posicoes[f.chave]}`}.</b> {f.chega ? `Está a caminho, chega em ${f.chega}.` : "Ainda sem hora para chegar."} Pode ir montando o resto.</p>)}</div>;
}

function useDetalhe(id: number) {
  const [d, setD] = useState<Detalhe | null>(null), [erro, setErro] = useState("");
  const ler = useCallback(() => abrirOs(id).then((r) => { if (r.detalhe) setD(r.detalhe); else setErro(r.erro ?? ""); }).catch(() => setErro("Não consegui abrir agora.")), [id]);
  useEffect(() => { void ler(); }, [ler]);
  return { d, erro, ler };
}

function Vista({ item, d, acao, ler }: { item: Item; d: Detalhe; acao: Acao; ler: () => void }) {
  const [pos, setPos] = useState(""), [texto, setTexto] = useState("");
  const { pecas } = item.os, daOs = useMemo(() => pecas.map((p) => ({ codigo: p.codigo, nome: p.nome })), [pecas]), hunter = useMemo<string[]>(() => [], []);
  return (
    <div>
      {d.versoes.length ? <><VistaColorida versoes={d.versoes} pecas={daOs} hunter={hunter} soDesenho />{!d.certeza && <p className="of-am">Modelo parecido. Confira se o desenho é desta máquina.</p>}</> : <p className="of-s">Ainda não temos o desenho desta máquina na Biblioteca.</p>}
      {d.anotacoes.map((a) => <div key={a.id} className="of-nota"><b>Peça {a.posicao}</b><p>{a.texto}</p><div className="of-entre"><small>{a.autor}, {a.em.slice(8, 10)}/{a.em.slice(5, 7)}</small><button type="button" className="of-ln" disabled={acao.ocupado} onClick={() => acao.rodar(() => apagarAnotacao(a.id), ler)}>Apagar</button></div></div>)}
      <form className="of-form" onSubmit={(e) => { e.preventDefault(); acao.rodar(() => anotarPeca(item.id, pos, texto), () => { setPos(""); setTexto(""); ler(); }); }}>
        <input className="q" aria-label="Número da peça no desenho" placeholder="Nº" value={pos} onChange={(e) => setPos(e.target.value)} data-teste="nota-pos" /><input aria-label="Anotação da peça" placeholder="Anotar nesta peça" value={texto} onChange={(e) => setTexto(e.target.value)} data-teste="nota-texto" />
        <button className="of-b" disabled={acao.ocupado || !pos.trim() || !texto.trim()}>Anotar</button>
      </form>
    </div>
  );
}
function VistaDaOs({ item, acao }: { item: Item; acao: Acao }) {
  const { d, erro, ler } = useDetalhe(item.id);
  return d ? <><PecaACaminho item={item} posicoes={d.posicoes} /><Vista item={item} d={d} acao={acao} ler={ler} /></> : <p className={erro ? "of-r" : "of-s"}>{erro || "Abrindo…"}</p>;
}

function Servico({ item, acao, abrir }: { item: Item; acao: Acao; abrir: (t: "terminar" | "parar") => void }) {
  const { d, erro, ler } = useDetalhe(item.id), { os } = item;
  return (
    <section className={`of-cx k${item.critica ? " r" : ""}`} data-teste="maquina-atual"><h2 className="of-g">OS {os.n}, {os.maq}</h2><p>{os.cli}. <b>{item.sub}</b></p><Pegar local={item.local} />
      <PecaACaminho item={item} posicoes={d?.posicoes} />
      {d?.combinado && <div className="of-comb"><b>Combinado com o cliente (comercial)</b><p>{d.combinado}</p></div>}
      <div className="of-duo">
        <div><h3>Peças a trocar</h3>
          {os.pecas.map((p) => <div key={p.chave} className="of-li"><b className="of-pos">{d?.posicoes[p.chave] ? `Posição ${d.posicoes[p.chave]}` : p.codigo || "Sem posição"}</b>, {p.nome}, {p.qtd} un.{p.tom && <><br /><span className={`of-tg${p.tom === "ok" ? "" : " a"}`}>{p.tom === "ok" && p.texto.startsWith("Hunter") ? "Seminova, do Hunter" : p.tom === "ok" && p.texto.startsWith("Compra") ? "Comprada" : p.texto}</span></>}</div>)}
          {!os.pecas.length && <p className="of-s">Esta OS não tem peça para trocar.</p>}
          {d?.problema && <><h3>Defeito contado pelo cliente</h3><p className="of-texto">{d.problema}</p></>}
          {d?.relatorio && <><h3>Relatório do orçamento</h3><p className="of-texto">{d.relatorio}</p></>}
        </div>
        {d ? <Vista item={item} d={d} acao={acao} ler={ler} /> : <p className={erro ? "of-r" : "of-s"}>{erro || "Abrindo o desenho…"}</p>}
      </div>
      <div className="of-acoes"><button type="button" className="of-b ok gd" onClick={() => abrir("terminar")} data-teste="terminei">Terminei</button><button type="button" className="of-b v gd" onClick={() => abrir("parar")} data-teste="parar">Parar</button></div>
    </section>
  );
}

function JanelaTerminar({ item, pessoa, acao, fechar }: { item: Item; pessoa: string; acao: Acao; fechar: () => void }) {
  const { d, erro } = useDetalhe(item.id), [testou, setTestou] = useState(false), [resp, setResp] = useState<Record<string, "tem" | "falta">>({});
  const ac = d?.acessorios ?? [], tudo = Boolean(d || erro) && testou && ac.every((a) => resp[a]);
  return (
    <Janela titulo={`Terminar a OS ${item.os.n}`} fechar={fechar}>
      <label className="of-ch lg"><input type="checkbox" checked={testou} onChange={(e) => setTestou(e.target.checked)} data-teste="testou" />Liguei e testei a máquina</label>
      <h3>Acessórios que o cliente deixou</h3>
      {!d && !erro && <p className="of-s">Abrindo…</p>}{erro && <p className="of-am">Não consegui ler os acessórios. Confira na etiqueta da entrada.</p>}
      {d && !ac.length && <p className="of-s">Nenhum acessório anotado na entrada.</p>}
      {ac.map((a) => <div key={a} className="of-entre of-li"><b>{a}</b><span className="of-acoes">{(["tem", "falta"] as const).map((r) => <label key={r} className="of-ch"><input type="radio" name={`ac-${a}`} checked={resp[a] === r} onChange={() => setResp({ ...resp, [a]: r })} />{r === "tem" ? "Está com a máquina" : "Faltando"}</label>)}</span></div>)}
      <div className="of-acoes"><button type="button" className="of-b ok" disabled={!tudo || acao.ocupado} data-teste="confirmar-fim" onClick={() => acao.rodar(() => terminar(item.id, "m", pessoa, { testou, faltaram: ac.filter((a) => resp[a] === "falta") }), fechar)}>Terminei</button></div>
    </Janela>
  );
}

function JanelaParar({ item, pessoa, acao, fechar }: { item: Item; pessoa: string; acao: Acao; fechar: () => void }) {
  const [motivo, setMotivo] = useState(""), [peca, setPeca] = useState(""), [texto, setTexto] = useState("");
  const comPeca = MOTIVO_COM_PECA.has(motivo);
  return (
    <Janela titulo={`Parar a OS ${item.os.n}`} fechar={fechar}>
      <h3>Por quê?</h3><div className="of-acoes">{MOTIVOS_PARADA.map((m) => <label key={m} className="of-ch"><input type="radio" name="motivo" checked={motivo === m} onChange={() => setMotivo(m)} />{m}</label>)}</div>
      {comPeca && <><h3>Qual peça?</h3><div className="of-acoes">{item.os.pecas.map((p) => <label key={p.chave} className="of-ch"><input type="radio" name="peca" checked={peca === p.chave} onChange={() => setPeca(p.chave)} />{p.nome}</label>)}</div></>}
      <label htmlFor="of-conte">Conte em uma frase o que aconteceu</label><textarea id="of-conte" value={texto} onChange={(e) => setTexto(e.target.value)} data-teste="parar-texto" />
      <div className="of-acoes"><button type="button" className="of-b v" disabled={acao.ocupado || !motivo || !texto.trim() || (comPeca && !peca)} data-teste="confirmar-parar" onClick={() => acao.rodar(() => parar(item.id, "m", pessoa, { motivo, texto, peca: comPeca ? peca : null }), fechar)}>Parar e avisar o PCP</button></div>
    </Janela>
  );
}

function JanelaGuardar({ item, pessoa, acao, fechar }: { item: Item; pessoa: string; acao: Acao; fechar: () => void }) {
  const [local, setLocal] = useState("");
  return (
    <Janela titulo={`OS ${item.os.n} remontada`} fechar={fechar}>
      <form onSubmit={(e) => { e.preventDefault(); acao.rodar(() => terminar(item.id, "r", pessoa, { local }), fechar); }}>
        <label htmlFor="of-local">Onde a máquina foi guardada?</label><div className="of-acoes"><input id="of-local" placeholder="Ex.: A3" value={local} onChange={(e) => setLocal(e.target.value)} /><button className="of-b ok" disabled={acao.ocupado || !local.trim()}>Terminei</button></div>
      </form>
    </Janela>
  );
}
