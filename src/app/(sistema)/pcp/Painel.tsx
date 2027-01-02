"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { chaveBling, GRUPOS, situacoesDoBling, temPicking, type Grupo, type OsVista } from "@/lib/oficina-visao";
import type { Tarefa } from "@/lib/conducao";
import type { Conducao } from "@/lib/conducao-servidor";
import type { Sugestao } from "@/lib/oficina";
import { avisarConsultor, compraUrgente, decidirPrazo, fecharSeparacao, lembrarMarcus, liberarSacola, liberarSemPeca, vigiarSugestoes } from "./acoes";
import { comprarDasOs } from "./compra/acoes";
import { Conduz } from "./Conduz";
import { CampoMandar, JanelaObs, JanelaOs, JanelaSeparar, useMandar } from "./Partes";
import { Baixas, type BaixaVista } from "./Baixas";
import { BotaoSacola } from "./BotaoSacola";
import { ChaveGelo, DadosGelo, JanelaGelo } from "./Gelo";
import { Bolsa, Chave, Maquina, Papel, useAcao, Vivo } from "./ui";

export type PrazoVista = { id: number; n: string; maq: string; marca: string; quer: string; motivo: string; espera: boolean; dia: string };
export type Aberta = { tipo: "os" | "obs" | "gelo"; id: number } | { tipo: "separar"; ids: number[] } | null;

export function Painel({ linhas, dias, prazos, sugestoes, maisSugestoes, mudar, avisadas, gestor, abrir, conducao, baixas }: {
  baixas: BaixaVista[];
  linhas: OsVista[]; dias: Record<string, string>; prazos: PrazoVista[]; sugestoes: (Sugestao & { saida: string })[]; maisSugestoes: number; mudar: { id: number; n: string; para: string }[]; avisadas: number[]; gestor: boolean; abrir: Aberta;
  /** null = o SQL do passo 2 ainda não foi rodado: vale o quadro de sugestões. */
  conducao: Conducao | null;
}) {
  const router = useRouter(), acao = useAcao(), { rodar, ocupado } = acao, entrega = useMandar(acao);
  const [filtro, setFiltro] = useState<Grupo>("todas");
  const [situacao, setSituacao] = useState<string | null>(null);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [aberta, setAberta] = useState<Aberta>(abrir);
  // Veio pelo botão Picking do Painel: tira o número do endereço, para atualizar a página não abrir a sacola de novo.
  useEffect(() => { if (window.location.search.includes("picking=")) window.history.replaceState(null, "", "/pcp"); }, []);

  // Os dois filtros valem juntos; "Todas" (em cima) tira os dois. Se a última OS da situação sair do painel, o filtro solta sozinho.
  const situacoes = situacoesDoBling(linhas), sitAtiva = situacoes.some((s) => s.chave === situacao) ? situacao : null;
  // A quantidade de cada botão é sempre a total: não muda com o outro filtro (gestor, 26/12/2026).
  const totalGrupo = (g: Grupo) => linhas.filter((l) => l.grupos.includes(g)).length;
  const daSituacao = linhas.filter((l) => !sitAtiva || chaveBling(l.bling) === sitAtiva);
  const lista = daSituacao.filter((l) => l.grupos.includes(filtro));
  const nomeGrupo = GRUPOS.find(([g]) => g === filtro)![1], nomeSit = situacoes.find((s) => s.chave === sitAtiva)?.nome;
  const semData = daSituacao.filter((l) => l.semData);
  const sel = linhas.filter((l) => marcadas.has(l.id));
  const doCorte = daSituacao.filter((l) => l.acao === "separar" && l.corte);
  const separar = sel.length ? sel.filter((l) => l.aSeparar) : doCorte;
  const comprar = sel.filter((l) => l.temCompra);
  const irCompra = (r: { lote?: number }) => router.push(`/pcp/compra${r.lote ? `?lote=${r.lote}` : ""}`);
  const atender = (s: Pick<Sugestao, "acao" | "id" | "n" | "lote">) => {
    if (s.acao === "separar") setAberta({ tipo: "separar", ids: [s.id] });
    else if (s.acao === "resolver") router.push("/pcp/parados");
    else if (s.acao === "mandar") entrega.mandar(s.n);
    else if (s.acao === "comprar") rodar(() => compraUrgente(s.id), irCompra);
    else if (s.acao === "lembrar") rodar(() => lembrarMarcus(s.lote!));
    else if (s.acao === "liberar") rodar(() => liberarSemPeca(s.id));
    else rodar(() => avisarConsultor(s.id));
  };
  const fazer = ({ abre }: Tarefa) => {
    if (abre.tipo === "separar") setAberta({ tipo: "separar", ids: abre.ids });
    else if (abre.tipo === "ir") router.push(abre.href);
    else if (abre.tipo === "comprar") rodar(() => comprarDasOs(abre.ids), irCompra);
    else atender(abre);
  };
  const grupos: { titulo: string; l: OsVista[] }[] = [];
  for (const l of lista) {
    const t = l.dia == null ? "Sem data de saída" : dias[l.dia];
    if (grupos.at(-1)?.titulo !== t) grupos.push({ titulo: t, l: [] });
    grupos.at(-1)!.l.push(l);
  }
  const osAberta = aberta && aberta.tipo !== "separar" ? linhas.find((l) => l.id === aberta.id) : undefined;

  return (
    <>
      <Vivo aoAtualizar={vigiarSugestoes} />
      {entrega.janela}
      {conducao && <Conduz d={conducao} gestor={gestor} acao={acao} atender={fazer} separar={(ids) => setAberta({ tipo: "separar", ids })} />}
      {(!conducao || gestor) && sugestoes.length > 0 && (
        <section className="of-fx" data-teste="ia-sugere">
          <h2><Chave />A IA sugere agora{maisSugestoes > 0 && <small>mais {maisSugestoes} depois destas</small>}</h2>
          {sugestoes.map((s) => (
            <div key={`${s.acao}${s.id}`} className={`of-fl${s.urgente ? " ur" : ""}`}>
              <button type="button" className="of-num" onClick={() => setAberta({ tipo: "os", id: s.id })}>{s.n}</button><span className="of-s">{s.saida}</span><span>{s.texto}</span>
              <button type="button" className="of-b p" disabled={ocupado} onClick={() => atender(s)}>{s.botao}</button>
            </div>
          ))}
        </section>
      )}
      <Baixas lista={baixas} gestor={gestor} acao={acao} />
      <CampoMandar acao={acao} />
      {mudar.length > 0 && (
        <section className="of-bling" data-teste="mudar-bling"><b>Falta mudar no Bling</b> {mudar.slice(0, 20).map((m) => <span key={m.id}>OS {m.n} para <b>{m.para}</b></span>)}{mudar.length > 20 && <span>e mais {mudar.length - 20}</span>}</section>
      )}
      {prazos.map((p) => (
        <section key={p.id} className="of-prazo" data-teste="prazo">
          <Maquina maq={p.maq} marca={p.marca} />
          <p><b>OS {p.n}</b> {p.maq}<br />quer {p.quer} <span className="of-tg r">não dá</span><small className="of-motivo">{p.motivo}</small></p>
          {gestor ? <>
            <button type="button" className="of-b p" disabled={ocupado} onClick={() => rodar(() => decidirPrazo(p.id, "alterar"))}>Pedir ao cliente {p.dia}: ninguém espera</button>
            <button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => decidirPrazo(p.id, "seguir"))}>Aceitar mesmo assim</button>
          </> : <span className="of-s">Esperando o Marcus decidir. As outras OS não mudaram.</span>}
        </section>
      ))}
      <div className="of-kp" role="group" aria-label="Filtrar as OS">
        {GRUPOS.map(([g, nome]) => <button key={g} type="button" className={`g-${g}`} aria-pressed={filtro === g && (g !== "todas" || !sitAtiva)} onClick={() => { setFiltro(g); if (g === "todas") setSituacao(null); }} data-teste={`filtro-${g}`}><b>{totalGrupo(g)}</b>{nome}</button>)}
      </div>
      {situacoes.length > 0 && (
        <div className="of-sit" role="group" aria-label="Filtrar pela situação no Bling" data-teste="situacoes-bling">
          <span className="of-s">Situação no Bling</span>
          <button type="button" aria-pressed={!sitAtiva} onClick={() => setSituacao(null)}><b>{linhas.length}</b>Todas as situações</button>
          {situacoes.map((s) => { const on = s.chave === sitAtiva; return <button key={s.chave} type="button" aria-pressed={on} title={on ? "Tirar o filtro" : undefined} onClick={() => setSituacao(on ? null : s.chave)}><b>{linhas.filter((l) => chaveBling(l.bling) === s.chave).length}</b>{s.nome}{on && <span aria-hidden="true">✕</span>}</button>; })}
        </div>
      )}
      {(separar.length > 0 || sel.length > 0) && (
        <div className="of-acoes">
          {separar.length > 0 && <button type="button" className="of-b p" onClick={() => setAberta({ tipo: "separar", ids: separar.slice(0, 30).map((l) => l.id) })} data-teste="separar-lote">Separar {separar.length > 1 ? `em lote: ${Math.min(30, separar.length)} OS` : `a OS ${separar[0].n}`}</button>}
          {comprar.length > 0 && <button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => comprarDasOs(comprar.map((l) => l.id)), irCompra)}>Pôr no lote de compra: {comprar.length} OS</button>}
          {sel.length > 0 && <button type="button" className="of-ln" onClick={() => setMarcadas(new Set())}>Desmarcar as {sel.length}</button>}
          {!sel.length && doCorte.length > 0 && <span className="of-s">as que ficam prontas nos próximos 3 dias</span>}
        </div>
      )}
      {filtro === "criticas" && lista.length > 0 && <p className="of-s">Fugiram do prazo. O comercial combina a nova data com o cliente e muda no Bling; aí a OS sai daqui sozinha.</p>}
      {filtro === "separar" && semData.length > 0 && <p className="of-r" data-teste="sem-data">{semData.length === 1 ? "1 aprovada sem data prevista" : `${semData.length} aprovadas sem data prevista`}: {semData.map((l) => l.n).join(", ")}. Sem a data a OS vai para o fim da fila: o comercial combina com o cliente e põe no Bling.</p>}
      {nomeSit && filtro !== "todas" && (
        <p className="of-s" data-teste="dois-filtros">{lista.length ? `${lista.length} OS` : "Nenhuma OS"} em <b>{nomeGrupo}</b> e <b>{nomeSit}</b> ao mesmo tempo. <button type="button" className="of-ln" onClick={() => setSituacao(null)}>Ver as {totalGrupo(filtro)} de {nomeGrupo}</button> <button type="button" className="of-ln" onClick={() => setFiltro("todas")}>Ver as {daSituacao.length} de {nomeSit}</button></p>
      )}
      {!lista.length && !(nomeSit && filtro !== "todas") && <section className="of-cx"><p>Nenhuma OS aqui agora.</p></section>}
      {grupos.map((g) => (
        <section key={g.titulo}>
          <h2 className="of-dia">{g.titulo} <small>{g.l.length} OS</small></h2>
          <div className="of-tab">
            {g.l.map((l) => (
              <div key={l.id} className={`of-po${l.critica ? " cr" : ""}`} data-teste={`os-${l.n}`}>
                <span className="of-pri"><ChaveGelo os={l} congela={l.congela} acao={acao} abrir={() => setAberta({ tipo: "gelo", id: l.id })} />{(l.aSeparar || l.temCompra || (l.st === "separar" && !l.esperaLavar && !l.completa)) && <input type="checkbox" aria-label={`Marcar a OS ${l.n}`} checked={marcadas.has(l.id)}
                  onChange={(e) => setMarcadas((m) => { const n = new Set(m); if (e.target.checked) n.add(l.id); else n.delete(l.id); return n; })} />}</span>
                <span className="of-hh"><button type="button" onClick={() => setAberta({ tipo: "os", id: l.id })}>{l.n}</button>{l.semData ? <small className="of-tg r">sem data prevista</small> : <small>{l.saida}</small>}</span>
                <Maquina maq={l.maq} marca={l.marca} />
                <span className="of-mc">{l.maq}<small>{l.cli}</small></span>
                <span className="of-hrs"><span><small>Lavagem</small>{l.lavagem}</span><span className={l.trabalho.prevista ? "prev" : ""}><small>{l.trabalho.rotulo}</small>{l.trabalho.texto}</span></span>
                <button type="button" className={`of-ob${l.obs ? " on" : ""}`} aria-label={`Observações do PCP na OS ${l.n}${l.obs ? `: ${l.obs}` : ""}`} title="Observações do PCP" onClick={() => setAberta({ tipo: "obs", id: l.id })}><Papel /></button>
                <span className={`of-q1${l.acao ? "" : ` si ${l.sit.tom}`}${l.sacolaVazia ? " vz" : ""}${l.gelo ? " gl" : ""}`}>
                  {l.sacola != null && l.st === "separar" && <button type="button" className="of-sq" aria-label={`Abrir a sacola S${l.sacola}: ${l.naSacola} de ${l.total} peças`} onClick={() => setAberta({ tipo: "separar", ids: [l.id] })}><Bolsa n={l.sacola} cheia={l.completa} /><small>{l.naSacola} de {l.total}</small></button>}
                  {l.st !== "separar" && (l.sacola != null || l.naSacola > 0) && <BotaoSacola id={l.id} os={l.n} n={l.sacola} cheia={l.completa} />}
                  {filtro === "criticas" && l.sacola == null && temPicking(l) && <button type="button" className="of-b p" onClick={() => setAberta({ tipo: "separar", ids: [l.id] })} data-teste="critica-separar">{l.acao === "conferir" ? "Conferir peças" : "Separar"}</button>}
                  {l.gelo ? <><DadosGelo gelo={l.gelo} /><button type="button" className="of-b" onClick={() => setAberta({ tipo: "gelo", id: l.id })} data-teste={`gelo-mudar-${l.n}`}>Mudar o prazo</button></> : filtro === "criticas" ? (avisadas.includes(l.id) ? <span className="of-st">Nova data pedida<small>o comercial combina com o cliente</small></span>
                    : <button type="button" className="of-b v" disabled={ocupado} onClick={() => rodar(() => avisarConsultor(l.id))} data-teste="nova-data">Pedir nova data ao comercial</button>)
                    : l.acao === "separar" || l.acao === "continuar" || l.acao === "conferir" ? <button type="button" className="of-b p" onClick={() => setAberta({ tipo: "separar", ids: [l.id] })}>{l.acao === "separar" ? "Separar" : l.acao === "conferir" ? "Conferir peças" : "Continuar a separar"}</button>
                    : l.acao === "mandar" ? <button type="button" className="of-b ok" disabled={ocupado} onClick={() => entrega.mandar(l.n)}>Entregar à oficina</button>
                    : l.acao === "resolver" ? <button type="button" className="of-b v" onClick={() => router.push("/pcp/parados")}>Resolver o conserto parado</button>
                    : <span className="of-st">{l.sit.texto}{l.sit.detalhe && <small>{l.sit.detalhe}</small>}</span>}
                  {l.sacolaVazia && <button type="button" className="of-b of-lib" disabled={ocupado} onClick={() => rodar(() => liberarSacola(l.id))} data-teste="lista-liberar">Liberar a sacola S{l.sacola}, vazia</button>}
                </span>
              </div>
            ))}
          </div>
        </section>
      ))}
      {osAberta && aberta?.tipo === "os" && <JanelaOs os={osAberta} acao={acao} fechar={() => setAberta(null)} congelar={() => setAberta({ tipo: "gelo", id: osAberta.id })} separar={() => setAberta({ tipo: "separar", ids: [osAberta.id] })} />}
      {osAberta && aberta?.tipo === "gelo" && <JanelaGelo os={osAberta} acao={acao} fechar={() => setAberta(null)} />}
      {osAberta && aberta?.tipo === "obs" && <JanelaObs os={osAberta} acao={acao} fechar={() => setAberta(null)} />}
      {aberta?.tipo === "separar" && <JanelaSeparar ids={aberta.ids} acao={acao} fechar={() => { const ids = aberta.ids; setAberta(null); setMarcadas(new Set()); router.refresh(); acao.rodar(() => fecharSeparacao(ids)); }} />}
      {acao.balao}
    </>
  );
}
