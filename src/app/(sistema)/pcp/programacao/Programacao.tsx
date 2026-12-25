"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Alvo, Tipo } from "@/lib/oficina";
import type { OsVista } from "@/lib/oficina-visao";
import { desfazerFalta, fecharSeparacao, marcarFalta, moverCard, organizarSozinho, type RMover } from "../acoes";
import { CampoMandar, JanelaOs, JanelaSeparar } from "../Partes";
import { Janela, Maquina, useAcao, Vivo } from "../ui";

type Card = { k: string; id: number; n: string; hora: string; maq: string; tipo: Tipo; fazendo: boolean; critica: boolean; direita: string };
export type Coluna = { chave: "l" | "m" | "r"; pessoa: string; nome: string; titulo: string; dias: { dia: number; titulo: string; nota: string; cards: Card[] }[]; depois: number };
export type Agora = { pessoa: string; faz: string; os: { n: string; maq: string; marca: string; texto: string; saida: string; fazendo: boolean; critica: boolean } | null };
type Solta = { k: string; coluna: string; alvo: Alvo };

const Tique = ({ ok, nome }: { ok: boolean; nome: string }) => <span><i className={`of-tk${ok ? " ok" : ""}`} aria-hidden="true">{ok ? "✓" : ""}</i>{nome}<span className="of-oculto">{ok ? " sim" : " não"}</span></span>;

export function Programacao({ colunas, agora, bandeja, semData, vistas, equipe, faltas, hoje, hojeIso, aMao, gestor }: {
  colunas: Coluna[]; agora: Agora[]; bandeja: OsVista[]; semData: OsVista[]; vistas: Record<number, OsVista>; equipe: { id: string; nome: string }[];
  faltas: { pessoa: string; dia: string; motivo: string; nome: string; quando: string }[]; hoje: number; hojeIso: string; aMao: boolean; gestor: boolean;
}) {
  const router = useRouter(), acao = useAcao(), { rodar, ocupado } = acao;
  const [aberta, setAberta] = useState<OsVista | null>(null);
  const [separando, setSeparando] = useState<number | null>(null);
  const [faltando, setFaltando] = useState(false);
  const [conflito, setConflito] = useState<{ s: Solta; r: RMover } | null>(null);
  const [arrasta, setArrasta] = useState<{ k: string; n: string; maq: string } | null>(null);
  const [alvo, setAlvo] = useState<Omit<Solta, "k"> | null>(null);
  const fantasma = useRef<HTMLDivElement>(null);
  const parar = useRef<(() => void) | null>(null);
  useEffect(() => () => parar.current?.(), []);

  const soltar = (s: Solta, modo: "conferir" | "melhor" | "assim" = "conferir") => rodar(() => moverCard(s.k, s.coluna, s.alvo, modo), (r: RMover) => setConflito(r.atrasa ? { s, r } : null));

  /** Arrasta com o mouse pelo card inteiro; no toque, pela alça, para não atrapalhar a rolagem. */
  const pegar = (e: React.PointerEvent, c: { k: string; n: string; maq: string }) => {
    if (e.button !== 0 || ocupado || (e.pointerType !== "mouse" && !(e.target as Element).closest(".of-gp"))) return;
    const x0 = e.clientX, y0 = e.clientY;
    let andando = false, ultimo: Omit<Solta, "k"> | null = null;
    const achar = (x: number, y: number): Omit<Solta, "k"> | null => {
      const el = document.elementFromPoint(x, y), zona = el?.closest<HTMLElement>("[data-zona]");
      if (!zona) return null;
      const cards = [...zona.querySelectorAll<HTMLElement>("[data-k]")].filter((z) => z.dataset.k !== c.k && z.dataset.fazendo !== "1");
      const antes = cards.find((z) => { const r = z.getBoundingClientRect(); return y < r.top + r.height / 2; });
      return { coluna: zona.dataset.coluna!, alvo: { pessoa: zona.dataset.pessoa!, dia: Number(zona.dataset.dia), antesDe: antes?.dataset.k ?? null } };
    };
    const mexer = (ev: PointerEvent) => {
      if (!andando) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        andando = true;
        setArrasta(c);
      }
      ev.preventDefault();
      if (fantasma.current) fantasma.current.style.transform = `translate(${ev.clientX + 8}px, ${ev.clientY - 16}px)`;
      if (ev.clientY < 70) window.scrollBy(0, -14); else if (ev.clientY > window.innerHeight - 70) window.scrollBy(0, 14);
      const novo = achar(ev.clientX, ev.clientY);
      if (JSON.stringify(novo) !== JSON.stringify(ultimo)) { ultimo = novo; setAlvo(novo); }
    };
    const fim = () => {
      document.removeEventListener("pointermove", mexer); document.removeEventListener("pointerup", largar); document.removeEventListener("pointercancel", fim); document.removeEventListener("keydown", tecla);
      parar.current = null;
      setArrasta(null); setAlvo(null);
    };
    const largar = () => { const s = andando ? ultimo : null; fim(); if (s) soltar({ k: c.k, ...s }); };
    const tecla = (ev: KeyboardEvent) => { if (ev.key === "Escape") fim(); };
    document.addEventListener("pointermove", mexer, { passive: false }); document.addEventListener("pointerup", largar); document.addEventListener("pointercancel", fim); document.addEventListener("keydown", tecla);
    parar.current = fim;
  };
  const marca = (c: Coluna, dia: number, antesDe: string | null) => alvo && alvo.coluna === c.chave && alvo.alvo.pessoa === c.pessoa && alvo.alvo.dia === dia && alvo.alvo.antesDe === antesDe ? <div className="of-ln0" /> : null;

  return (
    <>
      <Vivo />
      <CampoMandar acao={acao} prontas={bandeja.filter((o) => o.acao === "mandar").map((o) => ({ n: o.n, sacola: o.sacola }))} />
      <section className="of-cx of-agr"><h2>Sendo montado agora</h2>
        <div>{agora.map((a) => (
          <div key={a.pessoa} className={a.os?.fazendo ? (a.os.critica ? "on cr" : "on") : ""}>
            {a.os && <Maquina maq={a.os.maq} marca={a.os.marca} />}
            <p><b>{a.pessoa}: {a.faz}</b>{a.os && <><br />OS {a.os.n} {a.os.maq}<br />{a.os.texto} · {a.os.saida}</>}</p>
          </div>
        ))}</div>
      </section>
      <div className="of-entre">
        <p><b>Arraste os cards</b> para mudar o horário, o dia ou o técnico. O sistema confere as regras antes de aceitar.</p>
        <span className="of-acoes">
          {aMao && <button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(organizarSozinho)}>Deixar o sistema organizar de novo</button>}
          <button type="button" className="of-b" onClick={() => setFaltando(true)} data-teste="faltas">Marcar quem não veio ou não vem</button>
        </span>
      </div>
      {faltas.length > 0 && <p className="of-am">{faltas.map((f) => `${f.nome}: ${f.pessoa === "loja" ? "" : "não vem "}${f.quando}`).join(" · ")}</p>}
      <div className={`of-qd${arrasta ? " of-arrastando" : ""}`} data-teste="quadro">
        <div className="of-col bandeja"><div className="of-cb"><h3>Aprovado/Cliente</h3><span>ainda não liberadas</span></div>
          <div className="of-lg"><span>tem folga</span><span className="n1">atenção</span><span className="n2">urgente</span><span className="cr">crítica</span></div>
          {!bandeja.length && <p className="of-s">Nenhuma OS esperando.</p>}
          {bandeja.map((o) => (
            <div key={o.id} className={`of-cd ${o.nivel}`} onPointerDown={(e) => pegar(e, { k: `m${o.id}`, n: o.n, maq: o.maq })} data-teste={`bandeja-${o.n}`}>
              <span className="of-gp" aria-hidden="true">⠿</span>
              <span className="l1"><button type="button" className="of-num" onClick={() => setAberta(o)}>{o.n}</button><i>{o.saida}</i></span>
              <span className="l2">{o.maq}</span><span className="l2"><b>{o.cli}</b></span>
              <span className="tks"><Tique ok={o.limpa} nome="Lavada" /><Tique ok={o.completa} nome="Peças" /></span>
              {o.esperaLavar ? <span className="l3">só falta lavar</span> : o.acao === "mandar" ? <span className="l3 o">pronta para a oficina</span> : null}
            </div>
          ))}
        </div>
        {colunas.map((c) => (
          <div key={c.chave + c.pessoa} className={`of-col c-${c.chave}`}>
            <div className="of-cb"><h3>{c.titulo}</h3><span>{c.nome}</span></div>
            {c.dias.map((d) => (
              <div key={d.dia} className="of-zn" data-zona="1" data-coluna={c.chave} data-pessoa={c.pessoa} data-dia={d.dia}>
                <h4>{d.titulo} {d.nota && <small>{d.nota}</small>}</h4>
                {d.cards.map((k) => (
                  <div key={k.k}>
                    {marca(c, d.dia, k.k)}
                    <div className={`of-cd t-${k.tipo}${k.critica ? " cr" : ""}${arrasta?.k === k.k ? " indo" : ""}`} data-k={k.k} data-fazendo={k.fazendo ? "1" : undefined} onPointerDown={k.fazendo ? undefined : (e) => pegar(e, k)}>
                      {!k.fazendo && <span className="of-gp" aria-hidden="true">⠿</span>}
                      <span className="l1"><button type="button" className="of-num" onClick={() => vistas[k.id] && setAberta(vistas[k.id])}>{k.n}</button> {k.hora}<i>{k.direita}</i></span>
                      <span className="l2">{k.maq}</span>
                    </div>
                  </div>
                ))}
                {marca(c, d.dia, null)}
                {!d.cards.length && !d.nota && <p className="of-s">livre</p>}
              </div>
            ))}
            {c.depois > 0 && <p className="of-s">e mais {c.depois} depois desta semana</p>}
            {c.chave === "r" && semData.length > 0 && (
              <div className="of-semdata" data-teste="sem-data">
                <h4>Não remontar: {semData.length} <small>espera a taxa no Bling e a data do cliente</small></h4>
                {semData.map((o) => (
                  <button key={o.id} type="button" className="of-cd" onClick={() => setAberta(o)}><span className="l1"><b>{o.n}</b></span><span className="l2">{o.maq}</span><span className="l2">{o.sit.texto.replace("Desmontada, ", "")}</span></button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {arrasta && <div ref={fantasma} className="of-cd of-gh"><span className="l1"><b>{arrasta.n}</b></span><span className="l2">{arrasta.maq}</span></div>}
      {aberta && <JanelaOs os={aberta} acao={acao} fechar={() => setAberta(null)} mudar={aberta.st !== "orcar"} impedir separar={() => { setSeparando(aberta.id); setAberta(null); }} />}
      {separando != null && <JanelaSeparar ids={[separando]} acao={acao} fechar={() => { const id = separando; setSeparando(null); router.refresh(); rodar(() => fecharSeparacao([id])); }} />}
      {conflito && (
        <Janela titulo="Essa mudança atrasa outra OS" fechar={() => setConflito(null)}>
          <ul className="of-lista">{conflito.r.atrasa!.map((a) => <li key={a.n}><span><b>OS {a.n}</b> {a.maq}<small>{a.texto}</small></span></li>)}</ul>
          {conflito.r.melhor ? <p>O horário mais perto que não atrasa ninguém é <b>{conflito.r.melhor}</b>.</p> : <p>Não achei outro horário que não atrase ninguém.</p>}
          <div className="of-acoes">
            {conflito.r.melhor && <button type="button" className="of-b p" disabled={ocupado} onClick={() => soltar(conflito.s, "melhor")}>Usar {conflito.r.melhor}</button>}
            <button type="button" className="of-b" disabled={ocupado} onClick={() => soltar(conflito.s, "assim")}>{gestor ? "Mudar assim mesmo" : "Pedir ao Marcus"}</button>
            <button type="button" className="of-b" onClick={() => setConflito(null)}>Deixar como estava</button>
          </div>
        </Janela>
      )}
      {faltando && <JanelaFaltas acao={acao} equipe={equipe} faltas={faltas} hojeIso={hojeIso} hoje={hoje} fechar={() => setFaltando(false)} />}
      {acao.balao}
    </>
  );
}

function JanelaFaltas({ acao, equipe, faltas, hojeIso, hoje, fechar }: {
  acao: ReturnType<typeof useAcao>; equipe: { id: string; nome: string }[]; faltas: { pessoa: string; dia: string; motivo: string; nome: string; quando: string }[]; hojeIso: string; hoje: number; fechar: () => void;
}) {
  const [quem, setQuem] = useState(""), [dia, setDia] = useState(hojeIso), [motivo, setMotivo] = useState("");
  return (
    <Janela titulo="Quem não veio ou não vem" fechar={fechar}>
      <p className="of-s">O normal é todos virem. Marque só a falta: o trabalho é redistribuído na hora.</p>
      <div className="of-acoes" role="group" aria-label="Quem">
        {[...equipe, { id: "loja", nome: "Loja fechada" }].map((p) => <button key={p.id} type="button" className={`of-b${quem === p.id ? " p" : ""}`} aria-pressed={quem === p.id} onClick={() => setQuem(p.id)}>{p.nome}</button>)}
      </div>
      <form className="of-acoes" onSubmit={(e) => { e.preventDefault(); acao.rodar(() => marcarFalta(quem, dia, motivo), () => { setQuem(""); setMotivo(""); }); }}>
        <label htmlFor="of-dia">Dia</label><input id="of-dia" type="date" value={dia} min={hojeIso} max={new Date((hoje + 90) * 86400000).toISOString().slice(0, 10)} onChange={(e) => setDia(e.target.value)} />
        <input aria-label="Motivo" placeholder="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <button className="of-b p" disabled={!quem || !dia || acao.ocupado} data-teste="marcar-falta">Marcar</button>
      </form>
      <ul className="of-lista">{faltas.map((f) => <li key={f.pessoa + f.dia}><span><b>{f.nome}</b>, {f.quando}<small>{f.motivo}</small></span><button type="button" className="of-b" disabled={acao.ocupado} onClick={() => acao.rodar(() => desfazerFalta(f.pessoa, f.dia))}>Desfazer</button></li>)}</ul>
    </Janela>
  );
}
