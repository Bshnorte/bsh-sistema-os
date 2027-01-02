import type { Metadata } from "next";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirOficina } from "@/lib/usuario";
import { NOME_ESTADO, temposDosOrcamentos, textoDoTempo, type TempoOrc } from "@/lib/tempos-orcamento";
import { diaDe, diaIso, duracao, esperaRemontar, limite, porSaida, textoSaida, travas } from "@/lib/oficina";
import { verOs } from "@/lib/oficina-visao";
import { criticasDoSetor, diasDoSetor, indicadores, lerPeriodo, segundaDe } from "@/lib/oficina-setor";
import { carregarHistorico } from "@/lib/oficina-historico";
import { dadosDoSetor, Tela } from "../pcp/comum";
import { Vivo } from "../pcp/ui";
import { Setor, type Consulta } from "./Setor";

export const metadata: Metadata = { title: "Oficina · Visão do setor" };

/** Orçadas esperando o cliente: só para a consulta "O que vai chegar". */
async function esperandoCliente(): Promise<Consulta[]> {
  const { data } = await clienteAdmin().from("os_bling").select("bling_id, numero, equipamento, situacao_nome")
    .or("situacao_nome.ilike.orçad%,situacao_nome.ilike.orcad%,situacao_nome.ilike.aguardando consultor%,situacao_nome.ilike.aguardando aprov%,situacao_nome.ilike.liberado p%").order("bling_id", { ascending: false }).limit(300);
  return (data ?? []).map((o) => ({ id: Number(o.bling_id), n: String(o.numero), maq: String(o.equipamento ?? "").split(/\r?\n/)[0] || "Máquina sem nome", texto: `orçada, esperando o cliente (${String(o.situacao_nome).toLowerCase()})` }));
}

/** Previsto e realizado de cada orçamento técnico, direto do cronômetro da bancada. */
function Tempos({ l }: { l: TempoOrc[] }) {
  const feitos = l.filter((t) => t.estado === "terminado"), min = (c: "min" | "previsto") => Math.round(feitos.reduce((s, t) => s + t[c], 0) / feitos.length);
  return (
    <section className="of-cx" data-teste="tempos-orcamento"><h2>Tempo dos orçamentos técnicos</h2>
      <p className="of-s">Em andamento e terminados nos últimos 7 dias.{feitos.length > 0 && ` Média: ${duracao(min("min"))} por orçamento, previsto ${duracao(min("previsto"))}.`}</p>
      {l.slice(0, 30).map((t) => <div key={t.id} className="of-entre of-li" data-teste={`tempo-${t.n}`}><span><b>OS {t.n}</b>, {t.maq}<br /><span className="of-s">{t.pessoa}, {textoDoTempo(t)}</span></span><span className={`of-tg ${t.estado === "fazendo" ? "o" : t.estado === "pausado" ? "a" : ""}`}>{NOME_ESTADO[t.estado]}</span></div>)}</section>
  );
}

export default async function PaginaOficina({ searchParams }: { searchParams: Promise<{ p?: string; de?: string; ate?: string }> }) {
  await exigirOficina(); // confere o perfil antes de ler qualquer coisa
  const esperando = esperandoCliente().catch(() => []);
  const d = await dadosDoSetor(), { q } = d, { x } = q, hoje = diaDe(x.agora);
  const coord = x.equipe.find((p) => p.coordenador), titulo = { titulo: "Visão do setor", sub: coord ? `${coord.nome}, coordenador da oficina` : undefined };
  if (d.of.semSql || d.of.erro) return <Tela setor="oficina" {...titulo} dados={d}>{null}</Tela>;
  const periodo = lerPeriodo(await searchParams, hoje), seg = segundaDe(hoje), de = Math.min(seg - 7, periodo.de), ate = seg + 26;
  const [h, orcadas, tempos] = await Promise.all([carregarHistorico(de), esperando, temposDosOrcamentos(x.agora, x.regras, x.equipe, q.pl).catch(() => [])]);
  const dias = diasDoSetor(q, q.pl, h.feitos, de, ate), naTela = dias.filter((y) => y.dia >= seg - 7);
  const inicio = Object.values(h.desde).filter((y): y is number => y != null);
  const usadas = new Set([...naTela.flatMap((y) => y.blocos.map((b) => b.id)), ...criticasDoSetor(q, h.feitos).map((c) => c.id)]);
  const pecas = x.os.filter((o) => esperaRemontar(o, x.agora)).sort((a, b) => (a.entrada ?? "").localeCompare(b.entrada ?? "") || a.id - b.id);
  const chegar = x.os.filter((o) => o.st === "separar" && !o.esperaLavar).sort(porSaida);
  return (
    <Tela setor="oficina" {...titulo} dados={d}>
      <Vivo />
      <Setor
        periodo={{ tipo: periodo.tipo, texto: periodo.texto, de: diaIso(periodo.de), ate: diaIso(periodo.ate) }}
        indicadores={indicadores(q, h.feitos, h.prometidos, dias, periodo.de, periodo.ate, h.desde)} semHistorico={h.erro}
        registro={inicio.length && periodo.de < Math.max(...inicio) ? { bling: h.desde.m == null ? null : diaIso(h.desde.m), lavagem: h.desde.l == null ? null : diaIso(h.desde.l) } : null}
        criticas={criticasDoSetor(q, h.feitos)} dias={naTela} hoje={hoje} agora={x.agora} coordenador={coord?.nome ?? "coordenador"}
        equipe={x.equipe.map((p) => ({ id: p.id, nome: p.nome, auxiliar: p.papel === "auxiliar" }))}
        vistas={Object.fromEntries(x.os.filter((o) => usadas.has(o.id)).map((o) => [o.id, { os: verOs(o, q), busca: o.saida ? textoSaida(o, x.agora).replace(/^sai /, "") : "", pronta: limite(o, x.cal) }]))}
        pecas={pecas.map((o) => ({ id: o.id, n: o.n, maq: o.maq, texto: esperaRemontar(o, x.agora) === "sem data" && o.saida ? "a data venceu há mais de 1 semana" : esperaRemontar(o, x.agora) }))}
        chegar={[...chegar.map((o) => ({ id: o.id, n: o.n, maq: o.maq, texto: travas(o, q).join(", ").toLowerCase() || "pronta, falta mandar para a oficina" })), ...orcadas]}
        hunter={d.eu.perfil === "gestor"}
      />
      {tempos.length > 0 && <Tempos l={tempos} />}
    </Tela>
  );
}
