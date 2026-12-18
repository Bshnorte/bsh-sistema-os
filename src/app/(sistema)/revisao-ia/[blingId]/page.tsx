import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { relerSeAntiga } from "@/lib/bling-situacoes";
import { cabecalhoDaOs, lerConfigRevisao, revisaoCompleta, revisoesDaOs, travasDasOs } from "@/lib/revisao-ia-servidor";
import { MARGEM_MINIMA, motivoDevolverSugerido, NOME_RESULTADO, oQueCorrigir, SITUACAO_AGUARDANDO_CONSULTOR, textoEstoque } from "@/lib/revisao-ia";
import { Decisao, RevisarAgora } from "../../consultor/Botoes";
import { SeloCor } from "../../consultor/SeloCor";
import { BalaoCorrecao } from "./Balao";

// Relatório da revisão da IA de uma OS (link gravado nas observações internas do Bling).
// Mostra custo e margem: gestor e vendedores. Tudo numa tela: resumo, peças, decisão e versões.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const reais = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const pct = (v: number | null | undefined) => (v == null ? "—" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "—");

export default async function PaginaRevisao({ params, searchParams }: { params: Promise<{ blingId: string }>; searchParams: Promise<{ v?: string }> }) {
  const u = await usuarioAtual();
  if (u.perfil === "pcp") redirect("/");
  const blingId = Number((await params).blingId);
  if (!Number.isSafeInteger(blingId) || blingId <= 0) notFound();
  await relerSeAntiga(blingId, 60);
  const { data: os } = await clienteAdmin().from("os_bling").select("bling_id, numero, equipamento, situacao_id, situacao_nome, total").eq("bling_id", blingId).maybeSingle();
  if (!os) notFound();
  const versoes = await revisoesDaOs(blingId);
  const config = await lerConfigRevisao();
  const pedida = Number((await searchParams).v);
  const escolhida = versoes.find((r) => r.versao === pedida) ?? versoes.find((r) => r.situacao === "ok") ?? versoes[0];
  const rev = escolhida ? await revisaoCompleta(escolhida.id) : null;
  const k = rev?.calculo ?? null;
  const p = rev?.parecer ?? null;
  const aguardando = Number(os.situacao_id) === SITUACAO_AGUARDANDO_CONSULTOR;
  const cab = await cabecalhoDaOs(blingId);
  const t = (await travasDasOs([blingId])).get(blingId) ?? null;
  const corrigir = oQueCorrigir(p);
  const corOk = rev?.situacao === "ok" ? rev.cor : null;
  const dataBr = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");

  return (
    <div className="tela-revisao-ia">
      <section className="cartao" data-teste="cabecalho">
        <div className="cartao-titulo-linha">
          <h1>OS {os.numero}{cab.cliente ? ` · ${cab.cliente}` : ""}</h1>
          <Link href="/consultor" className="pequeno">← Fila do consultor</Link>
        </div>
        <p className="suave">
          {String(os.equipamento ?? "").split(/\r?\n/)[0]} · entrada {dataBr(cab.entrada)} · total {reais(os.total == null ? null : Number(os.total))} · situação no Bling: <strong>{os.situacao_nome ?? "?"}</strong>
        </p>
        <p className="pequeno">
          Contato: {cab.celular ?? "sem celular no cadastro"}
          {cab.kommo && <>{" "}<a href={cab.kommo} target="_blank" rel="noreferrer" className="botao secundario pequeno" data-teste="kommo">💬 Abrir no Kommo</a></>}
        </p>
      </section>

      <section className={`cartao resultado-ia resultado-${corOk ?? "sem"}`} data-teste="resultado">
        <h2 className="suave pequeno">Resultado da IA</h2>
        {rev ? (
          <>
            <p>
              <span className={`selo-grande selo ${corOk === "verde" ? "selo-verde" : corOk === "amarelo" ? "selo-laranja" : corOk === "vermelho" ? "selo-vermelho" : ""}`} data-teste="selo-resultado">
                {corOk ? NOME_RESULTADO[corOk] : "SEM RESULTADO"}
              </span>{" "}
              <span className="suave pequeno">versão {rev.versao} · {hora(rev.criado_em)} · {rev.origem === "auto" ? "automática" : "pedida na tela"}{rev.modelo ? ` · ${rev.modelo}` : ""}</span>
            </p>
            {p ? <p data-teste="resumo-ia"><strong>{p.resumo}</strong></p> : rev.erro && <p className="mensagem erro">{rev.erro}</p>}
            {rev.obs_erro && <p className="mensagem aviso pequeno">A linha nas observações internas do Bling não foi gravada: {rev.obs_erro}</p>}
            {rev.mover_erro && <p className="mensagem aviso pequeno">A situação não foi mudada no Bling: {rev.mover_erro}</p>}
            {rev.decisao && (
              <p className="mensagem ok pequeno">
                {rev.decisao === "liberada" ? "Liberada para negociação" : `Devolvida ao técnico: ${rev.decisao_motivo ?? ""}`} em {hora(rev.decidido_em)}.
              </p>
            )}
          </>
        ) : (
          <p className="suave">Esta OS ainda não tem revisão da IA.</p>
        )}
        <div className="linha-botoes">
          {aguardando && (
            <Decisao blingId={blingId} numero={os.numero} comInviavel={config.inviavel}
              trava={t ? { pontos: t.pontos, just: t.just, colunaOk: t.colunaOk, ehGestor: u.perfil === "gestor" } : null}
              motivoDevolver={motivoDevolverSugerido(corrigir)} />
          )}
          {p && corrigir.length > 0 && <BalaoCorrecao blingId={blingId} numero={os.numero} cor={corOk} itens={corrigir} graves={!!rev?.erro_tecnico} />}{" "}
          <RevisarAgora blingId={blingId} rotulo={rev ? "🤖 Revisar de novo" : "🤖 Revisar agora"} />
          {rev?.pdf_caminho && (
            <>
              {" "}<a href={`/api/revisao-ia/pdf/${rev.id}`} target="_blank" rel="noreferrer" className="botao secundario" data-teste="abrir-pdf">📄 PDF</a>{" "}
              <a href={`/api/revisao-ia/pdf/${rev.id}?baixar=1`} className="pequeno">baixar</a>
            </>
          )}
        </div>
      </section>

      {p && (
        <section className="cartao" data-teste="o-que-corrigir">
          <h2>O que corrigir</h2>
          {corrigir.length ? (
            <>
              <ol className={rev?.erro_tecnico ? "mensagem erro" : undefined}>{corrigir.map((x, i) => <li key={i}>{x}</li>)}</ol>
              <p className="suave pequeno">Para corrigir você mesmo: aperte <strong>🎈 Corrigir no Bling</strong> (a lista fica por cima do Bling) e, ao terminar, <strong>🤖 Revisar de novo</strong>. Para mandar ao técnico: o botão Devolver já leva esta lista para as observações da OS.</p>
            </>
          ) : <p className="suave">A IA não apontou nada para corrigir.</p>}
        </section>
      )}

      {p && (
        <section className="cartao colunas-revisao">
          {[
            { t: "Sugestões ao consultor", l: p.sugestoes, c: "" },
            { t: "Confirmar com o técnico", l: p.confirmar, c: "" },
            { t: "O que confere", l: p.confere, c: "" },
          ].filter((s) => s.l.length).map((s) => (
            <div key={s.t}>
              <h3>{s.t}</h3>
              <ul className={s.c ? `mensagem ${s.c}` : undefined}>{s.l.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </div>
          ))}
        </section>
      )}

      {k && (
        <section className="cartao">
          <h2>Lucratividade</h2>
          <div className="tabela-rolagem">
            <table className="tabela-painel" data-teste="tabela-pecas">
              <thead><tr><th>Peça</th><th>Código</th><th className="num">Qtd</th><th className="num">Cobrado</th><th className="num">Custo</th><th className="num">Lucro</th><th className="num">%</th><th>Estoque</th></tr></thead>
              <tbody>
                {k.pecas.map((x, i) => (
                  <tr key={i} className={x.margem != null && x.margem < MARGEM_MINIMA ? "linha-vermelho" : undefined}>
                    <td>{x.nome}{x.notas.length ? <small className="bloco suave">{x.notas.join(" · ")}</small> : null}</td>
                    <td className="nowrap">{x.codigo}</td>
                    <td className="num">{x.quantidade}</td>
                    <td className="num nowrap">{reais(x.cobrado)}</td>
                    <td className="num nowrap">{x.custo == null ? "sem custo" : reais(x.custo)}</td>
                    <td className="num nowrap">{reais(x.lucro)}</td>
                    <td className="num">{pct(x.margem)}</td>
                    <td className="nowrap">{textoEstoque(x)}</td>
                  </tr>
                ))}
                <tr><td><strong>Peças</strong></td><td /><td /><td className="num"><strong>{reais(k.totais.cobradoPecas)}</strong></td><td className="num">{reais(k.totais.custoPecas)}</td><td className="num">{reais(k.totais.lucroPecas)}</td><td className="num">{pct(k.totais.margemPecas)}</td><td /></tr>
              </tbody>
            </table>
          </div>
          <p>
            Total da OS <strong>{reais(k.totais.total)}</strong> · serviço {reais(k.totais.servicos)} · lucro bruto <strong>{reais(k.totais.lucroOs)} ({pct(k.totais.margemOs)})</strong> ·{" "}
            {k.totais.pixPercentual ? `no Pix (${k.totais.pixPercentual}%)` : "no Pix (desconto da OS)"} {reais(k.totais.pixPaga)} ·{" "}
            máquina nova: {k.maquinaNova ? `${reais(k.maquinaNova.preco)} (${k.maquinaNova.nome})` : "não achei no Bling"}
            {k.historico ? ` · ${k.historico.modelo} aprova ${k.historico.aprovacao}% (${k.historico.aprovadas + k.historico.recusadas} OS)${k.historico.faixaDaOs ? `, nesta faixa ${k.historico.faixaDaOs.aprovacao}%` : ""}` : ""}
          </p>
          {k.alertas.length > 0 && (
            <>
              <h3>Alertas do cálculo fixo (sem IA)</h3>
              <ul>{k.alertas.map((a, i) => <li key={i}>{a}</li>)}</ul>
            </>
          )}
        </section>
      )}

      {versoes.length > 1 && (
        <details className="cartao">
          <summary>Versões anteriores ({versoes.length})</summary>
          <ul>
            {versoes.map((r) => (
              <li key={r.id}>
                <Link href={`/revisao-ia/${blingId}?v=${r.versao}`}>Versão {r.versao}</Link> · {hora(r.criado_em)} · <SeloCor cor={r.situacao === "ok" ? r.cor : null} erroTecnico={r.erro_tecnico} />
                {r.situacao === "erro" && <span className="mensagem erro pequeno"> {r.erro}</span>}
                {r.decisao && <span className="suave pequeno"> · {r.decisao}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
