import "./oficina.css";
import { exigirOficina } from "@/lib/usuario";
import { quadroDaOficina } from "@/lib/oficina-servidor";
import { carregarLotes } from "@/lib/compras-servidor";
import { carregarSacolas } from "@/lib/sacolas-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";
import { noPainel } from "@/lib/oficina-visao";
import { PESSOA_TESTE } from "@/lib/os-teste";
import { ddmm, diaDe, hora, semana, sugerir } from "@/lib/oficina";
import { Abas, type Aba } from "./Abas";

// Cabeçalho comum das telas do PCP e da Oficina: confere o perfil, mostra as abas do setor e o que
// falta quando o SQL ainda não foi rodado.

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export async function dadosDoSetor(teste?: true) {
  const eu = await exigirOficina();
  return { eu, ...(await (teste ? quadroDaOficina(teste) : quadroDaOficina())) };
}
type Dados = Awaited<ReturnType<typeof dadosDoSetor>>;

async function abasDoPcp(d: Dados): Promise<Aba[]> {
  const [lotes, sacolas, comp] = await Promise.all([
    carregarLotes().catch(() => []),
    carregarSacolas(d.of).catch(() => []),
    clienteAdmin().from("pecas_compativeis").select("id", { count: "exact", head: true }).in("situacao", ["janderson", "marcus"]),
  ]);
  const urgentes = sugerir(d.q, new Set(d.of.avisadas)).filter((s) => s.urgente).length;
  const comprar = d.of.entrada.os.filter((o) => noPainel(o) && o.st !== "impedida").flatMap((o) => o.pecas).filter((p) => p.sit === "falta").length + lotes.filter((l) => l.situacao === "cotando").reduce((s, l) => s + l.itens.length, 0);
  return [
    { href: "/pcp", nome: "Painel de OS", n: urgentes }, { href: "/pcp/programacao", nome: "Programação" }, { href: "/pcp/compra", nome: "Lista de compra", n: comprar },
    { href: "/pcp/compativeis", nome: "Peças compatíveis", n: comp.count ?? 0 }, { href: "/pcp/parados", nome: "Consertos parados", n: d.of.entrada.os.filter((o) => o.st === "parada").length },
    { href: "/pcp/sacolas", nome: "Sacolas a desfazer", n: sacolas.length }, { href: "/pcp/otimizacao", nome: "Otimização de estoque" },
  ];
}

export async function Tela({ setor, titulo, sub, dados, children }: { setor: "pcp" | "oficina"; titulo: string; sub?: string; dados: Dados; children: React.ReactNode }) {
  const { of } = dados, falta = of.semSql || of.erro;
  const abas: Aba[] = falta ? [] : setor === "pcp" ? await abasDoPcp(dados)
    : [{ href: "/oficina", nome: "Visão do setor" }, ...of.entrada.equipe.map((p) => ({ href: `/oficina/${p.id}`, nome: p.nome })), { href: "/agenda-oficina", nome: "Comercial" }, ...(dados.eu.perfil === "gestor" && !of.entrada.equipe.some((p) => p.id === PESSOA_TESTE) ? [{ href: `/oficina/${PESSOA_TESTE}`, nome: "Teste" }] : [])];
  const { agora } = of.entrada, relogio = `${DIAS[semana(diaDe(agora))]}, ${ddmm(diaDe(agora))}, ${hora(agora)}`;
  return (
    <div className="of" data-teste={`tela-${setor}`}>
      <Abas abas={abas} />
      <div className="of-tit"><h1>{titulo}</h1>{sub && <p>{sub}</p>}<p className="of-relogio">{relogio}</p></div>
      {of.semSql ? (
        <section className="of-cx" data-teste="falta-sql"><h2>Falta um passo para ligar esta tela</h2><p>O SQL da Oficina e do PCP ainda não foi rodado no Supabase. Depois de rodar, atualize esta página.</p></section>
      ) : of.erro ? <section className="of-cx"><p className="of-r">{of.erro}</p></section> : children}
    </div>
  );
}
