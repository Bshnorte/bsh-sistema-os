import Link from "next/link";
import { redirect } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { corrigirDasOs, lerConfigRevisao, travasDasOs } from "@/lib/revisao-ia-servidor";
import { linkBling, motivoDevolverSugerido, SITUACAO_AGUARDANDO_CONSULTOR, SITUACAO_ORCADA, type Cor } from "@/lib/revisao-ia";
import { Decisao, RevisarAgora } from "./Botoes";
import { SeloCor } from "./SeloCor";
import { BalaoCorrecao } from "../revisao-ia/[blingId]/Balao";
import { ligarDesligar } from "./acoes";

// Fila do consultor (gestor, 17/12/2026): OS em "Aguardando consultor" com a cor e o resumo
// da revisão da IA, Liberar e Devolver na própria linha (sem abrir outra tela).
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Os = { bling_id: number; numero: string; equipamento: string | null; total: number | string | null; situacao_id: number; data: string | null; contato_bling_id: number | null };
type Rev = { bling_id: number; versao: number; situacao: string; cor: Cor | null; erro_tecnico: boolean | null; resumo: string | null; erro: string | null; criado_em: string; movida_em: string | null; obs_erro: string | null; mover_erro: string | null };

const reais = (v: number | string | null) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "—");
export default async function PaginaConsultor({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const u = await usuarioAtual();
  if (u.perfil === "pcp") redirect("/");
  const admin = clienteAdmin();
  const config = await lerConfigRevisao(admin);
  const { data: lista } = await admin.from("os_bling").select("bling_id, numero, equipamento, total, situacao_id, data, contato_bling_id")
    .in("situacao_id", [SITUACAO_AGUARDANDO_CONSULTOR, SITUACAO_ORCADA]).order("bling_id").limit(500);
  const oss = (lista ?? []) as Os[];
  const ids = oss.map((o) => o.bling_id);
  const revs = new Map<number, Rev>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await admin.from("revisoes_ia")
      .select("bling_id, versao, situacao, cor, erro_tecnico, resumo, erro, criado_em, movida_em, obs_erro, mover_erro")
      .in("bling_id", ids.slice(i, i + 300)).order("versao", { ascending: true });
    for (const r of (data ?? []) as Rev[]) revs.set(r.bling_id, r);
  }
  const aguardando = oss.filter((o) => o.situacao_id === SITUACAO_AGUARDANDO_CONSULTOR)
    .sort((a, b) => (revs.get(a.bling_id)?.movida_em ?? "").localeCompare(revs.get(b.bling_id)?.movida_em ?? ""));
  const orcadas = oss.filter((o) => o.situacao_id === SITUACAO_ORCADA);
  const orcadasComErro = orcadas.filter((o) => revs.get(o.bling_id)?.situacao === "erro");
  const peso = (o: Os) => ({ vermelho: 0, amarelo: 1, verde: 2 } as Record<string, number>)[revs.get(o.bling_id)?.cor ?? ""] ?? 3;
  aguardando.sort((a, b) => peso(a) - peso(b));
  // Nome do cliente: cadastro do sistema (ligado pelo contato do Bling), senão o contato do Bling.
  const contatos = [...new Set(aguardando.map((o) => Number(o.contato_bling_id)).filter((c) => c > 0))];
  const nomes = new Map<number, string>();
  if (contatos.length) {
    const { data: cb } = await admin.from("contatos_bling").select("bling_id, nome").in("bling_id", contatos);
    for (const c of cb ?? []) if (c.nome) nomes.set(Number(c.bling_id), String(c.nome));
    const { data: cl } = await admin.from("clientes").select("bling_contato_id, nome").in("bling_contato_id", contatos);
    for (const c of cl ?? []) if (c.nome) nomes.set(Number(c.bling_contato_id), String(c.nome));
  }
  const cliente = (o: Os) => nomes.get(Number(o.contato_bling_id)) ?? "";
  // Busca só nas OS com o consultor: nº da OS, cliente ou máquina (sem acento, sem maiúsculas).
  const q = String((await searchParams).q ?? "").trim().slice(0, 80);
  const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const termos = norm(q).split(/\s+/).filter(Boolean);
  const mostrar = termos.length
    ? aguardando.filter((o) => { const alvo = norm(`${o.numero} ${cliente(o)} ${o.equipamento ?? ""}`); return termos.every((t) => alvo.includes(t)); })
    : aguardando;
  const travas = await travasDasOs(mostrar.map((o) => o.bling_id));
  const corrigirs = await corrigirDasOs(mostrar.map((o) => o.bling_id));

  return (
    <div className="tela-consultor">
      <section className="cartao">
        <div className="cartao-titulo-linha">
          <h1>Consultor · {aguardando.length} OS aguardando</h1>
          <span className="suave pequeno">
            Revisão automática da IA: <strong>{config.ligada ? "ligada" : "desligada"}</strong>
            {config.ligada && config.desde ? ` (OS que entraram em Orçada desde ${hora(config.desde)})` : ""}
          </span>
          {u.perfil === "gestor" && (
            <form action={ligarDesligar}>
              <input type="hidden" name="ligar" value={config.ligada ? "0" : "1"} />
              <button type="submit" className="secundario pequeno" data-teste="ligar-revisao">{config.ligada ? "Desligar revisão automática" : "Ligar revisão automática"}</button>
            </form>
          )}
        </div>
        <p className="suave pequeno">
          ✅ Liberar = a OS vai para <strong>Liberado para negociação</strong> e o robô do Make manda o orçamento ao cliente.
          ↩ Devolver = volta para <strong>{config.devolver_para}</strong> com o motivo nas observações internas; quando o técnico lançar Orçada de novo, a IA revisa outra vez.
          REPROVADO = a IA viu erro técnico: <strong>não vai ao cliente</strong> sem justificativa ponto a ponto. Se a IA aceitar todas, o consultor libera e o gestor é avisado; senão, só o gestor libera.
        </p>
        <form method="get" className="linha-botoes" role="search" data-teste="busca-consultor">
          <input type="search" name="q" defaultValue={q} placeholder="Buscar nas OS do consultor: nº da OS, cliente ou máquina" aria-label="Buscar nas OS do consultor" style={{ flex: "1 1 18rem", maxWidth: "32rem" }} />
          <button type="submit" className="secundario">Buscar</button>
          {q && <Link href="/consultor" className="pequeno">Limpar ({mostrar.length} de {aguardando.length})</Link>}
        </form>
        {aguardando.length === 0 ? (
          <p className="suave">Nenhuma OS aguardando o consultor.</p>
        ) : mostrar.length === 0 ? (
          <p className="suave" data-teste="busca-vazia">Nenhuma OS do consultor com “{q}”.</p>
        ) : (
          <div className="tabela-rolagem">
            <table className="tabela-painel" data-teste="fila-consultor">
              <thead>
                <tr><th>OS</th><th>Cliente</th><th>Máquina</th><th className="num">Total</th><th>Revisão da IA</th><th>Chegou</th><th>Decisão</th></tr>
              </thead>
              <tbody>
                {mostrar.map((o) => {
                  const r = revs.get(o.bling_id);
                  return (
                    <tr key={o.bling_id} data-teste="linha-consultor">
                      <td className="nowrap"><Link href={`/revisao-ia/${o.bling_id}`} title="Abrir o relatório da IA">{o.numero}</Link></td>
                      <td data-teste="cliente">{cliente(o) || <span className="suave">—</span>}</td>
                      <td>{(o.equipamento ?? "").split(/\r?\n/)[0]}</td>
                      <td className="num nowrap">{reais(o.total)}</td>
                      <td>
                        <SeloCor cor={r?.situacao === "ok" ? r.cor : null} erroTecnico={r?.erro_tecnico} />{" "}{corrigirs.get(o.bling_id)?.garantia && <><span className="selo selo-garantia" data-teste="selo-garantia">🛡 {corrigirs.get(o.bling_id)?.garantia}</span>{" "}</>}{" "}
                        <Link href={`/revisao-ia/${o.bling_id}`} className="pequeno">Relatório IA</Link>
                        {r?.resumo && <small className="bloco">{r.resumo}</small>}
                        {r && !r.resumo && r.erro && <small className="bloco mensagem erro">{r.erro}</small>}
                        {!r && <span className="pequeno"> <RevisarAgora blingId={o.bling_id} /></span>}
                      </td>
                      <td className="nowrap pequeno">{hora(r?.movida_em ?? null)}</td>
                      <td>{(() => {
                        const t = travas.get(o.bling_id);
                        const itens = corrigirs.get(o.bling_id)?.itens ?? [];
                        const corrigirBling = itens.length > 0
                          ? <BalaoCorrecao blingId={o.bling_id} numero={o.numero} cor={r?.situacao === "ok" ? r.cor : null} itens={itens} graves={!!r?.erro_tecnico} />
                          : <a href={linkBling(o.bling_id)} target="bling-os" className="botao secundario" data-teste="abrir-bling">🔗 Abrir no Bling</a>;
                        return <><div className="corrigir-fila">{corrigirBling}</div><Decisao blingId={o.bling_id} numero={o.numero} comInviavel={config.inviavel}
                          trava={t ? { pontos: t.pontos, just: t.just, colunaOk: t.colunaOk, ehGestor: u.perfil === "gestor" } : null}
                          motivoDevolver={motivoDevolverSugerido(t ? t.corrigir : itens)} /></>;
                      })()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {orcadasComErro.length > 0 && (
        <section className="cartao" data-teste="falhas">
          <h2>Revisão falhou (OS continua em Orçada)</h2>
          <ul>
            {orcadasComErro.map((o) => {
              const r = revs.get(o.bling_id)!;
              return (
                <li key={o.bling_id}>
                  <Link href={`/revisao-ia/${o.bling_id}`}>OS {o.numero}</Link> · {(o.equipamento ?? "").split(/\r?\n/)[0]} · <span className="mensagem erro">{r.erro}</span>{" "}
                  <RevisarAgora blingId={o.bling_id} rotulo="Tentar de novo" />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <details className="cartao">
        <summary>OS em Orçada ({orcadas.length}) · revisar uma de cada vez</summary>
        <p className="suave pequeno">
          As OS que já estavam em Orçada antes de ligar a revisão não entram sozinhas. Aqui dá para revisar uma: a IA roda, grava a linha nas
          observações internas e move para Aguardando consultor.
        </p>
        <ul>
          {orcadas.slice(0, 200).map((o) => {
            const r = revs.get(o.bling_id);
            return (
              <li key={o.bling_id}>
                <Link href={`/revisao-ia/${o.bling_id}`}>OS {o.numero}</Link> · {(o.equipamento ?? "").split(/\r?\n/)[0]} · {reais(o.total)}{" "}
                {r?.situacao === "rodando" ? <span className="suave">revisando…</span> : <RevisarAgora blingId={o.bling_id} />}
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}
