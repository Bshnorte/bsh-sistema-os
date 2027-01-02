"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Etapa } from "@/lib/andamento";
import { achar, acharOs } from "@/lib/busca-pcp";
import { duracao, hora, NOME_TIPO, type Tipo } from "@/lib/oficina";
import { temPicking, type OsVista } from "@/lib/oficina-visao";
import { FILTROS, type Barra, type DiaPessoa, type Filtro, type Intencao, type LinhaOs, type LinhaPessoa, type Sinal, type Vencida } from "@/lib/programacao";
import { fecharSeparacao, liberarSemPeca } from "../acoes";
import { Cadeado, CorpoEfeito, useMudar } from "../Efeito";
import { JanelaOs, JanelaSeparar, useMandar } from "../Partes";
import { BotaoSacola } from "../BotaoSacola";
import { ChaveGelo, DadosGelo, JanelaGelo } from "../Gelo";
import { Janela, useAcao, Vivo } from "../ui";
import { encerrarPedido, mandarDatas, mudar, type Janela as DadosEfeito } from "./acoes";
import { Busca, Selo } from "./Busca";

// Programação nova (gestor, 26/12/2026, protótipo final v2): linha do tempo por pessoa, três sinais, cadeado, efeito
// antes de valer, lista de OS e busca. Arrastar é só com o mouse; no toque, abra a OS e escolha o dia.

export type AgoraPessoa = { id: string; nome: string; faz: string; os: { id: number; n: string; maq: string; texto: string; pct: number } | null; depois: string; livre: string };
export type Pendencia = {
  chave: string; os: { id: number; n: string } | null; titulo: string; texto: string; urgente: boolean; botao: string;
  acao: { tipo: "ver" | "encerrar"; id: number } | { tipo: "ir"; href: string } | { tipo: "mudar"; i: Intencao } | { tipo: "datas" } | { tipo: "filtro"; f: Filtro };
};
type DiaTela = { dia: number; iso: string; nome: string };

const INI = 460, ALMOCO = 720, VOLTA = 780, FIM = 1020;
const X = (m: number) => ((m - INI) / (FIM - INI)) * 100, larg = (a: number, b: number) => ((b - a) / (FIM - INI)) * 100;
const classe = (s: Sinal, velha: boolean) => (velha ? " dv" : s === "espera" ? " cr" : s === "folga" ? " fo" : "");
const mai = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
/** O servidor abre até 30 sacolas por vez (`abrirSeparacao`). */
const MAX_LOTE = 30;
const TIPOS: Tipo[] = ["m", "o", "l", "r"];

export function Programacao({ linhas, soNaBusca, andamentos, vistas, agoraPessoas, prontas, pendencias, tempo, dias, hoje, agora, vencidas, cadeados, abrirDatas }: {
  linhas: LinhaOs[]; /** Impedida e pronta: só a busca acha. */ soNaBusca: LinhaOs[]; andamentos: Record<number, Etapa[]>; vistas: Record<number, OsVista>; agoraPessoas: AgoraPessoa[]; prontas: { n: number; min: number }; pendencias: Pendencia[]; tempo: LinhaPessoa[]; dias: DiaTela[]; hoje: number; agora: number; vencidas: Vencida[]; cadeados: string[]; abrirDatas: boolean;
}) {
  const router = useRouter(), acao = useAcao(), { rodar, ocupado, avisar } = acao, mud = useMudar(acao), entrega = useMandar(acao);
  const [aberta, setAberta] = useState<number | null>(null), [separando, setSeparando] = useState<number[] | null>(null), [gelando, setGelando] = useState<number | null>(null), [falta, setFalta] = useState(false), [datas, setDatas] = useState<number | "todas" | null>(abrirDatas ? "todas" : null);
  const [dia, setDia] = useState<number | "semana">(dias[0]?.dia ?? hoje), [filtro, setFiltro] = useState<Filtro>("todas"), [texto, setTexto] = useState(""), [tudo, setTudo] = useState(false), [todasPend, setTodasPend] = useState(false);
  // "A separar": o PCP marca as que quer separar agora (gestor, 28/12/2026). A busca só esconde linhas: as marcas ficam.
  const [marcadas, setMarcadas] = useState<number[]>([]), [qual, setQual] = useState("");
  const lista = useRef<HTMLElement>(null);
  // Veio da tarefa do Painel: tira o pedido do endereço, para atualizar a página não abrir a janela de novo.
  useEffect(() => { if (window.location.search.includes("abrir=")) window.history.replaceState(null, "", "/pcp/programacao"); }, []);

  const acha = texto.trim() ? achar(linhas, texto) : [], daBusca = acha.length ? new Set(acha.map((l) => l.id)) : null;
  const passa = (id: number) => { const l = linhas.find((x) => x.id === id); return Boolean(l && l.filtros.includes(filtro) && (!daBusca || daBusca.has(id))); };
  const apagado = filtro !== "todas" || daBusca ? (id: number) => (passa(id) ? "" : " fora") : () => "";
  const noFiltro = linhas.filter((l) => l.filtros.includes(filtro) && (!daBusca || daBusca.has(l.id))), aSeparar = filtro === "separar", vis = aSeparar ? acharOs(noFiltro, qual) : filtro === "orcar" ? [...noFiltro].sort((a, b) => (a.inicio ?? 9e15) - (b.inicio ?? 9e15)) : noFiltro;
  // Quem saiu de "A separar" enquanto a tela estava aberta deixa de contar.
  const podeMarcar = (l: LinhaOs) => l.filtros.includes("separar") && Boolean(vistas[l.id] && temPicking(vistas[l.id])), sel = linhas.filter((l) => marcadas.includes(l.id) && podeMarcar(l)), todasAVista = tudo || aSeparar;
  const marcar = (id: number, sim: boolean) => setMarcadas(() => { const m = sel.map((l) => l.id).filter((x) => x !== id); return sim && m.length < MAX_LOTE ? [...m, id] : m; });
  const foraDaLista = aSeparar && qual.trim() && !vis.length ? linhas.find((l) => l.n === qual.trim()) : undefined;
  /** Enter na busca marca a OS, se só sobrou ela, e limpa o campo para a próxima. */
  const marcarAchada = () => { const l = vis.find((x) => x.n === qual.trim()) ?? (vis.length === 1 ? vis[0] : undefined); if (qual.trim() && l && podeMarcar(l) && (sel.length < MAX_LOTE || marcadas.includes(l.id))) { marcar(l.id, true); setQual(""); } };
  const diaAtual = dia === "semana" || dias.some((d) => d.dia === dia) ? dia : dias[0]?.dia ?? hoje;

  const irLista = (f: Filtro) => { setFiltro(f); setTexto(""); setQual(""); setTudo(false); lista.current?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const mandar = (id: number) => { const l = linhas.find((x) => x.id === id); if (l) entrega.mandar(l.n); };
  const fazer = (l: LinhaOs) => {
    if (l.acao?.tipo === "mandar") mandar(l.id);
    else if (l.acao?.tipo === "separar") setSeparando([l.id]);
    else if (l.acao?.tipo === "liberar") rodar(() => liberarSemPeca(l.id));
    else if (l.acao?.tipo === "datas") setDatas(l.id);
    else if (l.acao) mud.pedir({ tipo: "frente", id: l.id, sim: true });
  };
  const atender = ({ acao: a }: Pendencia) => {
    if (a.tipo === "ver") mud.abrirPedido(a.id);
    else if (a.tipo === "encerrar") rodar(() => encerrarPedido(a.id));
    else if (a.tipo === "ir") router.push(a.href);
    else if (a.tipo === "mudar") mud.pedir(a.i);
    else if (a.tipo === "datas") setDatas("todas");
    else if (a.tipo === "filtro") irLista(a.f);
  };
  const { pegar, arrastando, dica } = useArrastar({ tempo, hoje, agora, ocupado, avisar, soltar: mud.pedir });
  const vista = aberta != null ? vistas[aberta] : undefined, linha = aberta != null ? linhas.find((l) => l.id === aberta) : undefined;
  const chave = (id: number) => vistas[id] && <ChaveGelo os={vistas[id]} congela={vistas[id].congela} acao={acao} abrir={() => setGelando(id)} />;
  const pend = todasPend ? pendencias : pendencias.slice(0, 4);

  return (
    <>
      <Vivo />
      {entrega.janela}
      <Busca chave={chave} linhas={[...linhas, ...soNaBusca]} andamentos={andamentos} texto={texto} mudar={setTexto} abrir={setAberta} fazer={fazer} liberar={(id) => rodar(() => liberarSemPeca(id))} mandar={mandar} ocupado={ocupado} />
      <section className="of-cx of-ago" aria-label="Oficina agora" data-teste="agora">
        {agoraPessoas.map((a) => (
          <div key={a.id}><small>{a.nome}, {a.faz}</small>
            {a.os && <><p><button type="button" className="of-num" onClick={() => setAberta(a.os!.id)}>{a.os.n}</button> {a.os.maq}</p><small>{a.os.texto}</small><Fio p={a.os.pct} /></>}
            {a.depois && <small>{a.depois}</small>}{a.livre && <small>{a.livre}</small>}
          </div>
        ))}
        <div><small>Prontas para montar</small><p><b>{duracao(prontas.min)}</b> em {prontas.n} OS</p><small>lavadas e com peça, ou liberadas</small></div>
      </section>
      <div className={`of-duas${pendencias.length ? "" : " so"}`}>
        <div>
          <section className={`of-cx${arrastando ? " of-arrastando" : ""}`} data-teste="quadro">
            <div className="of-entre">
              <span className="of-dias" role="group" aria-label="Dia">{dias.map((d) => <button key={d.dia} type="button" className={`of-b${diaAtual === d.dia ? " on" : ""}`} aria-pressed={diaAtual === d.dia} data-dia={d.dia} onClick={() => setDia(d.dia)}>{mai(d.nome)}</button>)}<button type="button" className={`of-b${diaAtual === "semana" ? " on" : ""}`} aria-pressed={diaAtual === "semana"} onClick={() => setDia("semana")} data-teste="semana">Semana</button></span>
              <span className="of-acoes">
                {cadeados.length > 0 && <span className="of-s"><Cadeado /> {cadeados.length === 1 ? "1 cadeado" : `${cadeados.length} cadeados`} <button type="button" className="of-ln" disabled={ocupado} onClick={() => mud.pedir({ tipo: "soltar", ks: cadeados })} data-teste="soltar-todos">Soltar{cadeados.length > 1 ? " todos" : ""}</button></span>}
                <button type="button" className="of-b" disabled={ocupado || !mud.desfazer} onClick={() => mud.desfazer?.()} data-teste="desfazer">Desfazer</button>
                <button type="button" className="of-b" onClick={() => setFalta(true)} data-teste="faltas">Marcar falta</button>
              </span>
            </div>
            {diaAtual === "semana" ? <Semana tempo={tempo} dias={dias} abrir={setAberta} pegar={pegar} apagado={apagado} desfazer={(chave) => mud.pedir({ tipo: "desfalta", chave })} />
              : <UmDia tempo={tempo} dia={diaAtual} hoje={hoje} agora={agora} abrir={setAberta} pegar={pegar} apagado={apagado} desfazer={(chave) => mud.pedir({ tipo: "desfalta", chave })} />}
            <p className="of-leg">{TIPOS.map((t) => <span key={t}><i className={`t-${t}`} />{NOME_TIPO[t]}</span>)}<span className="of-r">contorno vermelho: cliente vai esperar</span><span className="of-am">contorno laranja: sem folga</span><span>pontilhada: prevista</span><span>cinza: data vencida</span><span className="of-soMouse">Arraste para mudar. A OS arrastada fica com cadeado até as 17h do dia; as outras se ajustam.</span></p>
          </section>
          <section className="of-cx" ref={lista} data-teste="lista">
            <div className="of-fls" role="group" aria-label="Filtrar as OS">{FILTROS.map(([f, nome]) => { const n = linhas.filter((l) => l.filtros.includes(f)).length; return <button key={f} type="button" className={`of-b${filtro === f ? " on" : ""}${n && f === "espera" ? " ve" : n && f === "folga" ? " am" : ""}`} aria-pressed={filtro === f} onClick={() => { setFiltro(f); setTudo(false); }} data-teste={`filtro-${f}`}>{nome}<i>{n}</i></button>; })}</div>
            {filtro === "velha" && <p className="of-s">Ficam no fim da fila e fora de Cliente vai esperar e Sem folga até o cliente aceitar uma nova data. {vencidas.length > 0 && <button type="button" className="of-ln" onClick={() => setDatas("todas")}>Escolher as datas</button>}</p>}
            {aSeparar && (
              <form className="of-marcar" role="search" onSubmit={(e) => { e.preventDefault(); marcarAchada(); }} data-teste="marcar-separar">
                <input type="search" autoComplete="off" maxLength={60} aria-label="Buscar a OS em A separar" placeholder="Buscar a OS. Enter marca" value={qual} onChange={(e) => setQual(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setQual(""); }} data-teste="separar-busca" />
                {sel.length > 0 ? <>
                  <button type="button" className="of-b p" disabled={ocupado} onClick={() => setSeparando(sel.map((l) => l.id))} data-teste="separar-marcadas">{sel.length === 1 ? `Separar a OS ${sel[0].n}` : `Separar as ${sel.length} marcadas`}</button>
                  <button type="button" className="of-ln" onClick={() => setMarcadas([])} data-teste="desmarcar">Desmarcar</button>
                  <span className="of-s" data-teste="marcadas">{sel.map((l) => l.n).join(", ")}{sel.length >= MAX_LOTE && `. Até ${MAX_LOTE} por vez.`}</span>
                </> : <span className="of-s">Marque as OS que quer separar agora.</span>}
              </form>
            )}
            {!vis.length ? <p>{foraDaLista ? `A OS ${foraDaLista.n} não está em A separar${foraDaLista.situacao ? `: ${foraDaLista.situacao}` : ""}.` : aSeparar && qual.trim() ? "Nenhuma OS em A separar com essa busca." : "Nenhuma OS aqui."}</p>
              : <Tabela l={todasAVista ? vis : vis.slice(0, 10)} abrir={setAberta} fazer={fazer} ocupado={ocupado} chave={chave} gelo={(id) => vistas[id]?.gelo ?? null} prazo={setGelando} marca={aSeparar ? { pode: podeMarcar, sim: (id) => sel.some((l) => l.id === id), cheio: sel.length >= MAX_LOTE, mudar: marcar } : undefined} />}
            {vis.length > 10 && !aSeparar && <button type="button" className="of-ln" onClick={() => setTudo(!tudo)} data-teste="mostrar-todas">{tudo ? "Mostrar menos" : `Mostrar as ${vis.length}`}</button>}
          </section>
        </div>
        {pendencias.length > 0 && (
          <aside className="of-cx of-pend" aria-label="Pendências da programação" data-teste="pendencias">
            <h2>Pendências <span className="of-tg">{pendencias.length}</span></h2>
            {pend.map((p) => (
              <div key={p.chave} className={p.urgente ? "ur" : ""}><p>{p.os && <button type="button" className="of-num" onClick={() => setAberta(p.os!.id)}>{p.os.n}</button>}{p.titulo && <b>{p.titulo}</b>} {p.texto}</p><button type="button" className={`of-b${p.urgente ? " p" : ""}`} disabled={ocupado} onClick={() => atender(p)}>{p.botao}</button></div>
            ))}
            {pendencias.length > 4 && <button type="button" className="of-ln" onClick={() => setTodasPend(!todasPend)}>{todasPend ? "Mostrar só 4" : `Ver mais ${pendencias.length - 4}`}</button>}
          </aside>
        )}
      </div>
      {arrastando && <div className="of-fant" ref={dica} />}
      {gelando != null && vistas[gelando] && <JanelaGelo key={gelando} os={vistas[gelando]} acao={acao} fechar={() => setGelando(null)} />}
      {vista ? <JanelaOs key={vista.id} os={vista} acao={acao} mud={mud} fechar={() => setAberta(null)} mudar={vista.st !== "orcar"} impedir congelar={() => { setGelando(vista.id); setAberta(null); }} separar={() => { setSeparando([vista.id]); setAberta(null); }} extra={linha && <Horario l={linha} tempo={tempo} dias={dias} pedir={mud.pedir} fechar={() => setAberta(null)} ocupado={ocupado} />} /> : mud.janela}
      {separando != null && <JanelaSeparar ids={separando} acao={acao} fechar={() => { const ids = separando; setSeparando(null); setMarcadas((m) => m.filter((id) => !ids.includes(id))); router.refresh(); rodar(() => fecharSeparacao(ids)); }} />}
      {falta && <Falta tempo={tempo} dias={dias} hoje={hoje} agora={agora} fechar={() => setFalta(false)} acao={acao} registrar={mud.valer} />}
      {datas != null && vencidas.length > 0 && <Datas l={datas === "todas" ? vencidas : vencidas.filter((v) => v.id === datas)} hojeIso={new Date(hoje * 86400000).toISOString().slice(0, 10)} acao={acao} fechar={() => setDatas(null)} />}
      {acao.balao}
    </>
  );
}

const Fio = ({ p }: { p: number }) => <span className={`of-fio${p > 90 ? " lot" : ""}`}><i style={{ width: `${p}%` }} /></span>;
type Pegar = (e: React.PointerEvent, b: Barra) => void;
type Ver = { tempo: LinhaPessoa[]; abrir: (id: number) => void; pegar: Pegar; apagado: (id: number) => string; desfazer: (chave: string) => void };
const Fora = ({ d, desfazer }: { d: DiaPessoa; desfazer: Ver["desfazer"] }) => (d.falta ? <small className="of-r">{d.falta.texto} <button type="button" className="of-ln" onClick={() => desfazer(d.falta!.chave)}>desfazer</button></small> : null);
const Prevista = ({ p, abrir, apagado }: { p: DiaPessoa["previstas"][number]; abrir: Ver["abrir"]; apagado: Ver["apagado"] }) => <button type="button" className={`of-gh${classe(p.sinal, p.velha)}${apagado(p.id)}`} title={p.maq} onClick={() => abrir(p.id)}>{p.n} {p.texto}</button>;

function UmDia({ tempo, dia, hoje, agora, abrir, pegar, apagado, desfazer }: Ver & { dia: number; hoje: number; agora: number }) {
  return (
    <div className="of-grade" data-teste="um-dia">
      <div className="of-eixo" aria-hidden="true"><span /><div>{[8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map((h) => <span key={h} style={{ left: `${Math.min(98.5, X(h * 60))}%` }}>{h}h</span>)}</div></div>
      {tempo.map((p) => {
        const d = p.dias.find((y) => y.dia === dia);
        return d && (
          <div key={p.id} className="of-lin" data-teste={`linha-${p.id}`}>
            <div className="q"><b>{p.nome}</b><small>{d.cap ? `${d.usado ? duracao(d.usado) : "livre"} de ${duracao(d.cap)}` : d.falta ? "" : d.folga ? "folga" : "não trabalha"}</small><Fora d={d} desfazer={desfazer} />{d.cap > 0 && <Fio p={d.pct} />}</div>
            <div>
              <div className="of-pista" data-pista={p.id} data-d={dia}>
                {d.cap > 0 && <i className="alm" style={{ left: `${X(ALMOCO)}%`, width: `${larg(ALMOCO, VOLTA)}%` }} />}
                {d.falta && <i className="aus" style={{ left: `${X(Math.max(d.falta.de, INI))}%`, width: `${larg(Math.max(d.falta.de, INI), Math.min(d.falta.ate, FIM))}%` }} />}
                {d.feitas.map((f, i) => <span key={i} className={`of-br ft t-${f.t}`} style={{ left: `${X(f.de)}%`, width: `${larg(f.de, f.ate)}%` }} title={`${f.n}, ${NOME_TIPO[f.t]} feita`}><b>{f.n}</b><small>feita</small></span>)}
                {d.barras.map((b) => (
                  <button key={b.k} type="button" className={`of-br t-${b.t}${classe(b.sinal, b.velha)}${b.fazendo ? " fz" : ""}${apagado(b.id)}`} style={{ left: `${X(b.de)}%`, width: `${Math.max(1.2, larg(b.de, b.ate))}%` }} title={b.dica} onPointerDown={(e) => pegar(e, b)} onClick={() => abrir(b.id)} data-k={b.k} data-teste={`barra-${b.n}`}>
                    <b>{b.n}</b><span className="h">{b.fazendo ? "agora" : hora(b.de)}</span><small>{b.maq}</small>{b.preso && <Cadeado />}
                  </button>
                ))}
                {!d.barras.length && !d.feitas.length && d.cap > 0 && <span className="vz">livre</span>}
                {dia === hoje && agora > INI && agora < FIM && <i className="ag" style={{ left: `${X(agora)}%` }} />}
              </div>
              {d.previstas.length > 0 && <div className="of-prv"><small>previstas, falta lavar ou peça:</small>{d.previstas.map((y) => <Prevista key={y.id} p={y} abrir={abrir} apagado={apagado} />)}</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Semana({ tempo, dias, abrir, pegar, apagado, desfazer }: Ver & { dias: DiaTela[] }) {
  return (
    <div className="of-sem" style={{ gridTemplateColumns: `92px repeat(${dias.length}, minmax(0, 1fr))` }} data-teste="visao-semana">
      <div className="h" />{dias.map((d) => <div key={d.dia} className="h">{mai(d.nome)}</div>)}
      {tempo.map((p) => [
        <div key={p.id} className="n"><b>{p.nome}</b></div>,
        ...p.dias.map((d) => (
          <div key={`${p.id}${d.dia}`} className="c" data-cel={p.id} data-d={d.dia} data-nome={mai(dias.find((y) => y.dia === d.dia)?.nome ?? "")}>
            {d.cap > 0 ? <Fio p={d.pct} /> : !d.falta && <small>{d.folga ? "folga" : "não trabalha"}</small>}<Fora d={d} desfazer={desfazer} />
            {d.barras.map((b) => <button key={b.k} type="button" className={`of-cs t-${b.t}${classe(b.sinal, b.velha)}${apagado(b.id)}`} title={b.dica} onPointerDown={(e) => pegar(e, b)} onClick={() => abrir(b.id)} data-k={b.k}>{b.n}{b.preso && <Cadeado />}</button>)}
            {d.previstas.map((y) => <Prevista key={y.id} p={y} abrir={abrir} apagado={apagado} />)}
          </div>
        )),
      ])}
    </div>
  );
}

const temSacola = (o: LinhaOs) => o.sacola != null || Boolean(o.pecas?.[0]);
type Marca = { pode: (l: LinhaOs) => boolean; sim: (id: number) => boolean; cheio: boolean; mudar: (id: number, sim: boolean) => void };
function Tabela({ l, abrir, fazer, ocupado, marca, chave, gelo, prazo }: { chave: (id: number) => React.ReactNode; gelo: (id: number) => OsVista["gelo"]; prazo: (id: number) => void; l: LinhaOs[]; abrir: (id: number) => void; fazer: (l: LinhaOs) => void; ocupado: boolean; marca?: Marca }) {
  const nada = <span className="of-s">–</span>;
  return (
    <table className="of-tb">
      <thead><tr><th>OS</th><th>Máquina</th><th>Local e sacola</th><th>Lavada</th><th>Peças</th><th>Cliente vem</th><th>Fica pronta</th><th><span className="of-oculto">O que fazer</span></th></tr></thead>
      <tbody>{l.map((o) => (
        <tr key={o.id} className={classe(o.sinal, Boolean(o.velha)).trim()} data-teste={`linha-os-${o.n}`}>
          <td><span className="of-pri">{chave(o.id)}{marca?.pode(o) && <label className="of-mk"><input type="checkbox" aria-label={`Marcar a OS ${o.n} para separar`} checked={marca.sim(o.id)} disabled={marca.cheio && !marca.sim(o.id)} onChange={(e) => marca.mudar(o.id, e.target.checked)} /></label>}<button type="button" className="of-num" onClick={() => abrir(o.id)}>{o.n}</button></span></td>
          <td>{o.maq}<small>{o.cli}</small></td>
          <td data-l="Local">{o.local ? <b>{o.local}</b> : <span className="of-s">sem local</span>}{temSacola(o) && <BotaoSacola id={o.id} os={o.n} n={o.sacola} cheia={Boolean(o.pecas && o.pecas[0] >= o.pecas[1])} />}</td>
          <td data-l="Lavada">{o.lavada == null ? nada : o.lavada ? <span className="of-o">✓<span className="of-oculto"> sim</span></span> : <span className="of-s">não</span>}</td>
          <td data-l="Peças">{!o.pecas ? nada : o.pecas[0] >= o.pecas[1] ? <span className="of-o">✓<span className="of-oculto"> completas</span></span> : `${o.pecas[0]} de ${o.pecas[1]}`}</td>
          <td data-l="Cliente vem">{o.velha ? (o.velha.proposta ? <>proposta {o.velha.proposta}<small>esperando o consultor</small></> : <>venceu há {o.velha.dias} dias<small>era {o.velha.era}</small></>) : o.vem || nada}</td>
          <td data-l="Fica pronta">{o.pronta ? <span className={o.prevista ? "of-s" : ""}>{o.pronta}</span> : nada} <Selo l={o} /></td>
          <td>{gelo(o.id) ? <><DadosGelo gelo={gelo(o.id)!} /><button type="button" className="of-b" onClick={() => prazo(o.id)}>Mudar o prazo</button></> : o.acao ? <button type="button" className="of-b" disabled={ocupado} onClick={() => fazer(o)}>{o.acao.texto}</button> : <span className="of-s">{o.situacao}</span>}{o.sit && o.acao && <small>{o.sit}</small>}{o.filtros.includes("orcar") && o.porque && <small data-teste={`porque-${o.n}`}>{o.porque}</small>}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

/** Dentro da OS: o horário dela, o cadeado, quem faz e o dia. */
function Horario({ l, tempo, dias, pedir, fechar, ocupado }: { l: LinhaOs; tempo: LinhaPessoa[]; dias: DiaTela[]; pedir: (i: Intencao, depois?: () => void) => void; fechar: () => void; ocupado: boolean }) {
  const s = l.slot;
  if (!s) return l.servicos.length ? <p className="of-s">{l.servicos.join(". ")}.</p> : null;
  const t = s.k[0] as Tipo, pode = (q: string, d: number) => Boolean(tempo.find((p) => p.id === q)?.dias.find((y) => y.dia === d)?.aceita.includes(t)), ir = (i: Intencao) => pedir(i, fechar);
  const quem = tempo.filter((p) => p.id === s.q || pode(p.id, s.dia));
  return (
    <section className="of-hor" data-teste="horario">
      <h3>Horário</h3>
      <p>{l.servicos.join(". ")}. <Selo l={l} /></p>
      <div className="of-acoes"><span className="of-s"><Cadeado /> {s.preso ? (s.ate ? `Veio do arraste. Solta sozinho ${s.ate} às 17h.` : "Fixo até alguém soltar.") : "Sem cadeado: o sistema ajusta o horário."}</span>
        {(!s.preso || s.ate) && <button type="button" className="of-b" disabled={ocupado} onClick={() => ir({ tipo: "fixar", k: s.k })} data-teste="fixar">{s.preso ? "Manter fixo" : "Fixar neste horário"}</button>}
        {s.preso && <button type="button" className="of-b" disabled={ocupado} onClick={() => ir({ tipo: "soltar", ks: [s.k] })} data-teste="soltar">Soltar</button>}
      </div>
      {quem.length > 1 && <div className="of-acoes"><span className="of-s">Quem faz</span>{quem.map((p) => <button key={p.id} type="button" className={`of-b${p.id === s.q ? " on" : ""}`} aria-pressed={p.id === s.q} disabled={ocupado} onClick={() => p.id !== s.q && ir({ tipo: "dia", k: s.k, q: p.id, d: s.dia })}>{p.nome}</button>)}</div>}
      <div className="of-acoes"><span className="of-s">Dia</span>{dias.flatMap((d) => { const q = pode(s.q, d.dia) ? s.q : tempo.find((p) => pode(p.id, d.dia))?.id; return q ? [<button key={d.dia} type="button" className={`of-b${d.dia === s.dia ? " on" : ""}`} aria-pressed={d.dia === s.dia} disabled={ocupado} onClick={() => d.dia !== s.dia && ir({ tipo: "dia", k: s.k, q, d: d.dia })} data-teste={`para-${d.iso}`}>{mai(d.nome)}</button>] : []; })}</div>
    </section>
  );
}

// ───────────── falta ─────────────

const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`, mh = (v: string) => { const [h, m] = v.split(":").map(Number); return h * 60 + (m || 0); };
type Periodo = "todo" | "agora" | "manha" | "tarde" | "outro";
/** Escolheu a pessoa, o efeito já aparece embaixo. A falta se registra sem pedir a ninguém. */
function Falta({ tempo, dias, hoje, agora, fechar, acao, registrar }: { tempo: LinhaPessoa[]; dias: DiaTela[]; hoje: number; agora: number; fechar: () => void; acao: ReturnType<typeof useAcao>; registrar: (i: Intencao, vistos: number[], depois?: () => void) => void }) {
  const [q, setQ] = useState(""), [d, setD] = useState(dias[0]), [per, setPer] = useState<Periodo>("todo"), [de, setDe] = useState(VOLTA), [ate, setAte] = useState(FIM), [r, setR] = useState<{ chave: string; e?: DadosEfeito; erro?: string } | null>(null);
  const eHoje = d.dia === hoje, periodos: [Periodo, string][] = q === "loja" ? [["todo", "Dia todo"]] : [["todo", "Dia todo"], ...(eHoje ? [["agora", "A partir de agora"]] : [["manha", "De manhã"]]) as [Periodo, string][], ["tarde", "À tarde"], ["outro", "Outro horário"]];
  const p = periodos.some(([k]) => k === per) ? per : "todo", [a, b] = ({ todo: [INI, FIM], agora: [Math.max(INI, agora), FIM], manha: [INI, ALMOCO], tarde: [VOLTA, FIM], outro: [de, ate] } as Record<Periodo, [number, number]>)[p];
  const vale = Boolean(q) && b > a && (!eHoje || b > agora), chave = `${q}|${d.iso}|${a}|${b}`;
  useEffect(() => {
    if (!vale) return;
    let vivo = true;
    const [quem, dia, x, y] = chave.split("|"), t = setTimeout(() => {
      mudar({ tipo: "falta", q: quem, dia, de: Number(x), ate: Number(y) }, "ver").then((z) => { if (vivo) setR({ chave, e: z.janela, erro: z.erro }); }).catch(() => vivo && setR({ chave, erro: "Sem resposta do sistema. Tente de novo." }));
    }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [chave, vale]);
  const e = r?.chave === chave ? r : null;
  return (
    <Janela titulo="Marcar falta" fechar={fechar}>
      <div className="of-acoes" role="group" aria-label="Quem">{[...tempo, { id: "loja", nome: "Loja fechada" }].map((y) => <button key={y.id} type="button" className={`of-b${q === y.id ? " on" : ""}`} aria-pressed={q === y.id} onClick={() => setQ(y.id)}>{y.nome}</button>)}</div>
      <div className="of-acoes" role="group" aria-label="Dia">{dias.map((y) => <button key={y.dia} type="button" className={`of-b${d.dia === y.dia ? " on" : ""}`} aria-pressed={d.dia === y.dia} onClick={() => setD(y)}>{mai(y.nome)}</button>)}
        <label>Outro dia <input type="date" min={new Date(hoje * 86400000).toISOString().slice(0, 10)} max={new Date((hoje + 90) * 86400000).toISOString().slice(0, 10)} value={dias.some((y) => y.iso === d.iso) ? "" : d.iso} onChange={(ev) => { const v = ev.target.value, n = Math.floor(Date.parse(`${v}T00:00:00Z`) / 86400000); if (n >= hoje) setD({ dia: n, iso: v, nome: "" }); }} /></label></div>
      <div className="of-acoes" role="group" aria-label="Período">{periodos.map(([k, n]) => <button key={k} type="button" className={`of-b${p === k ? " on" : ""}`} aria-pressed={p === k} onClick={() => setPer(k)}>{n}</button>)}
        {p === "outro" && <><label>das <input type="time" value={hm(de)} onChange={(ev) => ev.target.value && setDe(mh(ev.target.value))} /></label><label>às <input type="time" value={hm(ate)} onChange={(ev) => ev.target.value && setAte(mh(ev.target.value))} /></label></>}</div>
      {!q ? <p className="of-s">Escolha quem faltou para ver o efeito.</p> : !vale ? <p className="of-r">Confira os horários.</p> : !e ? <p className="of-s">Calculando o efeito…</p> : e.erro ? <p className="of-r">{e.erro}</p> : e.e && <CorpoEfeito r={e.e.resumo} />}
      {Boolean(e?.e?.resumo.espera.length) && <p>A falta é registrada sem pedir a ninguém. O Marcus recebe um aviso, e os clientes que vão esperar entram nas tarefas.</p>}
      <div className="of-acoes of-pe"><button type="button" className="of-b p" disabled={!e?.e || acao.ocupado} onClick={() => registrar({ tipo: "falta", q, dia: d.iso, de: a, ate: b }, e!.e!.vistos, fechar)} data-teste="marcar-falta">Registrar falta</button><button type="button" className="of-b" onClick={fechar}>Cancelar</button></div>
    </Janela>
  );
}

// ───────────── datas vencidas ─────────────

/** Uma janela para todas: a data possível já vem preenchida; o PCP só confere e manda. */
function Datas({ l, hojeIso, acao, fechar }: { l: Vencida[]; hojeIso: string; acao: ReturnType<typeof useAcao>; fechar: () => void }) {
  const [v, setV] = useState<Record<number, string>>(() => Object.fromEntries(l.map((o) => [o.id, o.sugerida ?? ""])));
  const cedo = (o: Vencida) => Boolean(v[o.id] && o.sugerida && v[o.id] < o.sugerida), ruim = (o: Vencida) => (!v[o.id] ? "" : v[o.id] < hojeIso ? "essa data já passou" : cedo(o) ? (o.esperaPeca ? "a peça não chega a tempo" : "mais cedo que o sugerido, confira") : "");
  const boas = l.filter((o) => v[o.id] && v[o.id] >= hojeIso && !(cedo(o) && o.esperaPeca));
  return (
    <Janela titulo={l.length === 1 ? `Nova data para a OS ${l[0].n}` : "Novas datas"} fechar={fechar}>
      <p>É a primeira data que a oficina consegue cumprir. O consultor recebe na Chavinha, combina com o cliente e muda no Bling. Só então a OS volta para a fila normal.</p>
      <ul className="of-dts" data-teste="datas">{l.map((o) => (
        <li key={o.id}><span><b>{o.n}</b> {o.maq}<small>{o.cli}, venceu há {o.dias} dias{o.nota && `. ${mai(o.nota)}`}</small></span><span><input type="date" aria-label={`Nova data da OS ${o.n}`} min={hojeIso} value={v[o.id]} onChange={(e) => setV({ ...v, [o.id]: e.target.value })} />{ruim(o) && <small className="of-r">{ruim(o)}</small>}</span></li>
      ))}</ul>
      <div className="of-acoes of-pe"><button type="button" className="of-b p" disabled={!boas.length || acao.ocupado} onClick={() => acao.rodar(() => mandarDatas(boas.map((o) => ({ id: o.id, dia: v[o.id] }))), fechar)} data-teste="mandar-datas">{boas.length ? `Mandar ${l.length === 1 ? "" : `${boas.length} `}para o consultor` : "Escolha uma data"}</button><button type="button" className="of-b" onClick={fechar}>Cancelar</button></div>
    </Janela>
  );
}

// ───────────── arrastar, com o mouse ─────────────

function useArrastar({ tempo, hoje, agora, ocupado, avisar, soltar }: { tempo: LinhaPessoa[]; hoje: number; agora: number; ocupado: boolean; avisar: (t: string, erro?: boolean) => void; soltar: (i: Intencao) => void }) {
  const [arrastando, setArrastando] = useState(false), dica = useRef<HTMLDivElement>(null), parar = useRef<(() => void) | null>(null);
  useEffect(() => () => parar.current?.(), []);
  const pegar: Pegar = (e, b) => {
    if (e.button !== 0 || b.fazendo || ocupado || e.pointerType !== "mouse") return;
    const alvoEl = e.currentTarget as HTMLElement, x0 = e.clientX, y0 = e.clientY, folga = e.clientX - alvoEl.getBoundingClientRect().left;
    const dono = tempo.find((p) => p.dias.some((d) => d.barras.some((y) => y.k === b.k))), deDia = dono?.dias.find((d) => d.barras.some((y) => y.k === b.k))?.dia;
    let anda = false, i: Intencao | null = null, recusa = "", marca: HTMLElement | null = null, realce: Element | null = null;
    const limpa = () => { marca?.remove(); marca = null; realce?.classList.remove("alvo"); realce = null; };
    const aceita = (q: string, d: number) => tempo.find((p) => p.id === q)?.dias.find((y) => y.dia === d)?.aceita.includes(b.t);
    const nao = (q: string) => `${tempo.find((p) => p.id === q)?.nome} não faz ${NOME_TIPO[b.t]} nesse dia.`;
    const mexer = (v: PointerEvent) => {
      if (!anda) { if (Math.hypot(v.clientX - x0, v.clientY - y0) < 6) return; anda = true; setArrastando(true); alvoEl.classList.add("indo"); }
      v.preventDefault(); limpa(); i = null; recusa = "";
      const el = document.elementFromPoint(v.clientX, v.clientY), pista = el?.closest<HTMLElement>("[data-pista]"), cel = el?.closest<HTMLElement>("[data-cel]"), botao = el?.closest<HTMLElement>("[data-dia]");
      let tx = b.n;
      if (pista) {
        const q = pista.dataset.pista!, d = Number(pista.dataset.d), r = pista.getBoundingClientRect(), l = tempo.find((p) => p.id === q)!;
        if (!aceita(q, d)) recusa = nao(q);
        else {
          let m = Math.round((INI + ((v.clientX - folga - r.left) / r.width) * (FIM - INI)) / 10) * 10;
          // Encosta no vizinho quando passa perto.
          const viz = l.dias.find((y) => y.dia === d)!.barras.filter((y) => y.k !== b.k).flatMap((y) => [y.de, y.ate]).sort((p, z) => Math.abs(p - m) - Math.abs(z - m))[0];
          if (viz != null && Math.abs(viz - m) <= 15) m = viz;
          m = Math.min(FIM - 10, Math.max(m, d === hoje ? agora : INI, INI));
          if (q !== dono?.id || d !== deDia || m !== b.de) i = { tipo: "hora", k: b.k, q, s: d * 1440 + m };
          marca = document.createElement("i"); marca.className = "mk"; marca.style.left = `${X(m)}%`; pista.append(marca);
          tx += `, ${hora(m)}, ${l.nome}`;
        }
      } else if (cel || botao) {
        const q = cel ? cel.dataset.cel! : dono?.id ?? "", d = Number(cel ? cel.dataset.d : botao!.dataset.dia);
        realce = cel ?? botao!; realce.classList.add("alvo");
        const quem = aceita(q, d) ? q : cel ? "" : tempo.find((p) => aceita(p.id, d))?.id ?? "";
        if (!quem) recusa = nao(q); else if (quem !== dono?.id || d !== deDia) i = { tipo: "dia", k: b.k, q: quem, d };
      }
      if (dica.current) { dica.current.textContent = recusa ? `${b.n}: ${recusa}` : tx; dica.current.style.transform = `translate(${v.clientX + 12}px, ${v.clientY - 34}px)`; }
    };
    const fim = () => {
      document.removeEventListener("pointermove", mexer); document.removeEventListener("pointerup", largar); document.removeEventListener("pointercancel", fim); document.removeEventListener("keydown", tecla);
      parar.current = null; alvoEl.classList.remove("indo"); limpa(); setArrastando(false);
    };
    const largar = () => {
      const foi = anda; fim();
      if (!foi) return;
      // O clique que vem depois de soltar não abre a OS.
      const engole = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
      window.addEventListener("click", engole, { capture: true, once: true }); setTimeout(() => window.removeEventListener("click", engole, true), 50);
      if (i) soltar(i); else if (recusa) avisar(`Não dá. ${recusa}`, true);
    };
    const tecla = (v: KeyboardEvent) => { if (v.key === "Escape") { anda = false; fim(); } };
    document.addEventListener("pointermove", mexer, { passive: false }); document.addEventListener("pointerup", largar); document.addEventListener("pointercancel", fim); document.addEventListener("keydown", tecla);
    parar.current = fim;
  };
  return { pegar, arrastando, dica };
}
