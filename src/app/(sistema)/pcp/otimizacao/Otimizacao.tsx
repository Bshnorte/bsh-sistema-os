"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ARRUMACAO_PADRAO, faixa, faixas, foraDaSequencia, historico, lugarNoMapa, montarLugares, nomeLugar, nomeMes, nomePrateleira, PRATELEIRAS, somarMes, trocasSugeridas,
  type Arrumacao, type Giro, type Lugar,
} from "@/lib/otimizacao-estoque";
import EstoqueLivre from "@/componentes/EstoqueLivre";
import { useAcao } from "../ui";
import { importarRelatorio, relerDoBling, salvarArrumacao } from "./acoes";
import type { Mapa, Vista } from "./mapa3d";

const CORES = ["#a3121f", "#e2571f", "#f2a531", "#f7dc8a", "#bcc8d3"];
const br = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const dia = (d: string) => d.split("-").reverse().join("/");
const PERIODOS: [number, string][] = [[1, "Este mês"], [3, "3 meses"], [12, "12 meses"]];
const VISTAS: [Vista, string][] = [["geral", "Ver tudo"], ["G", "Frente da G"], ["H", "Frente da H"], ["P", "Frente da PRAT"], ["L", "Escaninhos"], ["cima", "De cima"]];
type Lido = { giro?: Giro; hoje?: string; semSql?: boolean; erro?: string };

export function Otimizacao({ gestor }: { gestor: boolean }) {
  const [lido, setLido] = useState<Lido | null>(null);
  const ler = useCallback(() => fetch("/pcp/otimizacao/dados", { cache: "no-store" }).then((r) => r.json() as Promise<Lido>).catch(() => ({ erro: "Não consegui ler agora." })).then(setLido), []);
  useEffect(() => { void ler(); }, [ler]);
  const acao = useAcao();
  if (!lido) return <section className="of-cx"><p className="of-s">Lendo as saídas do estoque…</p></section>;
  if (lido.semSql) return <section className="of-cx" data-teste="falta-sql"><h2>Falta um passo para ligar esta tela</h2><p>O SQL da otimização de estoque ainda não foi rodado no Supabase. Depois de rodar, atualize esta página.</p></section>;
  if (!lido.giro || !lido.hoje) return <section className="of-cx"><p className="of-r">{lido.erro ?? "Não consegui ler agora."}</p><button type="button" className="of-b" onClick={() => void ler()}>Tentar de novo</button></section>;
  return (
    <>
      <Tela g={lido.giro} hoje={lido.hoje.slice(0, 7)} acao={acao} ler={ler} />
      {gestor && <Carregar g={lido.giro} hoje={lido.hoje.slice(0, 7)} acao={acao} ler={ler} />}
      {acao.balao}
    </>
  );
}
type Acao = ReturnType<typeof useAcao>;
type Ler = () => Promise<void>;

function Tela({ g, hoje, acao, ler }: { g: Giro; hoje: string; acao: Acao; ler: Ler }) {
  const [periodo, setPeriodo] = useState<number | string>(12), [escolhido, setEscolhido] = useState<{ prateleira: string; num: string } | null>(null), [todas, setTodas] = useState(false), [mais, setMais] = useState(false);
  const meses = useMemo(() => (typeof periodo === "string" ? [periodo] : Array.from({ length: periodo }, (_, i) => somarMes(hoje, -i))), [periodo, hoje]);
  const arrumacao = useMemo(() => ({ ...ARRUMACAO_PADRAO, ...g.arrumacao }), [g]), f = faixas(meses.length);
  const lugares = useMemo(() => montarLugares(g, meses), [g, meses]);
  const agora = useMemo(() => (typeof periodo === "string" ? montarLugares(g, Array.from({ length: 12 }, (_, i) => somarMes(hoje, -i))) : lugares), [g, hoje, lugares, periodo]);
  const fTrocas = faixas(typeof periodo === "string" ? 12 : meses.length), trocas = useMemo(() => trocasSugeridas(agora, arrumacao, faixas(typeof periodo === "string" ? 12 : periodo)), [agora, arrumacao, periodo]);
  const hist = useMemo(() => historico(g), [g]);
  const lista = useMemo(() => [...lugares.values()].filter((l) => l.saiu > 0).sort((a, b) => b.saiu - a.saiu), [lugares]);

  const caixa = useRef<HTMLDivElement>(null), mapa = useRef<Mapa | null>(null), [pronto, setPronto] = useState<"" | "sim" | "nao">("");
  useEffect(() => {
    let vivo = true;
    // O desenho 3D só é baixado nesta tela.
    import("./mapa3d").then((m) => { if (!vivo || !caixa.current) return; mapa.current = m.criarMapa(caixa.current, (prateleira, num) => setEscolhido({ prateleira, num })); setPronto("sim"); }).catch(() => vivo && setPronto("nao"));
    return () => { vivo = false; mapa.current?.fechar(); mapa.current = null; };
  }, []);
  useEffect(() => { if (pronto === "sim") mapa.current?.dados(lugares, arrumacao, (l) => faixa(l.saiu, faixas(meses.length))); }, [pronto, lugares, arrumacao, meses.length]);
  const ir = (l: Lugar[]) => { setEscolhido(l[0]); mapa.current?.marcar(l.map((x) => x.chave), true); };

  const l = escolhido && lugares.get(`${escolhido.prateleira}.${escolhido.num}`), rotulo = typeof periodo === "string" ? `em ${nomeMes(periodo)}` : periodo === 1 ? "neste mês" : `em ${periodo} meses`;
  const nome = (x: Lugar) => nomeLugar(x.prateleira, x.num);
  return (
    <>
      <div className="of-acoes">
        {PERIODOS.map(([n, t]) => <button key={n} type="button" className={`of-b${periodo === n ? " p" : ""}`} aria-pressed={periodo === n} onClick={() => setPeriodo(n)}>{t}</button>)}
        <label htmlFor="ot-mes">Ver um mês</label>
        <select id="ot-mes" value={typeof periodo === "string" ? periodo : ""} onChange={(e) => setPeriodo(e.target.value || 12)}><option value="">Escolha</option>{[...hist].reverse().map((h) => <option key={h.mes} value={h.mes}>{nomeMes(h.mes)}</option>)}</select>
        <span className="of-s">{g.ultimaFoto ? `Saldo do Bling lido em ${dia(g.ultimaFoto)}.` : "O saldo do Bling ainda não foi lido."}{g.semLer > 0 && ` Falta ler a localização de ${br(g.semLer)} de ${br(g.produtos)} produtos.`}</span>
      </div>
      {!g.pecas.length && <section className="of-cx"><p>Ainda não há peça com localização lida. O sistema lê o Bling sozinho, aos poucos, a partir da próxima leitura.</p></section>}
      <div className="ot-g">
        <div>
          <div className="ot-cena" ref={caixa} data-teste="mapa-3d">{pronto !== "sim" && <p>{pronto === "nao" ? "Este aparelho não conseguiu abrir o desenho em 3D. As listas continuam funcionando." : "Montando o desenho…"}</p>}</div>
          <div className="of-acoes">{VISTAS.map(([v, t]) => <button key={v} type="button" className="of-b" onClick={() => mapa.current?.vista(v)}>{t}</button>)}</div>
          <section className="of-cx" aria-live="polite" data-teste="lugar">
            {!escolhido ? <p className="of-s">Toque num pote para ver as peças. Arraste para girar; a prateleira 1 é a de baixo.</p> : <>
              <h2>{nomeLugar(escolhido.prateleira, escolhido.num)}</h2>
              {!l ? <p>Nenhuma peça com esta localização no Bling.</p> : <>
                <p>{l.pecas.length} {l.pecas.length > 1 ? "peças cadastradas" : "peça cadastrada"}, {l.comSaldo} com saldo. Saíram <b>{br(l.saiu)}</b> unidades {rotulo}.</p>
                {foraDaSequencia(l, arrumacao) && <p className="of-am">Este número de pote é de outra prateleira. Vale conferir.</p>}
                <table><thead><tr><th>Peça</th><th className="n">Saiu</th><th className="n">Saldo</th></tr></thead><tbody>{l.pecas.slice(0, 12).map((p) => <tr key={p.codigo}><td>{p.nome}<br /><small>{p.codigo}</small></td><td className="n">{br(p.saiu)}</td><td className="n"><EstoqueLivre codigo={p.codigo} saldo={p.saldo} /></td></tr>)}</tbody></table>
                {l.pecas.length > 12 && <p className="of-s">E mais {l.pecas.length - 12}.</p>}
                <button type="button" className="of-ln" disabled={acao.ocupado} onClick={() => acao.rodar(() => relerDoBling(l.pecas.slice(0, 30).map((p) => p.codigo)), () => void ler())}>Mudei no Bling, ler de novo</button>
              </>}
            </>}
          </section>
          <section className="of-cx"><h2>Unidades que saíram {rotulo}</h2>
            <p className="ot-leg">{[`${f[0]} ou mais`, `${f[1]} a ${f[0] - 1}`, `${f[2]} a ${f[1] - 1}`, f[2] - 1 > 1 ? `1 a ${f[2] - 1}` : "1", "nenhuma"].map((t, i) => <span key={t}><i style={{ background: CORES[i] }} />{t}</span>)}<span><i style={{ background: "#fff" }} />sem peça no Bling</span></p>
            <p className="of-s">Peça solta tem uma cor só, a soma da prateleira. As medidas das estantes são ilustração.</p>
          </section>
          <Arrumar g={g} arrumacao={arrumacao} acao={acao} ler={ler} sugerida={escolhido?.prateleira} frente={(k) => mapa.current?.frente(k)} />
        </div>
        <div>
          <section className="of-cx" data-teste="trocas"><h2>Trocas sugeridas</h2>
            <p className="of-s">{trocas.length ? `${trocas.length} ${trocas.length > 1 ? "trocas" : "troca"}. Cada uma põe na altura da mão um pote que sai muito, no lugar de um que quase não sai. Confira o tamanho do pote na estante e mude a localização no Bling.` : "Nenhuma troca vale a pena neste período."}</p>
            {trocas.slice(0, todas ? 99 : 6).map(({ de, para }) => <button key={de.chave} type="button" className="ot-li t" onClick={() => ir([de, para])}><b>{nome(de)}</b> sai {br(de.saiu)}, trocar com <b>{nome(para)}</b>{para.saiu ? ` que sai ${br(para.saiu)}` : " que não saiu"}</button>)}
            {trocas.length > 6 && <button type="button" className="of-ln" onClick={() => setTodas(!todas)}>{todas ? "Mostrar só 6" : `Mostrar as ${trocas.length}`}</button>}
            {typeof periodo === "string" && trocas.length > 0 && <p className="of-s">Contadas pelos últimos 12 meses, a partir de {fTrocas[1]} saídas.</p>}
          </section>
          <section className="of-cx" data-teste="mais-saem"><h2>O que mais sai {rotulo}</h2>
            {!lista.length && <p className="of-s">Nenhuma saída guardada neste período.</p>}
            {lista.slice(0, mais ? 40 : 10).map((x) => <button key={x.chave} type="button" className="ot-li" onClick={() => ir([x])}><i style={{ background: CORES[faixa(x.saiu, f)] }} /><b>{nome(x)}</b><span>{x.pecas[0].codigo}, {x.pecas[0].nome}</span><em>{br(x.saiu)}</em></button>)}
            {lista.length > 10 && <button type="button" className="of-ln" onClick={() => setMais(!mais)}>{mais ? "Mostrar só 10" : "Mostrar 40"}</button>}
          </section>
          <Achar lugares={lugares} ir={ir} />
          <Historico hist={hist} escolhido={periodo} ver={setPeriodo} hoje={hoje} />
        </div>
      </div>
    </>
  );
}

function Achar({ lugares, ir }: { lugares: Map<string, Lugar>; ir: (l: Lugar[]) => void }) {
  const [t, setT] = useState(""), [erro, setErro] = useState("");
  const achar = (e: React.FormEvent) => {
    e.preventDefault();
    const q = t.trim().toUpperCase(), x = lugarNoMapa(t), l = x ? lugares.get(`${x.prateleira}.${x.num}`) : [...lugares.values()].find((y) => q && y.pecas.some((p) => p.codigo.toUpperCase() === q));
    setErro(l ? "" : x ? "Não há peça com essa localização no Bling." : "Não achei essa localização nem esse código no mapa.");
    if (l) ir([l]);
  };
  return (
    <section className="of-cx"><form className="of-acoes" onSubmit={achar}><label htmlFor="ot-achar">Achar localização ou código</label><input id="ot-achar" placeholder="G3 PT98" value={t} onChange={(e) => setT(e.target.value)} /><button className="of-b">Mostrar</button></form>{erro && <p className="of-am" role="alert">{erro}</p>}</section>
  );
}

function Historico({ hist, escolhido, ver, hoje }: { hist: ReturnType<typeof historico>; escolhido: number | string; ver: (m: string) => void; hoje: string }) {
  const maior = Math.max(1, ...hist.map((h) => h.saiu));
  return (
    <section className="of-cx" data-teste="historico"><h2>Histórico</h2>
      <p className="of-s">Unidades por mês. Em verde, a parte que saiu de lugar bom: G, H ou E nas prateleiras 3 a 5, ou escaninho. Quanto mais verde, menos caminho e menos abaixar.</p>
      {!hist.length && <p>O histórico começa na segunda leitura diária do saldo.</p>}
      {[...hist].reverse().slice(0, 24).map((h) => (
        <button key={h.mes} type="button" className="ot-h" aria-pressed={escolhido === h.mes} onClick={() => ver(h.mes)}>
          <span>{nomeMes(h.mes)}{h.mes === hoje && <small> até agora</small>}</span>
          <span className="ot-b"><i style={{ width: `${(h.saiu / maior) * 100}%` }}><u style={{ width: `${h.saiu ? (h.boas / h.saiu) * 100 : 0}%` }} /></i></span>
          <span className="n">{br(h.saiu)}, <b>{Math.round((h.boas / Math.max(1, h.saiu)) * 100)}%</b></span>
        </button>
      ))}
    </section>
  );
}

function Arrumar({ g, arrumacao, acao, ler, sugerida, frente }: { g: Giro; arrumacao: Record<string, Arrumacao>; acao: Acao; ler: Ler; sugerida?: string; frente: (k: string) => void }) {
  const [k, setK] = useState("G1");
  const mudar = (x: string) => { setK(x); frente(x); };
  return (
    <section className="of-cx" data-teste="arrumar"><h2>Corrigir a arrumação dos potes</h2>
      <p className="of-s">{k === "L" ? "Escaninhos da esquerda para a direita, de frente: o primeiro em cima e as fileiras descendo." : "Potes da esquerda para a direita, de frente, e a fileira seguinte por cima."} Conferiu na estante? Acerte os números: o desenho muda para todos.</p>
      <div className="of-acoes"><label htmlFor="ot-pra">Prateleira</label><select id="ot-pra" value={k} onChange={(e) => mudar(e.target.value)}>{PRATELEIRAS.map((p) => <option key={p} value={p}>{nomePrateleira(p)}{g.arrumacao[p] ? " (conferida)" : ""}</option>)}</select>
        {sugerida && sugerida !== k && PRATELEIRAS.includes(sugerida) && <button type="button" className="of-ln" onClick={() => mudar(sugerida)}>Usar {nomePrateleira(sugerida)}, a do pote escolhido</button>}</div>
      <Numeros key={`${k}-${arrumacao[k]?.join()}`} inicial={arrumacao[k]} ocupado={acao.ocupado} salvar={(v) => acao.rodar(() => salvarArrumacao(k, v), () => { void ler().then(() => frente(k)); })} />
    </section>
  );
}
function Numeros({ inicial, ocupado, salvar }: { inicial?: Arrumacao; ocupado: boolean; salvar: (v: number[]) => void }) {
  const [v, setV] = useState<string[]>(inicial ? inicial.map(String) : ["", "", ""]);
  return (
    <form className="of-acoes" onSubmit={(e) => { e.preventDefault(); salvar(v.map(Number)); }}>
      {["Primeiro número", "Último número", "Por fileira"].map((t, i) => <label key={t} className="ot-n">{t}<input inputMode="numeric" value={v[i]} onChange={(e) => setV(v.map((x, j) => (j === i ? e.target.value : x)))} /></label>)}
      <button className="of-b p" disabled={ocupado || v.some((x) => !/^\d+$/.test(x.trim()))}>Salvar para todos</button>
      {!inicial && <span className="of-s">Hoje está como peça solta.</span>}
    </form>
  );
}

/** Só o gestor: começar a leitura e trazer os meses que o sistema não viu. */
function Carregar({ g, hoje, acao, ler }: { g: Giro; hoje: string; acao: Acao; ler: Ler }) {
  const [mes, setMes] = useState(hoje), [texto, setTexto] = useState("");
  const foto = () => acao.rodar(async () => (await fetch("/pcp/otimizacao/dados", { method: "POST" })).json() as Promise<{ ok?: string; erro?: string }>, () => void ler());
  return (
    <details className="of-cx" data-teste="carregar"><summary>Leitura do Bling e meses anteriores (gestor)</summary>
      <p className="of-s">O sistema lê o saldo uma vez por dia, depois das 19h, e conta como saída o que baixou. {g.primeiraFoto ? `Começou em ${dia(g.primeiraFoto)}.` : "Ainda não começou."} Se no mesmo dia uma peça entrar e sair, só a diferença aparece. Acerto de saldo para menos também conta.</p>
      <div className="of-acoes"><button type="button" className="of-b" disabled={acao.ocupado} onClick={foto} data-teste="foto">Ler o saldo agora</button><span className="of-s">Demora cerca de um minuto.</span></div>
      <h3>Trazer um relatório do Bling</h3>
      <p className="of-s">Copie a tabela inteira, com os títulos, e cole aqui. &quot;Saldos em Estoque&quot; traz as localizações. &quot;Maior Circulação&quot;, só com Saídas e um mês, traz as saídas daquele mês; mandar de novo troca o mês.</p>
      <form onSubmit={(e) => { e.preventDefault(); acao.rodar(() => importarRelatorio(mes, texto), () => { setTexto(""); void ler(); }); }}>
        <div className="of-acoes"><label htmlFor="ot-imp">Mês das saídas</label><input id="ot-imp" type="month" value={mes} max={hoje} onChange={(e) => setMes(e.target.value)} /></div>
        <textarea aria-label="Tabela copiada do Bling" value={texto} onChange={(e) => setTexto(e.target.value)} data-teste="colar" />
        <div className="of-acoes"><button className="of-b p" disabled={acao.ocupado || !texto.trim()} data-teste="importar">Guardar</button></div>
      </form>
    </details>
  );
}
