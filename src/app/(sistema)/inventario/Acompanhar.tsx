"use client";

import { useCallback, useEffect, useState } from "react";
import { diaMes, nomeGrupo, resumoGrupos, textoQtd, type Painel } from "@/lib/inventario";
import { dataHora, ler } from "./ajuda";

export function PainelGeral({ painel: p, abrir }: { painel: Painel; abrir: (id: number) => void }) {
  const total = p.posicoes.length, ok = p.posicoes.filter((x) => x.s === "concluida").length, sac = p.posicoes.filter((x) => x.t === "sacola"), sacOk = sac.filter((x) => x.s === "concluida").length;
  const papel = new Map((p.folhas ?? []).flatMap((f) => f.pos.map((id) => [id, f] as const)));
  const sit = (x: Painel["posicoes"][number]) => { const f = papel.get(x.id); return x.s === "concluida" ? (f ? `Contada na folha em ${diaMes(f.dia)}${f.contador ? ` por ${f.contador}` : ""}, lançada por ${f.por}` : `Concluída por ${x.por}, ${dataHora(x.em)}`) : x.s === "em_contagem" ? "Em contagem" : "Pendente"; };
  const n: [string, string | number][] = [
    ["Posições", total], ["Concluídas", ok], ["Pendentes", total - ok], ["Conclusão", `${total ? Math.floor((ok / total) * 100) : 0}%`], ["SKUs", p.skus], ["SKUs conferidos", p.conferidos],
    ["Fora do lugar", p.fora], ["Reposicionamentos", p.reposicionamentos], ["Com divergência", p.divergencias], ["Sem localização", p.semLocal], ["Sacolas conferidas", sacOk], ["Sacolas pendentes", sac.length - sacOk],
  ];
  return (
    <>
      <dl className="inv-kpi" data-teste="inv-kpi">{n.map(([t, v]) => <div key={t}><dt>{t}</dt><dd>{typeof v === "number" ? v.toLocaleString("pt-BR") : v}</dd></div>)}</dl>
      <p className="of-s">A divergência só conta produto com a posição e as sacolas dele já concluídas: posições + sacolas − saldo do Bling na hora em que cada um foi contado, então a loja pode vender durante a contagem. &quot;Sacolas&quot; inclui as peças já entregues na oficina.</p>
      <p className="of-s">✓ verde: posição inventariada. … amarelo: começou e não terminou. Branco: falta contar. Toque na posição para ver o que foi contado.</p>
      {resumoGrupos(p.posicoes).map((g) => (
        <section className="of-cx inv-grupo" key={g.g}>
          <h2>{nomeGrupo(g.g)} <small>{g.ok} de {g.total}</small></h2>
          <div className="inv-barra"><i style={{ width: `${(g.ok / g.total) * 100}%` }} /></div>
          <div className="inv-chips">{p.posicoes.filter((x) => x.g === g.g).map((x) => <button type="button" key={x.id} className={x.s} onClick={() => abrir(x.id)} title={sit(x)}>{x.s === "concluida" ? "✓ " : x.s === "em_contagem" ? "… " : ""}{x.l}</button>)}</div>
        </section>
      ))}
    </>
  );
}

type Evento = { id: number; tipo: string; pos: string | null; para: string | null; sku: string | null; nome: string | null; antes: Record<string, number | string | null> | null; depois: Record<string, number | string | null> | null; por: string; em: string };
const q = (v: unknown) => (v == null ? "pendente" : textoQtd(Number(v)));
function frase(e: Evento): string {
  const a = e.antes ?? {}, d = e.depois ?? {};
  switch (e.tipo) {
    case "contagem": return `${e.pos}: contou ${q(d.quantidade)}`;
    case "correcao": return `${e.pos}: corrigiu de ${q(a.quantidade)} para ${q(d.quantidade)}`;
    case "reposicionamento": return `Levou ${textoQtd(Number(d.quantidade))} de ${d.de} para ${d.para}. ${d.status === "pendente" ? `${d.para} ainda não contada` : `${d.para}: de ${a.destino == null ? 0 : q(a.destino)} para ${q(d.destino)}`}${a.origem !== d.origem ? `; ${d.de}: de ${q(a.origem)} para ${q(d.origem)}` : ""}${d.motivo ? `. ${d.motivo}` : ""}`;
    case "posicao_concluida": return `${e.pos}: concluiu${Number(d.zeros) ? `, ${d.zeros} com zero automático` : ""}`;
    case "posicao_reaberta": return `${e.pos}: reabriu`;
    case "folha_lancada": return `Lançou a folha de papel de ${String(d.dia).split("-").reverse().join("/")}: ${d.linhas} linhas, ${d.posicoes} posições concluídas`;
    case "ajuste_bling": return `${d.desfaz ? "Desfez o ajuste no" : "Ajustou o"} Bling: de ${q(a.saldo)} para ${q(d.saldo)}${d.situacao === "feito" ? "" : ` (${d.situacao})`}`;
    case "folha_contador": return `Registrou quem contou a folha de papel: ${d.contador}`;
    case "sacolas_conferidas": return `Considerou conferidas ${d.sacolas} sacolas iguais às de ${String(d.dia).split("-").reverse().join("/")}`;
    case "posicao_criada": return `Criou a posição ${e.pos}`;
    case "posicoes_juntadas": return `Juntou ${a.localizacao} em ${d.localizacao}`;
    case "classificacao": return d.classificacao === "servico" ? "Tirou do inventário (serviço)" : "Confirmou no inventário";
    case "sessao_criada": return "Criou o inventário"; case "sessao_aberta": return "Abriu a contagem"; case "sessao_concluida": return "Encerrou o inventário"; case "sessao_cancelada": return "Cancelou o inventário";
  }
  return e.tipo;
}

export function Historico({ sessao, pos, produto }: { sessao: number; pos?: number; produto?: number }) {
  const [l, setL] = useState<Evento[] | null>(null), [erro, setErro] = useState(false), [fim, setFim] = useState(false);
  const mais = useCallback(async (antes?: number) => {
    try { const r = await ler<Evento[]>({ ver: "historico", sessao, pos, produto, antes }); setL((x) => (antes ? [...(x ?? []), ...r] : r)); setFim(r.length < 100); setErro(false); } catch { setErro(true); }
  }, [sessao, pos, produto]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura ao abrir
  useEffect(() => { void mais(); }, [mais]);
  if (erro && !l) return <p className="of-r">Não consegui ler o histórico. <button type="button" className="of-ln" onClick={() => void mais()}>Tentar de novo</button></p>;
  if (!l) return <p className="of-s">Lendo…</p>;
  if (!l.length) return <p className="of-s">Nada registrado ainda.</p>;
  return <><ul className="of-hist" data-teste="inv-historico">{l.map((e) => <li key={e.id}><b>{dataHora(e.em)}</b>{e.sku && !produto ? `${e.sku}: ` : ""}{frase(e)} <small>({e.por})</small></li>)}</ul>{!fim && <button type="button" className="of-b" onClick={() => void mais(l.at(-1)!.id)}>Mostrar mais antigos</button>}</>;
}

export function RelatorioFinal({ painel: p }: { painel: Painel }) {
  const url = (tipo: string, formato: string) => `/inventario/exportar?sessao=${p.sessao.id}&tipo=${tipo}&formato=${formato}`;
  const linhas: [string, string, string][] = [["relatorio", "Relatório por produto", "Saldo do Bling, sacolas, posições, total e divergência, uma linha por SKU."], ["contagens", "Contagens por posição", "O que foi encontrado em cada posição, por quem e quando."], ["reposicionamentos", "Reposicionamentos", "Cada peça devolvida ao lugar certo, com o antes e o depois."]];
  return (
    <section className="of-cx" data-teste="inv-relatorio">
      <h2>Exportar</h2>
      {p.sessao.status !== "concluida" && <p className="of-am">O inventário ainda está em andamento: o relatório sai com o que foi contado até agora e diz o que falta em cada linha.</p>}
      <ul className="of-lista">{linhas.map(([t, n, d]) => <li key={t}><span><b>{n}</b><small>{d}</small></span><span className="of-acoes"><a className="of-b p" href={url(t, "xlsx")} download data-teste={`baixar-${t}-xlsx`}>Excel</a><a className="of-b" href={url(t, "csv")} download data-teste={`baixar-${t}-csv`}>CSV</a></span></li>)}</ul>
      <p className="of-s">Baixar o relatório não muda nada no Bling. Para levar as diferenças, o gestor usa a aba Ajuste no Bling.</p>
    </section>
  );
}
