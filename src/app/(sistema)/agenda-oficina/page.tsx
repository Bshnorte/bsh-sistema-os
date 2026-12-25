import type { Metadata } from "next";
import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { completa, dataValendo, diaDe, esperaRemontar } from "@/lib/oficina";
import { diasDoSetor, segundaDe } from "@/lib/oficina-setor";
import { quadroDaOficina } from "@/lib/oficina-servidor";
import { carregarHistorico } from "@/lib/oficina-historico";
import { Abas } from "../pcp/Abas";
import { Vivo } from "../pcp/ui";
import "../pcp/oficina.css";
import { Comercial, type DiaMontagem, type Esperando } from "./Comercial";

export const metadata: Metadata = { title: "Agenda da oficina" };

/** O que o consultor e o vendedor olham antes de combinar uma data (gestor, 25/12/2026): só a montagem. Sem valores. */
export default async function PaginaAgendaOficina() {
  const eu = await usuarioAtual(), { of, q } = await quadroDaOficina(), { x } = q, hoje = diaDe(x.agora), seg = segundaDe(hoje);
  const topo = <>{eu.perfil !== "vendedor" && <Abas abas={[{ href: "/oficina", nome: "Visão do setor" }, ...x.equipe.map((p) => ({ href: `/oficina/${p.id}`, nome: p.nome })), { href: "/agenda-oficina", nome: "Comercial" }]} />}
    <div className="of-tit"><h1>Oficina para o comercial</h1><p>O que olhar antes de combinar uma data com o cliente</p></div></>;
  if (of.semSql || of.erro) return <div className="of">{topo}<section className="of-cx"><p className="of-r">{of.erro ?? "O SQL da Oficina e do PCP ainda não foi rodado no Supabase."}</p></section></div>;
  const [h, bsh] = await Promise.all([carregarHistorico(seg), clienteAdmin().from("maquinas_bsh").select("bling_id").is("desfeita_em", null)]);
  // Conta também as aprovadas que ainda esperam peça ou lavagem: elas vão ocupar a montagem.
  const mapa = new Map(x.os.map((o) => [o.id, o]));
  const dias = diasDoSetor(q, q.pj, h.feitos, seg, seg + 40).map((d): DiaMontagem => {
    const l = d.blocos.filter((b) => b.t === "m"), p = d.proc.m;
    return { dia: d.dia, iso: d.iso, titulo: d.titulo, qtd: p.qtd, min: p.min, cap: p.cap, pct: p.pct, previstas: l.filter((b) => { const o = mapa.get(b.id)!; return o.st === "separar" && !(o.limpa && (completa(o) || o.semPecaOk)); }).length, sabado: l.some((b) => b.excecao) };
  });
  // Máquina que já é da loja não espera cliente.
  const nossas = new Set((bsh.data ?? []).map((b) => Number(b.bling_id)));
  const ordem = { "sem data": 0, "sem a taxa": 1, "sem taxa e sem data": 2, "": 3 };
  const esperando = x.os.filter((o) => esperaRemontar(o, x.agora) && !nossas.has(o.id) && !/p\.?\s*p\.?\s*olympio/i.test(o.cli))
    .sort((a, b) => ordem[esperaRemontar(a, x.agora)] - ordem[esperaRemontar(b, x.agora)] || (b.entrada ?? "").localeCompare(a.entrada ?? "") || b.id - a.id)
    .map((o): Esperando => {
      const venceu = Boolean(o.saida) && !dataValendo(o.saida, x.agora);
      return { id: o.id, n: o.n, maq: o.maq, cli: o.cli, texto: o.taxaOk ? (venceu ? "Taxa certa, mas a data venceu há mais de 1 semana" : "Taxa certa, falta a data") : venceu ? "A data venceu há mais de 1 semana, falta a taxa" : o.saida ? "Tem data, falta a taxa" : "Falta confirmar e pagar" };
    });
  return <div className="of" data-teste="tela-comercial">{topo}<Vivo /><Comercial dias={dias} hoje={hoje} esperando={esperando} podeMarcar={eu.perfil !== "pcp"} /></div>;
}
