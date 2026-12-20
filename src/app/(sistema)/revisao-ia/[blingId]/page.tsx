import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { relerSeAntiga } from "@/lib/bling-situacoes";
import { cabecalhoDaOs, lerConfigRevisao, lerEstadosAcoes, lerLimitesRisco, lerLinhasMaquina, planilhaEstoqueMakita, revisaoCompleta, revisoesDaOs, travasDasOs } from "@/lib/revisao-ia-servidor";
import { type Coluna, coberto, linkBling, fonteCusto, hunterPorPeca, lucratividadeGeral, avaliarPrecoPeca, REGRA_PRECO_PADRAO, motivoDevolverSugerido, NOME_RESULTADO, ondeComprar, oQueCorrigir, precoCerto, seloGarantia, SITUACAO_AGUARDANDO_CONSULTOR, textoFornecedores } from "@/lib/revisao-ia";
import { Decisao, RevisarAgora } from "../../consultor/Botoes";
import { SeloCor } from "../../consultor/SeloCor";
import { BalaoCorrecao } from "./Balao";
import { VistaColorida } from "./VistaColorida";
import { Abas } from "./Abas";
import { TabelaCenarios, textoOportunidade } from "./Cenarios";
import { cenariosDaOs } from "@/lib/cenarios-revisao";
import { EvidenciasRisco, Indicadores, RadarRiscos, type Indicador } from "./RadarRiscos";
import { LIMITES_PADRAO, planoDeAcao, radarRiscos, riscoDominante } from "@/lib/riscos-revisao";
import { PlanoAcao } from "./PlanoAcao";
import { ModoCliente } from "./ModoCliente";
import { EnsinarIA } from "./EnsinarIA";
import { rascunhoCliente } from "@/lib/modo-cliente";
import { versoesParaVista } from "@/lib/ia-casos";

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
  const corrigir = oQueCorrigir(p, k);
  const garantia = Boolean(k?.os.garantia);
  const selo = seloGarantia(k?.os);
  const comMakita = Boolean(k?.pecas.some((x) => x.makita));
  const geral = k && !garantia ? lucratividadeGeral(k) : null;
  const hunter = k && !garantia ? hunterPorPeca(k) : [];
  const faltam = k ? k.pecas.filter((x) => ondeComprar(x).fonte !== "loja").length : 0;
  const corOk = rev?.situacao === "ok" ? rev.cor : null;
  // Vista colorida (gestor, 20/12/2026): versões da biblioteca para a máquina; sem nenhuma, aviso na tela.
  const vista = k && k.pecas.length ? await versoesParaVista(String(os.equipamento ?? "")).catch(() => null) : null;
  // Topo de 5 segundos (gestor, 20/12/2026): pendência grave (erro técnico/REPROVADO) mostra todos os pontos.
  // Radar de riscos (BSH Flow v1.0): 4 riscos sem IA, limites editáveis na tela IA.
  const limites = await lerLimitesRisco().catch(() => LIMITES_PADRAO);
  const linhas = await lerLinhasMaquina().catch(() => undefined);
  const riscos = k ? radarRiscos(k, p, limites, undefined, linhas) : [];
  // Data da planilha de saldo Makita em uso (gestor, 20/12/2026): entra como evidência do prazo.
  if (k && !garantia) {
    const pl = await planilhaEstoqueMakita().catch(() => undefined);
    const prazo = riscos.find((r) => r.chave === "prazo");
    if (prazo && pl === null) prazo.motivos.push("Saldo Makita: nenhuma planilha de estoque carregada.");
    else if (prazo && pl) prazo.motivos.push(`Saldo Makita consultado: planilha de ${pl.data}${pl.vigencia ? ` (${pl.vigencia})` : ""}${pl.dias > 8 ? `, há ${pl.dias} dias: mande a nova` : ""}.`);
  }
  const dominante = riscoDominante(riscos);
  const cenarios = k ? cenariosDaOs(k, p?.alternativa) : [];
  const oportunidade = textoOportunidade(cenarios);
  const plano = k ? planoDeAcao(riscos, cenarios.some((c) => c.id === "alternativa")) : [];
  const acoes = plano.length ? await lerEstadosAcoes(blingId).catch(() => ({ estados: new Map(), faltaSql: false })) : { estados: new Map(), faltaSql: false };
  const indicadores: Indicador[] = k && !garantia ? [
    { rotulo: "Orçamento atual", valor: reais(k.totais.total) },
    { rotulo: "Mão de obra cobrada (% do orçamento)", valor: `${reais(k.totais.servicos)}${k.totais.total > 0 ? ` · ${pct(Math.round((k.totais.servicos / k.totais.total) * 1000) / 10)}` : ""}` },
    // Lucro da OS inteira (peças + serviço) menos o custo das peças; antes de impostos e comissão.
    { rotulo: "Lucro da OS (antes de impostos)", valor: geral ? `${reais(geral.comoEsta.lucro)}${geral.comoEsta.margem != null ? ` · ${pct(geral.comoEsta.margem)}` : ""}` : "—" },
    { rotulo: "Margem só das peças", valor: `${pct(k.totais.margemPecas)}${k.totais.margemPecas != null ? ` · ${reais(k.totais.lucroPecas)}` : ""}`, alerta: k.totais.margemPecas != null && k.totais.margemPecas < REGRA_PRECO_PADRAO.margemLocal },
    { rotulo: "Aprovação histórica da faixa", valor: k.historico?.faixaDaOs ? `${k.historico.faixaDaOs.aprovacao}%` : "indisponível" },
  ] : [];
  const critico = Boolean(rev?.erro_tecnico) || corOk === "vermelho";
  const pontosTopo = critico ? corrigir : corrigir.slice(0, 3);
  const dataBr = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");

  const painelGarantia = k && garantia ? (
    <>
      <p className="mensagem aviso">Zere no Bling as peças que a garantia cobre e a mão de obra. Peça que a garantia não cobre continua cobrada. Em garantia não há logística, Hunter nem lucratividade.</p>
      <div className="tabela-rolagem">
        <table className="tabela-painel" data-teste="tabela-garantia">
          <thead><tr><th>Item</th><th>Código</th><th className="num">Qtd</th><th className="num">Lançado</th><th>Situação</th></tr></thead>
          <tbody>
            {k.pecas.map((x, i) => (
              <tr key={i}>
                <td>{x.nome}{x.notas.length ? <small className="bloco suave">{x.notas.join(" · ")}</small> : null}</td>
                <td className="nowrap">{x.codigo}{x.codigoAtual ? ` → ${x.codigoAtual}` : ""}{x.cadastrada ? "" : " (sem cadastro)"}</td>
                <td className="num">{x.quantidade}</td>
                <td className="num nowrap">{reais(x.cobrado)}</td>
                <td>{coberto(x.unitario) ? "zerada (coberta)" : "zerar se a garantia cobre"}</td>
              </tr>
            ))}
            {k.servicos.map((x, i) => (
              <tr key={`s${i}`}>
                <td>{x.nome}</td><td /><td /><td className="num nowrap">{reais(x.valor)}</td>
                <td>{coberto(x.valor) ? "zerada (coberta)" : "zerar a mão de obra"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  ) : null;
  const painelLogistica = k && !garantia ? (
    <>
      <p className="suave pequeno">Ordem: Loja (estoque do Bling) &gt; Makita (saldo de segunda) &gt; fornecedor local (preço de compra no cadastro do Bling, sem data). {faltam ? `${faltam} de ${k.pecas.length} peças precisam vir de fora.` : "Todas as peças têm estoque na loja."}</p>
      <div className="tabela-rolagem">
        <table className="tabela-painel" data-teste="tabela-logistica">
          <thead><tr><th>#</th><th>Código</th><th>Descrição</th><th className="num">Qtd</th><th className="num">Loja</th>{comMakita && <th className="num">Makita</th>}<th>Fornecedores locais</th><th>Buscar em</th></tr></thead>
          <tbody>
            {k.pecas.map((x, i) => {
              const o = ondeComprar(x);
              return (
                <tr key={i} className={o.fonte === "cotar" ? "linha-vermelho" : undefined}>
                  <td className="num">{i + 1}</td>
                  <td className="nowrap">{x.codigo}{x.codigoAtual ? <small className="bloco suave">atual {x.codigoAtual} (loja {x.saldoAtual ?? "?"})</small> : null}</td>
                  <td>{x.nome}</td>
                  <td className="num">{x.quantidade}</td>
                  <td className="num">{x.saldo == null ? "sem cadastro" : x.saldo}</td>
                  {comMakita && <td className="num">{x.makita ? (x.makita.saldo ?? "sem saldo") : "—"}</td>}
                  <td>{o.fonte === "loja" ? "—" : textoFornecedores(x)}</td>
                  <td className="nowrap"><strong>{o.texto}</strong></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  ) : null;
  const painelVista = k ? (
    <>
      {!k.pecas.length ? (
        <p className="mensagem aviso">Vista não exibida: a OS não tem peças lançadas.</p>
      ) : !vista ? (
        <p className="mensagem aviso">Vista não exibida: a Biblioteca técnica não respondeu agora. Recarregue a página.</p>
      ) : !vista.versoes.length ? (
        <p className="mensagem aviso">
          Vista não exibida: não achei esta máquina na Biblioteca técnica (equipamento na OS: “{String(os.equipamento ?? "").split(/\r?\n/)[0] || "vazio"}”).
          Se o modelo existe na biblioteca, confira como está escrito na OS.
        </p>
      ) : (
        <>
          {!vista.certa && (
            <p className="mensagem aviso">Não achei a versão exata desta máquina (modelo e tensão). Mostrando a mais parecida: confira antes de usar.</p>
          )}
          <VistaColorida versoes={vista.versoes}
            pecas={k.pecas.map((x) => ({ codigo: x.codigo, codigoAtual: x.codigoAtual, nome: x.nome }))}
            hunter={hunter.map((h) => h.codigo)} />
        </>
      )}
    </>
  ) : null;
  const painelHunter = k && !garantia && faltam > 0 ? (
    <>
      {hunter.length ? (
        <ul>
          {hunter.map((h, i) => (
            <li key={i}>
              <strong>{h.peca}</strong> ({h.codigo}): {h.doadoras.slice(0, 4).map((d) => `OS ${d.numero}${d.tensao ? ` ${d.tensao}` : ""}, ${d.situacao}${d.dias != null ? `, parada há ${d.dias} dias` : ""}`).join(" · ")}
            </li>
          ))}
        </ul>
      ) : k.doadorasInfo ? (
        <p className="suave">Nenhuma máquina igual parada na loja com as peças que faltam.</p>
      ) : k.doadoras.length ? (
        <ul className="pequeno">{k.doadoras.map((d, i) => <li key={i}>{d.replace(/^- /, "")}</li>)}</ul>
      ) : <p className="suave">Nenhuma máquina igual parada na loja.</p>}
      <p className="suave pequeno">Só sugestão para o consultor e o PCP: o técnico confere a peça na máquina parada. Nada é reservado.</p>
    </>
  ) : null;
  const painelLucro = k && geral ? (
    <>
      <h3>OS inteira</h3>
      <div className="tabela-rolagem">
        <table className="tabela-painel" data-teste="tabela-geral">
          <thead><tr><th /><th className="num">Como está</th>{geral.muda && <th className="num">Com o preço certo</th>}</tr></thead>
          <tbody>
            {([
              ["Total da OS", (c: Coluna) => reais(c.total)],
              ["Custo das peças", (c: Coluna) => reais(c.custo)],
              ["Lucro bruto", (c: Coluna) => `${reais(c.lucro)} (${pct(c.margem)})`],
              [k.totais.pixPercentual ? `No Pix (${k.totais.pixPercentual}%)` : "No Pix (desconto da OS)", (c: Coluna) => `paga ${reais(c.pix)}, lucro ${reais(c.pixLucro)}`],
            ] as [string, (c: Coluna) => string][]).map(([rot, f]) => (
              <tr key={rot}><td>{rot}</td><td className="num nowrap">{f(geral.comoEsta)}</td>{geral.muda && <td className="num nowrap">{f(geral.comPrecoCerto)}</td>}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pequeno">
        Serviço {reais(k.totais.servicos)} (sem custo: a hora do técnico ainda não é medida) · máquina nova: {k.maquinaNova ? `${reais(k.maquinaNova.preco)} (${k.maquinaNova.nome})` : "não achei no Bling"}
        {k.historico ? ` · ${k.historico.modelo} aprova ${k.historico.aprovacao}% (${k.historico.aprovadas + k.historico.recusadas} OS)${k.historico.faixaDaOs ? `, nesta faixa ${k.historico.faixaDaOs.aprovacao}%` : ""}` : ""}
      </p>
      <h3>Por item</h3>
      <div className="tabela-rolagem">
        <table className="tabela-painel" data-teste="tabela-pecas">
          <thead><tr><th>Peça</th><th>Código</th><th className="num">Qtd</th><th className="num">Cobrado</th><th className="num">Preço certo</th><th className="num">Custo</th><th>Custo veio de</th><th className="num">Lucro</th><th className="num">%</th></tr></thead>
          <tbody>
            {k.pecas.map((x, i) => {
              const pc = precoCerto(x);
              const difere = pc != null && Math.abs(pc * x.quantidade - x.cobrado) >= 0.01;
              return (
                <tr key={i} className={(() => { const a = avaliarPrecoPeca(x, k.totais.total); return a.problema && !a.pequena ? "linha-vermelho" : undefined; })()}>
                  <td>{x.nome}</td>
                  <td className="nowrap">{x.codigo}</td>
                  <td className="num">{x.quantidade}</td>
                  <td className="num nowrap">{reais(x.cobrado)}</td>
                  <td className="num nowrap">{pc == null ? "—" : difere ? <strong>{reais(pc * x.quantidade)}</strong> : reais(pc * x.quantidade)}</td>
                  <td className="num nowrap">{x.custo == null ? "sem custo" : reais(x.custo)}</td>
                  <td className="pequeno">{fonteCusto(x)}</td>
                  <td className="num nowrap">{reais(x.lucro)}</td>
                  <td className="num">{pct(x.margem)}</td>
                </tr>
              );
            })}
            <tr><td><strong>Peças</strong></td><td /><td /><td className="num"><strong>{reais(k.totais.cobradoPecas)}</strong></td><td /><td className="num">{reais(k.totais.custoPecas)}</td><td /><td className="num">{reais(k.totais.lucroPecas)}</td><td className="num">{pct(k.totais.margemPecas)}</td></tr>
          </tbody>
        </table>
      </div>
      <p className="suave pequeno">Preço certo = sugerido pela planilha Makita (custo × 2,2), senão o preço do cadastro do Bling. Linha vermelha = abaixo do custo, peça Makita abaixo do preço da planilha ou compra local com margem abaixo de {REGRA_PRECO_PADRAO.margemLocal}% (peça pequena não fica vermelha).</p>
    </>
  ) : null;
  const painelObs = p ? (
    <>
      <div className="colunas-revisao">
        {[
          { t: "Sugestões ao consultor", l: p.sugestoes },
          { t: "Confirmar com o técnico", l: p.confirmar },
          { t: "O que confere", l: p.confere },
          { t: "Alertas do cálculo fixo (sem IA)", l: k?.alertas ?? [] },
        ].filter((x) => x.l.length).map((x) => (
          <div key={x.t}>
            <h3>{x.t}</h3>
            <ul>{x.l.map((y, i) => <li key={i}>{y}</li>)}</ul>
          </div>
        ))}
      </div>
    </>
  ) : null;
  const painelCliente = k && !garantia ? (
    <>
      <EvidenciasRisco risco={riscos.find((r) => r.chave === "fechamento") ?? null} />
      <ul className="pequeno">
        <li>Cliente: {cab.cliente ?? "—"} · contato {cab.celular ?? "sem celular no cadastro"}{cab.kommo && <>{" · "}<a href={cab.kommo} target="_blank" rel="noreferrer">abrir no Kommo</a></>}</li>
        <li>Máquina nova: {k.maquinaNova ? `${reais(k.maquinaNova.preco)} (${k.maquinaNova.nome})` : "preço indisponível no Bling"}</li>
        <li>{k.historico ? `${k.historico.modelo}: ${k.historico.aprovacao}% aprovam no geral (${k.historico.aprovadas + k.historico.recusadas} OS)${k.historico.faixaDaOs ? `; nesta faixa (${k.historico.faixaDaOs.rotulo}) ${k.historico.faixaDaOs.aprovacao}% de ${k.historico.faixaDaOs.n} OS` : "; sem dado suficiente nesta faixa"}.` : "Sem histórico de aprovação do modelo."}</li>
        <li className="suave">Histórico individual do cliente (pagamento e retirada): ainda não medido pelo sistema.</li>
      </ul>
      <p className="suave pequeno">Taxa histórica não é garantia de aprovação deste cliente.</p>
      <ModoCliente texto={rascunhoCliente(k, cenarios)} />
    </>
  ) : null;
  const riscoDe = (c: string) => riscos.find((r) => r.chave === c) ?? null;
  const nivelDe = (c: string) => riscoDe(c)?.nivel;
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
        {selo && <p className="faixa-garantia" data-teste="faixa-garantia">🛡 {selo}: zere no Bling as peças cobertas e a mão de obra.</p>}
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
              <span className="suave pequeno">versão {rev.versao} · {hora(rev.criado_em)} · {rev.origem === "auto" ? "automática" : "pedida na tela"}{rev.modelo ? ` · ${rev.modelo}` : ""} · {rev.documento_versao ? `documento mestre v${rev.documento_versao}` : "sem documento mestre"}</span>
            </p>
            {p ? <p data-teste="resumo-ia"><strong>{p.resumo}</strong></p> : rev.erro && <p className="mensagem erro">{rev.erro}</p>}
            {indicadores.length > 0 && <Indicadores itens={indicadores} />}
            {riscos.length > 0 && <RadarRiscos riscos={riscos} />}
            {oportunidade && <p className="oportunidade" data-teste="oportunidade"><strong>Oportunidade:</strong> {oportunidade}</p>}
            {dominante && <p className="proxima-acao" data-teste="proxima-acao"><strong>Próxima ação:</strong> {dominante.acao} <span className="suave">({dominante.responsavel})</span></p>}
            {p && (
              <div data-teste="o-que-corrigir">
                {corrigir.length ? (
                  <>
                    <h3>O que corrigir{corrigir.length > 3 ? ` (${corrigir.length})` : ""}</h3>
                    <ol className={rev.erro_tecnico ? "mensagem erro" : undefined}>{pontosTopo.map((x, i) => <li key={i}>{x}</li>)}</ol>
                    {corrigir.length > pontosTopo.length && (
                      <details className="pequeno"><summary>Ver mais {corrigir.length - pontosTopo.length}</summary>
                        <ol start={pontosTopo.length + 1}>{corrigir.slice(pontosTopo.length).map((x, i) => <li key={i}>{x}</li>)}</ol>
                      </details>
                    )}
                  </>
                ) : <p className="suave">A IA não apontou nada para corrigir.</p>}
              </div>
            )}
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
          {!(p && corrigir.length > 0) && <><a href={linkBling(blingId)} target="bling-os" className="botao secundario" data-teste="abrir-bling">🔗 Abrir a OS no Bling</a>{" "}</>}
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

      {k && (
        <Abas abas={[
          { id: "resumo", titulo: "Resumo", painel: <><PlanoAcao blingId={blingId} revisaoId={rev?.id ?? null} itens={plano} estados={Object.fromEntries(acoes.estados)} faltaSql={acoes.faltaSql} /><TabelaCenarios cenarios={cenarios} />{painelObs}{p && <EnsinarIA blingId={blingId} revisaoId={rev?.id ?? null} equipamento={String(os.equipamento ?? "")} recomendacao={p.resumo} />}</> },
          ...(garantia ? [{ id: "garantia", titulo: k.os.garantiaFabricante ? "Garantia de fabricante" : "Garantia", painel: painelGarantia }] : []),
          ...(!garantia ? [{ id: "financeiro", titulo: "Financeiro", nivel: nivelDe("financeiro"), painel: <><EvidenciasRisco risco={riscoDe("financeiro")} />{painelLucro}</> }] : []),
          { id: "prazo", titulo: "Prazo", nivel: nivelDe("prazo"), painel: <><EvidenciasRisco risco={riscoDe("prazo")} />{painelLogistica}</> },
          ...(!garantia ? [{ id: "cliente", titulo: "Cliente", nivel: nivelDe("fechamento"), painel: painelCliente }] : []),
          { id: "tecnica", titulo: "Técnica", nivel: nivelDe("tecnico"), painel: <><EvidenciasRisco risco={riscoDe("tecnico")} />{painelVista}</> },
          ...(!garantia ? [{ id: "hunter", titulo: "Hunter", contagem: hunter.length ? String(hunter.length) : undefined, painel: painelHunter ?? <p className="suave">Todas as peças têm estoque: Hunter não é necessário.</p> }] : []),
        ]} inicial={garantia ? "garantia" : "resumo"} />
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
