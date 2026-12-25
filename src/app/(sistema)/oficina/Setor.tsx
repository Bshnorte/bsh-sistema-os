"use client";

import "./setor.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { duracao, hora, type Tipo } from "@/lib/oficina";
import { NOME_PROCESSO, PROCESSOS, type Bloco, type DiaSetor, type Indicador, type ItemCritico, type Periodo } from "@/lib/oficina-setor";
import type { OsVista } from "@/lib/oficina-visao";
import { avisarConsultor, moverCard, pausaFaltaPeca, resolverParada, type RMover } from "../pcp/acoes";
import { JanelaOs } from "../pcp/Partes";
import { Janela, useAcao } from "../pcp/ui";

export type Consulta = { id: number; n: string; maq: string; texto: string };
type Pessoa = { id: string; nome: string; auxiliar: boolean };
type Vista = { os: OsVista; busca: string; pronta: number | null };
type Visao = "semana" | "dia" | "hora";
type Alvo = { k: string; id: number; t: Tipo };

const INICIO = 460, ALMOCO = 720, VOLTA = 780, FIM = 1020;
const VISOES: [Visao, string][] = [["semana", "Semana"], ["dia", "Dia"], ["hora", "Semana por horário"]];
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function Setor({ periodo, indicadores, semHistorico, registro, criticas, dias, hoje, agora, coordenador, equipe, vistas, pecas, chegar, hunter }: {
  periodo: { tipo: Periodo["tipo"]; texto: string; de: string; ate: string }; indicadores: Indicador[]; semHistorico: boolean; registro: { bling: string | null; lavagem: string | null } | null;
  criticas: ItemCritico[]; dias: DiaSetor[]; hoje: number; agora: number; coordenador: string; equipe: Pessoa[]; vistas: Record<number, Vista>; pecas: Consulta[]; chegar: Consulta[]; hunter: boolean;
}) {
  const acao = useAcao();
  const [todas, setTodas] = useState(false), [aberta, setAberta] = useState<Alvo | null>(null), [lista, setLista] = useState<"pecas" | "chegar" | null>(null), [inteira, setInteira] = useState<OsVista | null>(null);
  const graves = criticas.filter((c) => c.nivel === "critica").length, atencao = criticas.length - graves;
  const bloco = aberta ? dias.flatMap((d) => d.blocos).find((b) => b.k === aberta.k) ?? null : null;
  return (
    <div className="of-vs">
      <div className="of-acoes of-v-topo">
        <button type="button" className="of-b" onClick={() => setLista("pecas")} data-teste="disponiveis">Disponíveis para peças ({pecas.length})</button>
        <button type="button" className="of-b" onClick={() => setLista("chegar")} data-teste="vai-chegar">O que vai chegar</button>
      </div>
      <Indicadores periodo={periodo} l={indicadores} semHistorico={semHistorico} registro={registro} />
      {criticas.length > 0 && (
        <section className="of-cx r" data-teste="criticas">
          <div className="of-entre"><h2>Precisam do {coordenador} agora</h2><small>{graves} {graves === 1 ? "crítica" : "críticas"}, {atencao} em atenção</small></div>
          {criticas.slice(0, todas ? undefined : 5).map((c) => (
            <div key={c.k} className={`of-v-ln ${c.nivel}`} data-teste={`critica-${c.n}`}>
              <div><b>OS {c.n}</b> {c.maq}</div><div className="m">{c.motivo}</div><small>{c.quem}</small>
              <button type="button" className={`of-b${c.nivel === "critica" ? " grave" : ""}`} onClick={() => setAberta(c)}>Resolver</button>
            </div>
          ))}
          {criticas.length > 5 && <button type="button" className="of-b" onClick={() => setTodas(!todas)} data-teste="ver-todas">{todas ? "Mostrar só 5" : `Ver todas (${criticas.length})`}</button>}
        </section>
      )}
      <Agenda dias={dias} hoje={hoje} agora={agora} equipe={equipe} abrir={setAberta} />
      {aberta && vistas[aberta.id] && <Resolver key={aberta.k} alvo={aberta} v={vistas[aberta.id]} bloco={bloco} critica={criticas.find((c) => c.k === aberta.k) ?? null} dias={dias} hoje={hoje} equipe={equipe} acao={acao} fechar={() => setAberta(null)} abrirOs={() => { setInteira(vistas[aberta.id].os); setAberta(null); }} />}
      {inteira && <JanelaOs os={inteira} acao={acao} mudar={false} fechar={() => setInteira(null)} />}
      {lista && (
        <Janela titulo={lista === "pecas" ? "Disponíveis para peças" : "O que vai chegar"} fechar={() => setLista(null)}>
          <p className="of-s">{lista === "pecas" ? "Máquinas a remontar sem data. A data só entra depois que o cliente confirma e paga a taxa. Não entram na agenda e servem de doadoras no Hunter." : "Só para consulta. Nada daqui conta na agenda do setor, a não ser a lavagem das aprovadas."}</p>
          <ul className="of-lista" data-teste="consulta">
            {(lista === "pecas" ? pecas : chegar).map((o) => <li key={o.id}><span><b>OS {o.n}</b> {o.maq}<small>{o.texto}</small></span>{lista === "pecas" && hunter && <Link className="of-b" href={`/hunter?modo=os&os=${o.n}`}>Ver no Hunter</Link>}</li>)}
            {!(lista === "pecas" ? pecas : chegar).length && <li>Nenhuma agora.</li>}
          </ul>
        </Janela>
      )}
      {acao.balao}
    </div>
  );
}

// ───────────── indicadores ─────────────

const PERIODOS: [string, string][] = [["dia", "Dia"], ["semana", "Semana"], ["mes", "Mês"], ["ano", "Ano"]];

function Indicadores({ periodo, l, semHistorico, registro }: { periodo: { tipo: string; texto: string; de: string; ate: string }; l: Indicador[]; semHistorico: boolean; registro: { bling: string | null; lavagem: string | null } | null }) {
  const router = useRouter(), [indo, iniciar] = useTransition(), [menu, setMenu] = useState(false), [erro, setErro] = useState("");
  const caixa = useRef<HTMLDivElement>(null), botao = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu) return;
    const fora = (e: MouseEvent) => { if (!caixa.current?.contains(e.target as Node)) setMenu(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { setMenu(false); botao.current?.focus(); } };
    document.addEventListener("mousedown", fora); document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", tecla); };
  }, [menu]);
  const ir = (q: string) => { setMenu(false); setErro(""); iniciar(() => router.replace(`/oficina${q}`, { scroll: false })); };
  const dia = periodo.tipo === "dia";
  return (
    <section className="of-cx" data-teste="indicadores" aria-busy={indo}>
      <div className="of-entre"><h2>Indicadores da oficina</h2>
        <div className="of-v-per" ref={caixa}>
          <button type="button" className="of-b" ref={botao} aria-expanded={menu} aria-label={`Escolher o período. Agora: ${periodo.texto}`} onClick={() => setMenu(!menu)} data-teste="periodo">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2.5" /><path d="M3 10h18M8 2.5v5M16 2.5v5" /></svg>{indo ? "Calculando…" : periodo.texto}
          </button>
          {menu && (
            <div className="of-v-menu">
              {PERIODOS.map(([k, n]) => <button key={k} type="button" className="of-b" aria-pressed={k === periodo.tipo} onClick={() => ir(k === "dia" ? "" : `?p=${k}`)}>{n}</button>)}
              <form onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget), de = String(f.get("de") ?? ""), ate = String(f.get("ate") ?? "");
                if (!de || !ate || de > ate) setErro("Confira as datas: o começo vem antes do fim."); else ir(`?de=${de}&ate=${ate}`);
              }}>
                <b>Escolher o período</b>
                <label>De<input type="date" name="de" defaultValue={periodo.de} /></label><label>Até<input type="date" name="ate" defaultValue={periodo.ate} /></label>
                {erro && <p className="of-r">{erro}</p>}
                <button className="of-b p">Ver este período</button>
              </form>
            </div>
          )}
        </div>
      </div>
      {semHistorico && <p className="of-r">Não consegui ler o histórico agora. Os números abaixo estão incompletos.</p>}
      <div className="of-v-ind">
        {l.map((i) => {
          const pct = i.devidas ? Math.round((i.noPrazo / i.devidas) * 100) : 0;
          return (
            <div key={i.t} className={`t-${i.t}`} data-teste={`ind-${i.t}`}>
              <h3>{NOME_PROCESSO[i.t].feitas}</h3><div className="n">{i.n}</div>
              <div className="lin"><span>{!i.devidas ? "Agenda: nada vencia" : dia ? `Agenda: ${i.noPrazo} de ${i.devidas} feitas` : `Agenda: ${i.noPrazo} de ${i.devidas} no prazo`}</span>{i.devidas > 0 && <b>{pct}%</b>}</div>
              <div className="br"><i style={{ width: `${pct}%` }} /></div>
              {i.porPeca > 0 && <small>{i.porPeca} {i.porPeca > 1 ? "atrasos" : "atraso"} por falta de peça, fora da conta</small>}
              <div className={`oc${i.ocup.pct > 100 ? " x" : ""}`}><div className="lin"><span>Ocupação{i.ocup.cap ? `: ${duracao(i.ocup.min)} de ${duracao(i.ocup.cap)}` : ""}</span><b>{i.ocup.cap ? `${i.ocup.pct}%` : "folga"}</b></div><div className="br"><i style={{ width: `${Math.min(100, i.ocup.pct)}%` }} /></div></div>
            </div>
          );
        })}
      </div>
      <p className="of-s">Agenda é responsabilidade da oficina. A ocupação da montagem é do comercial.{registro && ` O registro começa em ${registro.bling ? ddmm(registro.bling) : "hoje"}${registro.lavagem ? `, e o da lavagem em ${ddmm(registro.lavagem)}` : ""}: antes disso não há número.`}</p>
    </section>
  );
}

// ───────────── calendário ─────────────

function useEstreito() {
  const [v, setV] = useState(false);
  useEffect(() => { const m = matchMedia("(max-width: 760px)"), f = () => setV(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  return v;
}

function Agenda({ dias, hoje, agora, equipe, abrir }: { dias: DiaSetor[]; hoje: number; agora: number; equipe: Pessoa[]; abrir: (a: Alvo) => void }) {
  const perto = dias.find((d) => d.dia >= hoje) ?? dias.at(-1)!;
  const [visao, setVisao] = useState<Visao>("semana"), [dia, setDia] = useState(perto.dia), [proc, setProc] = useState<Tipo | "">(""), [quem, setQuem] = useState("");
  const titulo = useRef<HTMLHeadingElement>(null), estreito = useEstreito();
  const i = Math.max(0, dias.findIndex((d) => d.dia === dia)), atual = dias[i], base = i - (i % 6), semana = dias.slice(base, base + 6), passo = visao === "dia" ? 1 : 6;
  const andar = (n: number) => { const j = passo === 1 ? i + n : base + 6 * n; if (dias[j]) setDia(dias[j].dia); };
  const abrirDia = (d: number, t: Tipo | "" = "") => { setDia(d); setProc(t); setVisao("dia"); titulo.current?.scrollIntoView({ block: "start" }); };
  const fundo = passo === 1 ? i === dias.length - 1 : base + 6 >= dias.length, comeco = passo === 1 ? i === 0 : base === 0;
  return (
    <section className="of-cx" data-teste="agenda">
      <div className="of-entre"><h2 ref={titulo}>{visao === "dia" ? atual.titulo : `Agenda, ${ddmm(semana[0].iso)} a ${ddmm(semana.at(-1)!.iso)}`}</h2>
        <div className="of-acoes">
          <button type="button" className="of-b" aria-label="Anterior" disabled={comeco} onClick={() => andar(-1)}>‹</button>
          <button type="button" className="of-b" onClick={() => setDia(perto.dia)}>Hoje</button>
          <button type="button" className="of-b" aria-label="Próximo" disabled={fundo} onClick={() => andar(1)} data-teste="proximo">›</button>
          <Escolha l={VISOES} v={visao} mudar={setVisao} nome="Como ver" />
        </div>
      </div>
      <div className="of-v-fil">
        {visao === "semana" && <p className="of-s">Toque em um quadrado para abrir o dia com os horários. A porcentagem é a ocupação. Vermelho passou das horas do dia, e &quot;1!&quot; é uma crítica.</p>}
        {visao === "dia" && <Escolha l={[["", "Todos"], ...PROCESSOS.map((t): [Tipo, string] => [t, NOME_PROCESSO[t].nome])] as [Tipo | "", string][]} v={proc} mudar={setProc} nome="Processo" />}
        {visao === "hora" && <><Escolha l={[["", "Todos"], ...equipe.map((p): [string, string] => [p.id, p.nome])]} v={quem} mudar={setQuem} nome="Pessoa" /><span className="of-v-leg">{PROCESSOS.map((t) => <small key={t} className={`t-${t}`}><i />{NOME_PROCESSO[t].nome}</small>)}</span></>}
      </div>
      {visao === "semana" ? <Semana dias={semana} hoje={hoje} abrir={abrirDia} /> : visao === "dia" ? <Dia d={atual} proc={proc} hoje={hoje} agora={agora} equipe={equipe} abrir={abrir} estreito={estreito} /> : <PorHora dias={semana} quem={quem} hoje={hoje} agora={agora} equipe={equipe} abrir={abrir} />}
    </section>
  );
}
function Escolha<T extends string>({ l, v, mudar, nome }: { l: [T, string][]; v: T; mudar: (v: T) => void; nome: string }) {
  return <div className="of-v-sg" role="group" aria-label={nome}>{l.map(([k, n]) => <button key={k} type="button" aria-pressed={k === v} onClick={() => mudar(k)}>{n}</button>)}</div>;
}

function Semana({ dias, hoje, abrir }: { dias: DiaSetor[]; hoje: number; abrir: (d: number, t?: Tipo) => void }) {
  return (
    <div className="of-v-sem">
      {dias.map((d) => (
        <div key={d.dia} className={`of-v-di${d.dia === hoje ? " hj" : d.dia < hoje ? " pa" : ""}`} data-teste={`dia-${d.iso}`}>
          <button type="button" className="tit" onClick={() => abrir(d.dia)}>{d.titulo}{d.dia === hoje && <small> hoje</small>}</button>
          <div className="qs">
            {PROCESSOS.map((t) => {
              const p = d.proc[t], cheio = p.pct > 100;
              return (
                <button key={t} type="button" className={`of-v-q t-${t}${cheio ? " x" : p.qtd ? "" : " v"}`} onClick={() => abrir(d.dia, t)} aria-label={`${NOME_PROCESSO[t].nome}, ${d.titulo}: ${p.qtd} ${p.qtd === 1 ? "máquina" : "máquinas"}, ${p.pct}% ocupado${p.criticas ? `, ${p.criticas} em situação crítica` : ""}`} data-teste={`q-${t}`}>
                  <span>{NOME_PROCESSO[t].nome}</span><b>{p.qtd}</b><em>{p.qtd ? <>{duracao(p.min)}<br />{p.cap ? `${p.pct}%` : "fora do dia"}</> : p.cap ? "livre" : "não faz"}</em>{p.criticas > 0 && <u>{p.criticas}!</u>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

const alto = (m: number, px: number) => (m - INICIO) * px;
/** Pedaço do trabalho que cai neste dia, em minutos do relógio. */
const noDia = (b: Bloco, d: number) => ({ s: Math.max(INICIO, b.s - d * 1440), e: Math.min(FIM, b.e - d * 1440) });
function Trilha({ px, d, hoje, agora, children }: { px: number; d: number; hoje: number; agora: number; children: React.ReactNode }) {
  const m = agora - hoje * 1440;
  return (
    <div className="of-v-tr" style={{ height: alto(FIM, px), backgroundSize: `100% ${60 * px}px`, backgroundPositionY: 20 * px }}>
      <div className="al" style={{ top: alto(ALMOCO, px), height: (VOLTA - ALMOCO) * px }}>almoço</div>{children}
      {d === hoje && m > INICIO && m < FIM && <div className="ag" style={{ top: alto(m, px) }} />}
    </div>
  );
}
const Horas = ({ px, topo }: { px: number; topo: number }) => <div className="of-v-ho" style={{ marginTop: topo, height: alto(FIM, px) }} aria-hidden="true">{[8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map((h) => <span key={h} style={{ top: alto(h * 60, px) }}>{h}h</span>)}</div>;
function Caixa({ b, d, px, pista, pistas, curto, nome, abrir }: { b: Bloco; d: number; px: number; pista: number; pistas: number; curto?: boolean; nome: string; abrir: (a: Alvo) => void }) {
  const { s, e } = noDia(b, d);
  return (
    <button type="button" className={`of-v-bl t-${b.t}${b.critica ? " c" : b.excecao ? " a" : ""}`} style={{ top: alto(s, px), height: Math.max(16, (e - s) * px - 1), left: `${(pista * 100) / pistas}%`, width: `${100 / pistas}%` }} onClick={() => abrir(b)} data-teste={`bloco-${b.n}`}
      title={`${hora(b.s)} OS ${b.n} ${b.maq}, ${NOME_PROCESSO[b.t].nome}, ${nome}${b.critica ? `. ${b.critica}` : b.excecao ? ". Exceção: não coube até sexta" : ""}`}>
      <b>{b.n}</b>{!curto && <> {b.fazendo ? "agora" : hora(b.s)}<span>{b.maq}</span></>}
    </button>
  );
}

function Dia({ d, proc, hoje, agora, equipe, abrir, estreito }: { d: DiaSetor; proc: Tipo | ""; hoje: number; agora: number; equipe: Pessoa[]; abrir: (a: Alvo) => void; estreito: boolean }) {
  const ts = PROCESSOS.filter((t) => !proc || t === proc), blocos = d.blocos.filter((b) => ts.includes(b.t)), feitos = d.feitos.filter((f) => ts.includes(f.t)), px = 1.75;
  const nome = (id: string | null) => equipe.find((p) => p.id === id)?.nome ?? "";
  // Orçamento vai sem nome; montagem, um técnico por coluna (no sábado, o Gabriel).
  const colunas = (t: Tipo) => {
    const fazem = equipe.filter((p) => d.trabalha.includes(p.id) || d.blocos.some((b) => b.q === p.id && b.t === t));
    if (t === "o") return [...new Set(d.blocos.filter((b) => b.t === "o").map((b) => b.q))].map((id) => ({ id, nome: "" }));
    return fazem.filter((p) => (t === "m" ? !p.auxiliar || d.blocos.some((b) => b.t === "m" && b.q === p.id) || new Date(d.dia * 86400000).getUTCDay() === 6 : p.auxiliar));
  };
  return (
    <div data-teste="visao-dia">
      {d.avisos.length > 0 && <div className="of-v-nc">{d.avisos.map((a) => <p key={a}>{a}</p>)}</div>}
      {feitos.length > 0 && <div className="of-v-fe"><b>Já feitas:</b> {feitos.map((f) => <span key={`${f.t}${f.id}`} className={`t-${f.t}`}>✓ {f.n} <small>{NOME_PROCESSO[f.t].nome.toLowerCase()}, terminou {hora(f.fim)}{f.quem ? `, ${nome(f.quem)}` : ""}</small></span>)}</div>}
      {!blocos.length ? <p>{d.dia < hoje ? (feitos.length ? "" : "Nada registrado neste dia.") : "Nada programado."}</p> : estreito ? (
        <div className="of-v-li">{[...blocos].sort((a, b) => a.s - b.s).map((b) => (
          <button key={b.k} type="button" className={`t-${b.t}${b.critica ? " c" : ""}`} onClick={() => abrir(b)}><b>{b.fazendo ? "agora" : hora(b.s)}</b><span><b>{b.n}</b> {b.maq}</span><small>{b.t === "o" ? "Orçamento" : nome(b.q)}</small>{(b.critica || b.excecao) && <span className="m">{b.critica || "Exceção: não coube até sexta"}</span>}</button>
        ))}</div>
      ) : (
        <div className="of-v-tl"><Horas px={px} topo={56} />
          <div className="cs" style={{ gridTemplateColumns: ts.map((t) => (t === "m" ? "1.7fr" : "1fr")).join(" ") }}>
            {ts.map((t) => { const cols = colunas(t); return (
              <div key={t} className={`cc t-${t}`}><h3>{NOME_PROCESSO[t].nome}{t !== "o" && <em>{cols.length ? cols.map((c) => <span key={c.id}>{c.nome}</span>) : <span>folga</span>}</em>}</h3>
                <Trilha px={px} d={d.dia} hoje={hoje} agora={agora}>{blocos.filter((b) => b.t === t).map((b) => <Caixa key={b.k} b={b} d={d.dia} px={px} pista={Math.max(0, cols.findIndex((c) => c.id === b.q))} pistas={Math.max(1, cols.length)} nome={nome(b.q)} abrir={abrir} />)}</Trilha>
              </div>
            ); })}
          </div>
        </div>
      )}
    </div>
  );
}

function PorHora({ dias, quem, hoje, agora, equipe, abrir }: { dias: DiaSetor[]; quem: string; hoje: number; agora: number; equipe: Pessoa[]; abrir: (a: Alvo) => void }) {
  const px = 1.05;
  return (
    <div className="of-v-rola" data-teste="visao-hora"><div className="of-v-tl larga"><Horas px={px} topo={34} />
      <div className="cs" style={{ gridTemplateColumns: "repeat(6, minmax(0, 1fr))" }}>
        {dias.map((d) => { const ps = equipe.filter((p) => (!quem || p.id === quem) && (d.trabalha.includes(p.id) || d.blocos.some((b) => b.q === p.id))); return (
          <div key={d.dia} className={`cc${d.dia === hoje ? " hj" : ""}`}><h3 className="s">{d.titulo.split(",")[0]}, {ddmm(d.iso)}{d.dia === hoje ? ", hoje" : ""}</h3>
            <Trilha px={px} d={d.dia} hoje={hoje} agora={agora}>{d.blocos.filter((b) => ps.some((p) => p.id === b.q)).map((b) => <Caixa key={b.k} b={b} d={d.dia} px={px} pista={ps.findIndex((p) => p.id === b.q)} pistas={ps.length} curto={!quem || b.min < 35} nome={equipe.find((p) => p.id === b.q)?.nome ?? ""} abrir={abrir} />)}</Trilha>
          </div>
        ); })}
      </div></div></div>
  );
}

// ───────────── resolver ─────────────

function Resolver({ alvo, v, bloco, critica, dias, hoje, equipe, acao, fechar, abrirOs }: {
  alvo: Alvo; v: Vista; bloco: Bloco | null; critica: ItemCritico | null; dias: DiaSetor[]; hoje: number; equipe: Pessoa[]; acao: ReturnType<typeof useAcao>; fechar: () => void; abrirOs: () => void;
}) {
  const [conflito, setConflito] = useState<{ para: { pessoa: string; dia: number; antesDe: string | null }; r: RMover } | null>(null), [peca, setPeca] = useState("");
  const { os } = v, { t } = alvo, quem = equipe.find((p) => p.id === bloco?.q), doTipo = (p: Pessoa) => (t === "m" || t === "o") !== p.auxiliar, coluna = t === "o" ? "m" : t;
  const mover = (para: { pessoa: string; dia: number; antesDe: string | null }, modo: "conferir" | "melhor" | "assim" = "conferir") => acao.rodar(() => moverCard(alvo.k, coluna, para, modo), (r) => (r.atrasa ? setConflito({ para, r }) : fechar()));
  const trabalha = (p: string, d: number) => dias.some((x) => x.dia === d && x.trabalha.includes(p));
  const primeiro = (p: string, d: number) => dias.find((x) => x.dia === d)?.blocos.filter((b) => b.q === p && !b.fazendo && b.k !== alvo.k && (b.t === t || doTipo(equipe.find((y) => y.id === p)!))).sort((a, b) => a.s - b.s)[0]?.k ?? null;
  const dia = bloco ? Math.max(hoje, Math.floor(bloco.s / 1440)) : hoje;
  const seguinte = bloco && quem ? dias.find((x) => x.dia > dia && x.trabalha.includes(quem.id) && doTipo(quem)) : undefined;
  const sabado = t === "m" ? dias.find((x) => x.dia >= hoje && new Date(x.dia * 86400000).getUTCDay() === 6) : undefined, noSabado = sabado && equipe.find((p) => p.auxiliar && sabado.trabalha.includes(p.id));
  const parada = os.st === "parada";
  return (
    <Janela titulo={`OS ${os.n}, ${os.maq}`} fechar={fechar}>
      <dl className="of-v-dl">
        <dt>Trabalho</dt><dd>{NOME_PROCESSO[t].nome}{bloco ? `, ${duracao(bloco.min)}` : ""}{quem ? `, com ${quem.nome}` : ""}</dd>
        {bloco && <><dt>Programado</dt><dd>{dias.find((x) => x.dia === dia)?.titulo}, {hora(bloco.s)} às {hora(bloco.e)}{bloco.fazendo ? " (fazendo agora)" : ""}{bloco.excecao ? ". Exceção: não coube até sexta" : ""}</dd></>}
        {(critica || bloco?.critica) && <><dt>Situação</dt><dd><b>{critica?.motivo ?? bloco?.critica}</b></dd></>}
        {v.busca && <><dt>Cliente busca</dt><dd>{v.busca}</dd></>}
      </dl>
      {conflito ? (
        <div data-teste="conflito"><h3>Essa mudança atrasa outra OS</h3>
          <ul className="of-lista">{conflito.r.atrasa!.map((a) => <li key={a.n}><span><b>OS {a.n}</b> {a.maq}<small>{a.texto}</small></span></li>)}</ul>
          <div className="of-acoes">
            {conflito.r.melhor && <button type="button" className="of-b p" disabled={acao.ocupado} onClick={() => mover(conflito.para, "melhor")}>Usar {conflito.r.melhor}, sem atrasar ninguém</button>}
            <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => mover(conflito.para, "assim")}>Mudar assim mesmo</button>
            <button type="button" className="of-b" onClick={() => setConflito(null)}>Voltar</button>
          </div>
          <p className="of-s">Atrasar outra OS é decisão do Marcus: se não for ele, o pedido vai pela Chavinha.</p>
        </div>
      ) : (
        <>
          {parada && (
            <><h3>Decidir a pausa</h3>
              <div className="of-acoes"><button type="button" className="of-b p" disabled={acao.ocupado} onClick={() => acao.rodar(() => resolverParada(os.id, "voltar"), fechar)}>Pode continuar</button></div>
              {os.pecas.length > 0 && <div className="of-acoes"><select aria-label="Peça que falta" value={peca} onChange={(e) => setPeca(e.target.value)}><option value="">Escolha a peça que falta</option>{os.pecas.map((p) => <option key={p.chave} value={p.chave}>{p.nome}</option>)}</select><button type="button" className="of-b" disabled={acao.ocupado || !peca} onClick={() => acao.rodar(() => pausaFaltaPeca(os.id, peca), fechar)}>Falta peça, mandar para o PCP</button></div>}</>
          )}
          {!bloco?.fazendo && (
            <><h3>O que você quer fazer</h3>
              <div className="of-acoes">
                {bloco && quem && trabalha(quem.id, hoje) && <button type="button" className={`of-b${critica ? " p" : ""}`} disabled={acao.ocupado} onClick={() => mover({ pessoa: quem.id, dia: hoje, antesDe: primeiro(quem.id, hoje) })} data-teste="fazer-agora">Fazer agora, na frente das outras</button>}
                {bloco && quem && seguinte && <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => mover({ pessoa: quem.id, dia: seguinte.dia, antesDe: null })} data-teste="proximo-dia">Passar para {seguinte.titulo.split(",")[0].toLowerCase()}, {ddmm(seguinte.iso)}</button>}
                {t !== "o" && <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => acao.rodar(() => avisarConsultor(os.id), fechar)} data-teste="avisar-consultor">Não vai dar: avisar o consultor</button>}
                <button type="button" className="of-b" onClick={abrirOs}>Abrir a OS inteira</button>
              </div></>
          )}
          {bloco && !bloco.fazendo && (
            <><h3>Passar para</h3>
              <div className="of-acoes">
                {equipe.filter((p) => doTipo(p) && p.id !== bloco.q && trabalha(p.id, dia)).map((p) => <button key={p.id} type="button" className="of-b" disabled={acao.ocupado} onClick={() => mover({ pessoa: p.id, dia, antesDe: null })}>{p.nome}</button>)}
                {sabado && noSabado && noSabado.id !== bloco.q && <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => mover({ pessoa: noSabado.id, dia: sabado.dia, antesDe: null })}>{noSabado.nome}, no sábado (exceção)</button>}
              </div></>
          )}
        </>
      )}
    </Janela>
  );
}
