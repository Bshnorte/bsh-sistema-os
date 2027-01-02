import type { Metadata } from "next";
import { andamento } from "@/lib/andamento";
import { lerNovidades } from "@/lib/novidades-servidor";
import { diaDe, diaIso, porSaida, prontaParaOficina, completa, hora, janelas, nomeDia, quando, type Os, type Tipo } from "@/lib/oficina";
import { verOs } from "@/lib/oficina-visao";
import { cadeadosSoltos, diasDaTela, ficaLivre, linhaDoTempo, linhaOs, prontasParaMontar, slotsDe, vencidas, type Intencao } from "@/lib/programacao";
import { feitasHoje, feitosDaOficina, lerPedidos, locaisDaOficina, quadroProgramacao } from "@/lib/programacao-servidor";
import { dadosDoSetor, Tela } from "../comum";
import { OQueMudou } from "../OQueMudou";
import { Programacao, type AgoraPessoa, type Pendencia } from "./Programacao";

export const metadata: Metadata = { title: "PCP · Programação" };

const FAZENDO: Record<Tipo, string> = { o: "orçando", m: "montando", l: "lavando", r: "remontando" };

export default async function PaginaProgramacao({ searchParams }: { searchParams: Promise<{ abrir?: string }> }) {
  const d = await dadosDoSetor(), { of } = d, titulo = "Programação";
  if (of.semSql || of.erro) return <Tela setor="pcp" titulo={titulo} dados={d}>{null}</Tela>;
  const { q } = await quadroProgramacao(), { x } = q, { agora } = x, hoje = diaDe(agora), gestor = d.eu.perfil === "gestor";
  const [{ abrir }, mudou, pedidos, feitas, locais, feitos] = await Promise.all([searchParams, lerNovidades(of, q, d.eu.id), lerPedidos(d.eu), feitasHoje(agora), locaisDaOficina(), feitosDaOficina()]);
  const vivas = x.os.filter((o) => o.st !== "pronta" && o.st !== "impedida"), num = new Map(x.os.map((o) => [o.id, o.n]));
  const ler = (o: Os) => linhaOs(o, q, locais.get(o.id) ?? null), foraDoQuadro = x.os.filter((o) => o.st === "pronta" || o.st === "impedida").map(ler);
  const linhas = vivas.map(ler).sort((a, b) => a.ordem - b.ordem || a.id - b.id);

  const agoraP: AgoraPessoa[] = x.equipe.map((p) => {
    const l = q.pl.por[p.id] ?? [], s = l.find((y) => y.fazendo), o = s && x.os.find((y) => y.id === s.id), prox = l.find((y) => !y.fazendo), livre = p.papel === "tecnico" ? ficaLivre(q, p) : null;
    const presente = janelas(p, hoje, x.cal).some(([a, b]) => a <= agora && b > agora);
    return {
      id: p.id, nome: p.nome, faz: s ? FAZENDO[s.t] : presente ? "livre" : "ausente agora", os: s && o ? { id: o.id, n: o.n, maq: o.maq, texto: `começou ${quando(s.s, agora)}, previsto até ${s.e <= agora ? "agora, passou do tempo" : quando(s.e, agora)}`, pct: Math.min(100, Math.round(((agora - s.s) / Math.max(1, s.e - s.s)) * 100)) } : null,
      depois: prox ? `depois: ${num.get(prox.id)}, ${quando(prox.s, agora)}` : "", livre: livre != null ? `fica sem serviço ${quando(livre, agora)}` : "",
    };
  });

  // ── pendências: o que só esta tela resolve. As tarefas de separação e compra ficam no Painel de OS ──
  const pend: Pendencia[] = pedidos.map((p): Pendencia => p.situacao === "espera"
    ? (gestor ? { chave: `p${p.id}`, os: null, titulo: `Pedido de ${p.quem}`, texto: p.titulo, urgente: true, botao: "Ver e decidir", acao: { tipo: "ver", id: p.id } } : { chave: `p${p.id}`, os: null, titulo: "Esperando o Marcus", texto: p.titulo, urgente: false, botao: "Cancelar pedido", acao: { tipo: "encerrar", id: p.id } })
    : { chave: `p${p.id}`, os: null, titulo: p.situacao === "sim" ? "Marcus autorizou" : p.situacao === "outro" ? "Marcus escolheu outro horário" : "Marcus não autorizou", texto: p.situacao === "outro" ? p.resposta : p.titulo, urgente: false, botao: "Entendi", acao: { tipo: "encerrar", id: p.id } });
  if (of.chegadas.size) pend.push({ chave: "chegadas", os: null, titulo: `${of.chegadas.size === 1 ? "1 prazo" : `${of.chegadas.size} prazos`} para o Marcus decidir`, texto: `OS ${[...of.chegadas.keys()].map((id) => num.get(id)).join(", ")}. As outras não mudaram.`, urgente: gestor, botao: gestor ? "Decidir" : "Ver", acao: { tipo: "ir", href: "/pcp" } });
  for (const c of cadeadosSoltos(q)) pend.push({ chave: c.k, os: { id: c.id, n: c.n }, titulo: "", texto: `tinha cadeado ${c.era}, que não cabe mais. Ficou ${c.ficou}.`, urgente: c.urgente, botao: "Está bom", acao: { tipo: "mudar", i: { tipo: "soltar", ks: [c.k] } } });
  const velhas = vencidas(q);
  if (velhas.length) pend.push({ chave: "datas", os: null, titulo: `${velhas.length} OS`, texto: `${velhas.length === 1 ? "venceu" : "venceram"} há mais de 5 dias. Fora das contas de atraso até ter nova data.`, urgente: false, botao: "Escolher as datas", acao: { tipo: "datas" } });
  for (const p of x.equipe.filter((y) => y.papel === "tecnico")) {
    const t = ficaLivre(q, p);
    if (t == null || diaDe(t) !== hoje) continue;
    const prox = (q.pl.por[p.id] ?? []).find((s) => s.s >= t && diaDe(s.s) === hoje);
    if (prox?.preso) pend.push({ chave: `ad${prox.k}`, os: { id: prox.id, n: num.get(prox.id)! }, titulo: "", texto: `tem cadeado para ${hora(prox.s)}. ${p.nome} fica livre antes, desde ${hora(t)}.`, urgente: false, botao: "Adiantar", acao: { tipo: "mudar", i: { tipo: "hora", k: prox.k, q: p.id, s: t } } });
    else if (!prox) pend.push({ chave: `livre${p.id}`, os: null, titulo: p.nome, texto: `fica sem serviço hoje a partir de ${hora(t)}.`, urgente: false, botao: "Ver o que liberar", acao: { tipo: "filtro", f: x.os.some(prontaParaOficina) ? "prontas" : "separar" } });
  }
  const lavar = x.os.filter((o) => o.st === "separar" && !o.limpa && completa(o) && !o.lavarAntes && !x.emCurso.some((c) => c.id === o.id)).sort(porSaida)[0], fila = slotsDe(q).filter((s) => s.t === "l" && !s.fazendo).sort((a, b) => a.s - b.s);
  if (lavar && fila[0] && fila[0].id !== lavar.id && !fila[0].preso) { const i: Intencao = { tipo: "lavar", id: lavar.id }; pend.push({ chave: "lavar", os: { id: lavar.id, n: lavar.n }, titulo: "", texto: "já tem todas as peças. Só falta lavar.", urgente: false, botao: "Lavar antes", acao: { tipo: "mudar", i } }); }

  const dias = diasDaTela(agora), prontas = prontasParaMontar(q);
  return (
    <Tela setor="pcp" titulo={titulo} dados={d}>
      <OQueMudou {...mudou} />
      {of.semProgramacao && <section className="of-cx" data-teste="falta-sql-programacao"><p><b>Falta rodar o SQL da Programação nova no Supabase.</b> Até lá dá para ver tudo, mas o cadeado, a falta de parte do dia e o pedido ao Marcus não gravam.</p></section>}
      <Programacao linhas={linhas} soNaBusca={foraDoQuadro} andamentos={Object.fromEntries(x.os.map((o) => [o.id, andamento(o, q, feitos)]))} vistas={Object.fromEntries(x.os.map((o) => [o.id, verOs(o, q)]))} agoraPessoas={agoraP} prontas={prontas} pendencias={pend.sort((a, b) => Number(b.urgente) - Number(a.urgente))}
        tempo={linhaDoTempo(q, feitas)} dias={dias.map((n) => ({ dia: n, iso: diaIso(n), nome: nomeDia(n, hoje) }))} hoje={hoje} agora={agora - hoje * 1440} vencidas={velhas} cadeados={slotsDe(q).filter((s) => s.preso).map((s) => s.k)} abrirDatas={abrir === "datas" && velhas.length > 0} />
    </Tela>
  );
}
