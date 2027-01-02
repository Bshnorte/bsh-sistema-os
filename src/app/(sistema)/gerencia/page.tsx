import Link from "next/link";
import { exigirGestor } from "@/lib/usuario";
import { dataCurta, reais } from "@/lib/atendimento";
import {
  ALERTAS_DESDE, ESTACOES, GARGALO_SALDO, MAPA_VERSAO, PASSIVO_DIAS, ROTULO_DESVIO, estacao, metaFaturamento,
  type ChaveEstacao, type ParteCascata,
} from "@/lib/gerencia";
import { BotaoResumo } from "../resumo/ResumoOS";
import { carregarGerencia, type CaixaEstacao, type OsGerencia } from "./dados";
import { PrevisaoCaixa } from "./PrevisaoCaixa";
import { AbasGerencia } from "./Abas";
import { contarParaAprovar } from "./compras/dados";
import { marcarPassivoConferida, salvarMetas } from "./acoes";

// Central Gerencial (gestor, 17/12/2026): modelo "Ciclo do dinheiro", visual do protótipo v4.
// Pedaços G1 (1 Onde estamos?) e G2 (2 Onde o dinheiro está preso?), autorizados em 17/12/2026.
// Só o gestor vê. Só leitura: números por cálculo fixo do sistema, nada vai ao Bling.
// As perguntas 3 (O que fazer e quem) e 4 (Funcionou?) e a frase da IA vêm em outros pedaços.
type Params = Record<string, string | undefined>;

const MAX_LINHAS = 200;
const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const mil = (v: number) => `R$ ${(v / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
const inteiro = (v: number | null) => (v == null ? "—" : `R$ ${Math.round(v).toLocaleString("pt-BR")}`);
const limitar = (v: number) => Math.max(0, Math.min(100, v));

/** Cor do estado do dinheiro de cada estação (faixas sob o fluxo). */
const ESTADO_DA_ESTACAO: Partial<Record<ChaveEstacao, "neg" | "apr" | "rec" | "ent">> = {
  entrada: "ent", orcamento: "neg", consultor: "neg", negociacao: "neg", pecas: "apr", oficina: "apr", pronta: "rec",
};
const FLUXO: ChaveEstacao[] = ["entrada", "orcamento", "consultor", "negociacao", "pecas", "oficina", "pronta"];

function Alavanca({ rotulo, valor, razao, linha, teste }: { rotulo: string; valor: string; razao: number | null; linha: string; teste: string }) {
  const r = razao ?? 0;
  return (
    <div data-teste={teste}>
      <span>{rotulo}</span>
      <b>{valor}</b>
      <div className="cg-medidor"><div style={{ width: `${limitar(r * 100)}%`, background: r < 0.85 ? "var(--cg-vermelho)" : r < 1 ? "var(--cg-ambar)" : "var(--cg-verde)" }} /></div>
      <span className="cg-sob">{razao == null ? "sem dados ainda" : `${Math.round(r * 100)}% do ritmo`} · {linha}</span>
    </div>
  );
}

function Cascata({ partes, diferenca }: { partes: ParteCascata[]; diferenca: number }) {
  // Cada parte começa onde a anterior terminou; positivo = faltou, negativo = ajudou.
  const pos = partes.map((p, i) => {
    const de = partes.slice(0, i).reduce((s, q) => s + q.valor, 0);
    return { ...p, de, ate: de + p.valor };
  });
  const pontos = [0, ...pos.map((p) => p.ate), diferenca];
  const min = Math.min(...pontos);
  const max = Math.max(...pontos);
  const escala = max - min || 1;
  const x = (v: number) => ((v - min) / escala) * 100;
  return (
    <div className="cg-cascata" data-teste="cascata">
      {pos.map((p) => (
        <div key={p.chave} className="cg-linha-cascata" data-teste={`cascata-${p.chave}`}>
          <span><b>{p.rotulo}</b></span>
          <div className="cg-barra-cascata">
            {p.valor !== 0 && (
              <div className={p.valor > 0 ? (p.chave === "sem_decisao" ? "falta neg" : "falta") : "ajudou"}
                style={{ left: `${x(Math.min(p.de, p.ate))}%`, width: `${Math.max(0.8, Math.abs(x(p.ate) - x(p.de)))}%` }} />
            )}
          </div>
          <span>{p.valor > 0 ? "falta " : p.valor < 0 ? "ajudou " : ""}{mil(Math.abs(p.valor))} · <span className="cg-mudo">{p.detalhe}</span></span>
        </div>
      ))}
      <div className="cg-linha-cascata">
        <span><b>Total</b></span>
        <div className="cg-barra-cascata"><div className="total" style={{ left: `${x(Math.min(0, diferenca))}%`, width: `${Math.max(0.8, Math.abs(x(diferenca) - x(0)))}%` }} /></div>
        <span><b>{diferenca >= 0 ? `falta ${mil(diferenca)}` : `${mil(-diferenca)} acima do ritmo`}</b></span>
      </div>
    </div>
  );
}

function Estacao({ c, max, ativa }: { c: CaixaEstacao; max: number; ativa: boolean }) {
  const e = estacao(c.chave);
  const saldo = c.semana.entrou - c.semana.saiu;
  const altura = c.valor > 0 ? Math.max(6, Math.sqrt(c.valor / max) * 100) : 3;
  return (
    <Link href={ativa ? "/gerencia#lista" : `/gerencia?est=${c.chave}#lista`} className={`cg-estacao${c.gargalo ? " gargalo" : ""}${ativa ? " ativa" : ""}`}
      data-teste={`est-${c.chave}`} title={`Dono: ${e.dono} · prazo: ${e.prazo}. Clique para ver as OS.`}>
      <div className="nome">{e.rotulo}</div>
      <div className="dono">{e.dono}</div>
      <div className="area"><div className={`barra ${ESTADO_DA_ESTACAO[c.chave] ?? "ent"}`} style={{ height: `${altura}%` }} /></div>
      <div className="valor">{c.chave === "entrada" ? `${c.qtd} OS` : mil(c.valor)}</div>
      <div className="qtd">{c.chave === "entrada" ? "ainda sem orçamento" : `${c.qtd} OS`}{c.atrasadas ? <> · <span className="cg-vermelho">{c.atrasadas} atrasada{c.atrasadas === 1 ? "" : "s"}</span></> : null}</div>
      <span className="saldo">{saldo > 0 ? `+${saldo} acumulando` : saldo < 0 ? `escoando ${-saldo}` : "equilibrada"}</span>
      <div className="cano" title="OS que saíram desta estação nos últimos 7 dias">{c.semana.saiu}/sem</div>
    </Link>
  );
}

export default async function PaginaGerencia({ searchParams }: { searchParams: Promise<Params> }) {
  await exigirGestor();
  const p = await searchParams;
  const [d, compras] = await Promise.all([carregarGerencia(), contarParaAprovar().catch(() => 0)]);
  const { metas, central: g } = d;

  const est = ESTACOES.find((e) => e.chave === p.est)?.chave ?? null;
  const vendo = p.ver === "atrasadas" ? "atrasadas" : p.ver === "passivo" ? "passivo" : est ? "estacao" : "fora";
  const passivoIds = new Set(g.passivo.lista.map((o) => o.bling_id));
  let lista: OsGerencia[] =
    vendo === "passivo" ? g.passivo.lista
      : d.lista.filter((o) =>
        vendo === "fora" ? o.desvios.length > 0
          : vendo === "atrasadas" ? o.faixa === "vermelho" && o.estacao !== "sem_conserto" && !passivoIds.has(o.bling_id)
            : o.estacao === est && !passivoIds.has(o.bling_id),
      );
  lista = [...lista].sort((a, b) =>
    vendo === "passivo"
      ? Number(g.passivo.conferidas.has(a.bling_id)) - Number(g.passivo.conferidas.has(b.bling_id)) || (b.falta ?? b.valor ?? 0) - (a.falta ?? a.valor ?? 0)
      : b.desvios.length - a.desvios.length || (b.falta ?? b.valor ?? 0) - (a.falta ?? a.valor ?? 0) || (b.dias ?? 0) - (a.dias ?? 0));
  const totalFora = d.lista.filter((o) => o.desvios.length > 0).length;
  const totalAtrasadas = d.lista.filter((o) => o.faixa === "vermelho" && o.estacao !== "sem_conserto" && !passivoIds.has(o.bling_id)).length;
  const tituloLista =
    vendo === "fora" ? `OS fora do mapa (${totalFora})`
      : vendo === "atrasadas" ? `Paradas além do prazo (${totalAtrasadas})`
        : vendo === "passivo" ? `Passivo antigo para conferir (${g.passivo.lista.length})`
          : `${estacao(est!).rotulo} (${lista.length})`;

  // 1 Onde estamos
  const meta = metaFaturamento(metas);
  const rit = g.aprovado.ritmo;
  const naRegua = (v: number) => limitar((v / Math.max(meta, rit.projecao, 1)) * 100);
  const atrasado = rit.esperadoAteHoje > g.aprovado.valor;
  const al = g.alavancas;

  // 2 Onde o dinheiro está preso
  const caixas = FLUXO.map((k) => d.caixas.find((c) => c.chave === k)!).filter(Boolean);
  const semConserto = d.caixas.find((c) => c.chave === "sem_conserto");
  const maxValor = Math.max(1, ...caixas.map((c) => c.valor), g.saidaSemana.valor);
  const conferidasNoPassivo = g.passivo.lista.filter((o) => g.passivo.conferidas.has(o.bling_id)).length;
  const gargalos = caixas.filter((c) => c.gargalo).map((c) => estacao(c.chave).rotulo);

  return (
    <div className="tela-gerencia central-gerencial">
      <AbasGerencia aqui="ciclo" compras={compras} />
      <div className="cartao-titulo-linha">
        <div>
          <h1>Central Gerencial</h1>
          <p className="suave pequeno">
            Ciclo do dinheiro · {new Date(`${d.hoje}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" })} · mapa {MAPA_VERSAO} · só o gestor vê · só leitura (nada vai ao Bling).
          </p>
        </div>
        <details className="ajuste-metas" data-teste="ajuste-metas">
          <summary className="botao-link">⚙ Metas do mês</summary>
          <form action={salvarMetas} className="form-metas">
            <label>Entrada (máquinas/mês)<input name="entrada" inputMode="numeric" defaultValue={metas.entrada} required /></label>
            <label>Aprovação (%)<input name="aprovacao" inputMode="decimal" defaultValue={Math.round(metas.aprovacao * 100)} required /></label>
            <label>Ticket médio (R$)<input name="ticket" inputMode="decimal" defaultValue={metas.ticket} required /></label>
            <label>Não aprovadas devolvidas (%)<input name="devolvidas" inputMode="decimal" defaultValue={Math.round(metas.devolvidas * 100)} required /></label>
            <label>Não aprovadas para repositório (%)<input name="repositorio" inputMode="decimal" defaultValue={Math.round(metas.repositorio * 100)} required /></label>
            <p className="suave pequeno">Meta do mês = entrada × aprovação × ticket = <strong>{reais(meta)}</strong></p>
            <button type="submit">Salvar metas</button>
          </form>
        </details>
      </div>

      {p.ok === "metas" && <p className="mensagem sucesso pequeno">Metas salvas.</p>}
      {p.erro === "metas" && <p className="mensagem erro pequeno" role="alert">Não consegui salvar as metas.</p>}
      {p.erro === "passivo" && <p className="mensagem erro pequeno" role="alert">Não consegui marcar a OS do passivo.</p>}
      {!d.metasNoBanco && <p className="mensagem aviso pequeno" data-teste="metas-iniciais">Usando as metas ditas em 17/12/2026 (300 entradas, 90% aprovação, R$ 350). Ajuste em ⚙ Metas do mês.</p>}

      <div className="cg-linha1">
        <section className="cg-cartao" aria-label="Onde estamos" data-teste="onde-estamos">
          <div className="cg-h"><i>1</i>Onde estamos?</div>
          <div className="cg-kp">
            <div><span>Aprovado no mês</span><b className="cg-grande" data-teste="aprovado-mes">{mil(g.aprovado.valor)}</b></div>
            <div><span>Ritmo esperado hoje</span><b className="cg-medio">{mil(rit.esperadoAteHoje)}</b></div>
            <div><span>Projeção no fim do mês</span><b className="cg-medio">{mil(rit.projecao)}</b></div>
            <div><span>Meta do mês</span><b className="cg-medio">{mil(meta)}</b></div>
          </div>
          <div className="cg-regua" aria-hidden="true">
            <div className="trilho" />
            <div className="projecao" style={{ width: `${naRegua(rit.projecao)}%` }} />
            {atrasado && <div className="buraco" style={{ left: `${naRegua(g.aprovado.valor)}%`, width: `${naRegua(rit.esperadoAteHoje) - naRegua(g.aprovado.valor)}%` }} />}
            <div className="feito" style={{ width: `${naRegua(g.aprovado.valor)}%` }} />
            <div className="marca-hoje" style={{ left: `${naRegua(rit.esperadoAteHoje)}%` }} />
            <span className="rotulo cima" style={{ left: `${naRegua(g.aprovado.valor)}%` }}><b>aprovado</b></span>
            <span className="rotulo cima" style={{ left: `${naRegua(rit.esperadoAteHoje)}%`, color: "var(--cg-vermelho)" }}><b>ritmo hoje</b></span>
            <span className="rotulo baixo" style={{ left: `${naRegua(rit.projecao)}%`, color: "var(--marca)" }}>projeção</span>
            <span className="rotulo baixo" style={{ left: `${naRegua(meta)}%` }}><b>meta</b></span>
          </div>
          <div className="cg-alavancas">
            <Alavanca teste="alav-entradas" rotulo="Entradas" valor={`${al.entradas.real} de ${al.entradas.esperado}`}
              razao={al.entradas.esperado ? al.entradas.real / al.entradas.esperado : null} linha={`meta ${metas.entrada} no mês`} />
            <Alavanca teste="alav-aprovacao" rotulo="Aprovação" valor={`${pct(al.aprovacao.real)} de ${pct(metas.aprovacao)}`}
              razao={al.aprovacao.real == null ? null : al.aprovacao.real / metas.aprovacao} linha={`${al.aprovacao.decididas} OS do mês decididas`} />
            <Alavanca teste="alav-ticket" rotulo="Ticket médio" valor={`${inteiro(al.ticket.real)} de ${inteiro(metas.ticket)}`}
              razao={al.ticket.real == null ? null : al.ticket.real / metas.ticket} linha="aprovadas que entraram no mês" />
          </div>
          <p className="cg-nota">
            {g.aprovado.qtd} OS aprovadas no mês, contadas pela data da aprovação (decisão de 17/12). Entradas, aprovação e ticket: OS que entraram neste mês.
            {g.aprovado.estimadas > 0 && <> {g.aprovado.estimadas} entraram no mês e foram aprovadas antes de o registro começar (11/12): contam no mês, com data estimada.</>}
          </p>
        </section>

        <section className="cg-cartao" aria-label="De onde vem a diferença" data-teste="diferenca">
          <div className="cg-h">De onde vem a diferença</div>
          <p className="cg-grande" style={{ color: g.cascata.diferenca > 0 ? "var(--cg-vermelho)" : "var(--cg-verde)" }}>
            {g.cascata.diferenca > 0 ? mil(g.cascata.diferenca) : `+ ${mil(-g.cascata.diferenca)}`}
          </p>
          <p className="cg-nota" style={{ margin: "4px 0 14px" }}>
            {g.cascata.diferenca > 0 ? "a recuperar até hoje" : "acima do ritmo de hoje"}, separado em OS que ainda vão decidir e nas 3 alavancas da meta, medidas nas OS que entraram neste mês (safra).
          </p>
          <Cascata partes={g.cascata.partes} diferenca={g.cascata.diferenca} />
        </section>
      </div>

      <section className="cg-cartao" aria-label="Onde o dinheiro está preso" data-teste="dinheiro-preso">
        <div className="cg-h"><i>2</i>Onde o dinheiro está preso?</div>
        <p className="cg-nota" style={{ margin: "-6px 0 14px" }}>
          Altura da barra = R$ parado na estação (a Pronta mostra o que falta receber). Número no cano = OS que saíram nos últimos 7 dias.
          {" "}<b className="cg-vermelho">●</b> gargalo: entraram {GARGALO_SALDO} ou mais OS do que saíram na semana{gargalos.length ? <> (<b>{gargalos.join(", ")}</b>)</> : " (nenhum agora)"}.
        </p>
        <div className="cg-rolagem">
          <div className="cg-fluxo-largo">
            <div className="cg-fluxo">
              {caixas.map((c) => <Estacao key={c.chave} c={c} max={maxValor} ativa={est === c.chave} />)}
              <div className="cg-estacao saida" data-teste="est-saida" title="OS finalizadas com conserto nos últimos 7 dias">
                <div className="nome">Saída</div>
                <div className="dono">finalizadas na semana</div>
                <div className="area"><div className="barra sai" style={{ height: `${g.saidaSemana.valor > 0 ? Math.max(6, Math.sqrt(g.saidaSemana.valor / maxValor) * 100) : 3}%` }} /></div>
                <div className="valor">{mil(g.saidaSemana.valor)}</div>
                <div className="qtd">{g.saidaSemana.qtd} OS na semana</div>
              </div>
            </div>
            <div className="cg-faixas" data-teste="estados">
              <div className="ent" style={{ gridColumn: "1 / span 1" }}><span className="cg-mudo">sem valor ainda</span></div>
              <div className="neg" style={{ gridColumn: "2 / span 3" }}><span>Em negociação</span><b>{mil(g.estados.negociacao.valor)}</b>{g.estados.negociacao.qtd} OS antes da decisão</div>
              <div className="apr" style={{ gridColumn: "5 / span 2" }}><span>Aprovado</span><b>{mil(g.estados.aprovado.valor)}</b>{g.estados.aprovado.qtd} OS em peças e oficina</div>
              <div className="rec" style={{ gridColumn: "7 / span 1" }}><span>A receber</span><b>{mil(g.estados.aReceber.valor)}</b>{g.estados.aReceber.qtd} prontas sem pagar</div>
              <div className="sai" style={{ gridColumn: "8 / span 1" }}><span>Recebido</span><b className="cg-mudo">em breve</b>pagamento da OS ainda não é lido (pedaço G5)</div>
            </div>
            <div className="cg-laco">
              <span>↳ Sem conserto: {semConserto ? <Link href="/gerencia?est=sem_conserto#lista"><b>{semConserto.qtd} máquinas na loja</b></Link> : "—"}
                {" "}· <b>{g.semConsertoSemana.qtd}</b> saíram sem conserto na semana (taxa de análise: a conferir)</span>
              <span>Os estados não se somam: cada OS está em um só. O passivo antigo fica fora das estações (pista ao lado).</span>
            </div>
          </div>
        </div>
        <p className="cg-nota" style={{ marginTop: 8 }}>Entradas e saídas das estações vêm das mudanças de situação gravadas pelo sistema desde 11/12/2026 (últimos 7 dias, desde {dataCurta(g.semanaDesde)}).</p>
      </section>

      <PrevisaoCaixa hoje={d.hoje} />

      <div className="cg-linha3">
        <section className="cg-cartao" id="lista" data-teste="lista-gerencia">
          <div className="cartao-titulo-linha">
            <h2>{tituloLista}</h2>
            <div className="pequeno cg-filtros">
              {vendo !== "fora" && <Link href="/gerencia#lista">Fora do mapa ({totalFora})</Link>}
              {vendo !== "atrasadas" && <Link href="/gerencia?ver=atrasadas#lista">Atrasadas ({totalAtrasadas})</Link>}
              {vendo !== "passivo" && <Link href="/gerencia?ver=passivo#lista">Passivo antigo ({g.passivo.lista.length})</Link>}
            </div>
          </div>
          {vendo === "fora" && <p className="cg-nota">Alertas do mapa só para OS que entraram a partir de {dataCurta(ALERTAS_DESDE)}. Clique numa estação acima para ver as OS dela.</p>}
          {lista.length === 0 ? (
            <p className="suave">Nenhuma OS aqui.</p>
          ) : (
            <div className="tabela-rolagem">
              <table className="tabela-padrao">
                <thead>
                  <tr><th>OS</th><th>Cliente / máquina</th><th>Situação</th><th>Tempo</th><th>Valor</th><th>Dono</th><th>{vendo === "passivo" ? "Conferência" : "O que está fora do mapa"}</th></tr>
                </thead>
                <tbody>
                  {lista.slice(0, MAX_LINHAS).map((o) => {
                    const conferida = g.passivo.conferidas.has(o.bling_id);
                    return (
                      <tr key={o.bling_id} className={vendo === "passivo" && conferida ? "cg-conferida" : undefined}>
                        <td><BotaoResumo blingId={o.bling_id} numero={o.numero} comoNumero /><br /><span className="suave pequeno">{o.data ? dataCurta(o.data.slice(0, 10)) : ""}</span></td>
                        <td>{o.cliente}<br /><span className="suave pequeno">{o.maquina}</span></td>
                        <td>{o.situacao}</td>
                        <td className={`faixa-${o.faixa}`}>{o.dias == null ? "—" : `${o.estimado ? "≥ " : ""}${o.dias} ${o.uteis ? (o.dias === 1 ? "dia útil" : "dias úteis") : o.dias === 1 ? "dia" : "dias"}`}</td>
                        <td>{reais(o.falta ?? o.valor)}</td>
                        <td>{o.estacao ? estacao(o.estacao as ChaveEstacao).dono : "Gestor"}</td>
                        <td className="desvios">
                          {vendo === "passivo" ? (
                            <form action={marcarPassivoConferida}>
                              <input type="hidden" name="bling_id" value={o.bling_id} />
                              <input type="hidden" name="marcar" value={conferida ? "0" : "1"} />
                              <button type="submit" className={conferida ? "botao-secundario" : undefined} data-teste="conferir">{conferida ? "✓ Conferida (desfazer)" : "Marcar conferida"}</button>
                            </form>
                          ) : o.desvios.length === 0 ? <span className="suave">—</span> : o.desvios.map((x, i) => (
                            <div key={i}><span className="selo">{ROTULO_DESVIO[x.tipo]}</span> {x.texto}</div>
                          ))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {lista.length > MAX_LINHAS && <p className="suave pequeno">Mostrando {MAX_LINHAS} de {lista.length}.</p>}
            </div>
          )}
        </section>

        <section className="cg-cartao cg-pista" aria-label="Passivo antigo" data-teste="passivo">
          <div className="cg-h">Pista separada · passivo antigo</div>
          <p><b className="cg-grande" style={{ fontSize: 28 }}>{g.passivo.lista.length} OS</b> <b style={{ fontSize: 20 }}>· {mil(g.passivo.valor)}</b></p>
          <div className="cg-progresso"><div style={{ width: `${g.passivo.lista.length ? (conferidasNoPassivo / g.passivo.lista.length) * 100 : 0}%` }} /></div>
          <p className="pequeno"><b>{conferidasNoPassivo} de {g.passivo.lista.length}</b> conferidas · meta proposta 20 por semana</p>
          <p className="cg-nota" style={{ marginTop: 6 }}>
            OS abertas em Peças, Oficina ou Pronta que entraram há mais de {PASSIVO_DIAS} dias. Ficam fora das estações acima e da prioridade do dia.
          </p>
          <Link className="botao-link" href="/gerencia?ver=passivo#lista" style={{ display: "inline-block", marginTop: 10 }}>Abrir lista de conferência</Link>
        </section>
      </div>
    </div>
  );
}
