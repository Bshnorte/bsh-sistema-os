import type { Metadata } from "next";
import { capacidade, critica, diaDe, diaDoIso, diaIso, duracao, folga, lojaAbre, NOME_TIPO, porSaida, situacao, textoSaida, tituloDia, travas, type Pessoa, type Tipo } from "@/lib/oficina";
import { noPainel, verOs } from "@/lib/oficina-visao";
import { dadosDoSetor, Tela } from "../pcp/comum";
import { Sugere, Vivo } from "../pcp/ui";
import { AbrirOs } from "./AbrirOs";

export const metadata: Metadata = { title: "Oficina · Visão do setor" };

export default async function PaginaOficina() {
  const d = await dadosDoSetor(), { q } = d, { x } = q, hoje = diaDe(x.agora);
  const dias: number[] = [];
  for (let k = hoje; dias.length < 5 && k < hoje + 30; k++) if (k === hoje || lojaAbre(k, x.cal)) dias.push(k);
  const os = x.os.filter(noPainel).sort(porSaida), criticas = os.filter((o) => critica(o, q)), fora = os.filter((o) => o.st === "separar");
  const conta = (st: string) => x.os.filter((o) => o.st === st).length;
  const numeros: [string, number, string?][] = [
    ["Para orçar", conta("orcar"), "orc"], ["Para lavar", fora.filter((o) => !o.limpa).length, "lav"], ["Montagem programada", conta("oficina"), "mon"], ["Ainda não liberadas", fora.length],
    ["Paradas", conta("parada")], ["Para remontar", conta("remontar"), "rem"], ["Prontas", conta("pronta")],
  ];
  // A mais perto de entrar na montagem: menos travas; no empate, a que sai antes.
  const perto = fora.map((o) => ({ o, t: travas(o, q) })).sort((a, b) => a.t.length - b.t.length)[0];
  const frases = [
    perto ? `${fora.length} OS ainda não ${fora.length > 1 ? "entraram" : "entrou"} na montagem, porque falta peça, lavagem ou mandar para a oficina. A mais perto de entrar é a ${perto.o.n}, ${perto.t.length ? perto.t.join(" e ").toLowerCase() : "só falta mandar para a oficina"}.` : "",
    conta("orcar") > 1 ? "Orçamentos em um bloco só, com um técnico. O outro segue na montagem." : "",
  ].filter(Boolean);

  const carga = (p: Pessoa, dia: number) => {
    const l = (q.pl.por[p.id] ?? []).filter((j) => diaDe(j.s) === dia), cap = capacidade(p, dia, x.cal, x.agora);
    if (!cap && !l.length) {
      const falta = x.cal.ausencias.has(`${p.id}|${diaIso(dia)}`);
      return <span className={`of-tg${falta ? " r" : ""}`}>{falta ? "não vem" : folga(p, dia) ? "folga" : dia === hoje ? "encerrado" : "fechado"}</span>;
    }
    // Trabalho que atravessa o almoço ou a noite conta só o tempo de bancada.
    const min = l.reduce((s, j) => s + capacidade(p, dia, x.cal, Math.max(j.s, x.agora)) - (diaDe(j.e) === dia ? capacidade(p, dia, x.cal, Math.max(j.e, x.agora)) : 0), 0);
    const tipos = new Map<Tipo, number>();
    for (const j of l) tipos.set(j.t, (tipos.get(j.t) ?? 0) + 1);
    return <><b>{l.length ? `${duracao(min)} de ${duracao(cap)}` : "livre"}</b><div className="of-bx" aria-hidden="true"><i className={cap && min / cap > 0.9 ? "ch" : ""} style={{ width: `${cap ? Math.min(100, (min / cap) * 100) : 100}%` }} /></div>{[...tipos].map(([t, n]) => <small key={t}>{n} {n > 1 ? NOME_TIPO[t].replace(/m$/, "n").concat("s") : NOME_TIPO[t]}</small>)}</>;
  };
  const coord = x.equipe.find((p) => p.coordenador);
  return (
    <Tela setor="oficina" titulo="Visão do setor" sub={coord ? `${coord.nome}, coordenador da oficina` : undefined} dados={d}>
      <Vivo />
      <Sugere frases={frases} />
      <div className="of-duo">
        <section className={`of-cx${criticas.length ? " r" : ""}`} data-teste="criticas"><h2>Críticas agora ({criticas.length})</h2>
          {criticas.map((o) => <div key={o.id} className="of-entre of-li reta"><span><b>OS {o.n}</b> {o.maq}<br /><span className="of-r">{critica(o, q)}</span>, {textoSaida(o, x.agora)}</span><AbrirOs os={verOs(o, q)} /></div>)}
          {!criticas.length && <p>Nenhuma.</p>}
        </section>
        <section className="of-cx"><h2>O setor hoje</h2><div className="of-nm">{numeros.map(([t, n, c]) => <div key={t} className={c}><b>{n}</b>{t}</div>)}</div></section>
      </div>
      <section className="of-cx"><h2>Trabalho da equipe nos próximos dias</h2>
        <div className="of-rola"><table className="of-eq"><thead><tr><th></th>{dias.map((k) => <th key={k}>{tituloDia(k, hoje)}</th>)}</tr></thead>
          <tbody>{x.equipe.map((p) => <tr key={p.id}><th>{p.nome}</th>{dias.map((k) => <td key={k}>{carga(p, k)}</td>)}</tr>)}</tbody></table></div>
      </section>
      <section className="of-cx"><h2>O que vai sair em cada dia</h2>
        <div className="of-rola"><div className="of-sai">{dias.map((k) => { const l = os.filter((o) => o.saida && (k === hoje ? diaDoIso(o.saida) <= k : diaDoIso(o.saida) === k)); return (
          <div key={k}><h3>{tituloDia(k, hoje)}</h3>{l.map((o) => <p key={o.id}><b>OS {o.n}</b> {textoSaida(o, x.agora).replace(/^sai /, "")}<br />{o.maq}<br />{critica(o, q) ? <span className="of-r">{critica(o, q)}</span> : <span className="of-s">{situacao(o, q).texto}</span>}</p>)}{!l.length && <p className="of-s">Nada marcado.</p>}</div>
        ); })}</div></div>
        {os.some((o) => !o.saida) && <p className="of-am">{os.filter((o) => !o.saida).length} OS sem data de saída no Bling.</p>}
      </section>
      {fora.length > 0 && <section className="of-cx"><h2>Ainda vão entrar na montagem</h2><div className="of-ent">{fora.map((o) => { const t = travas(o, q); return (
        <div key={o.id}><b>OS {o.n}</b><p>{o.maq}</p><p className="of-s">{textoSaida(o, x.agora)}</p>{t.map((y) => <p key={y} className="of-am">⚠ {y}</p>)}{!t.length && <p className="of-o">✓ Pronta, falta mandar para a oficina</p>}</div>
      ); })}</div></section>}
    </Tela>
  );
}
