import Link from "next/link";
import { exigirGestor } from "@/lib/usuario";
import { dataCurta, reais } from "@/lib/atendimento";
import { ALERTAS_DESDE, ESTACOES, MAPA_VERSAO, ROTULO_DESVIO, estacao, metaFaturamento, type ChaveEstacao, type Ritmo } from "@/lib/gerencia";
import { BotaoResumo } from "../resumo/ResumoOS";
import { carregarGerencia, type OsGerencia } from "./dados";
import { salvarMetas } from "./acoes";

// Página Gerência, pedaço 1 (proposta "IA gerencial e Página Gerência" v0.1, aprovada
// pelo gestor em 17/12/2026). Só o gestor vê. Sem IA ainda: números do mês contra as
// metas, funil pelas estações do mapa (fluxo aprovado) e OS fora do mapa. Só leitura.
type Params = Record<string, string | undefined>;

const MAX_LINHAS = 200;
const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const SELO: Record<Ritmo["faixa"], string> = { verde: "🟢 no ritmo", amarelo: "🟡 pouco abaixo", vermelho: "🔴 abaixo", sem: "" };

function CartaoMeta({ rotulo, valor, linha, cor, teste }: { rotulo: string; valor: React.ReactNode; linha: React.ReactNode; cor: string; teste: string }) {
  return (
    <div className={`cartao-painel g-ger-${cor}`} data-teste={teste}>
      <div className="corpo">
        <span className="rotulo">{rotulo}</span>
        <strong>{valor}</strong>
        <span className="qtd">{linha}</span>
      </div>
    </div>
  );
}

const corDe = (real: number | null, meta: number) => (real == null ? "sem" : real >= meta ? "verde" : real >= meta * 0.9 ? "amarelo" : "vermelho");

export default async function PaginaGerencia({ searchParams }: { searchParams: Promise<Params> }) {
  await exigirGestor();
  const p = await searchParams;
  const d = await carregarGerencia();
  const { metas, mes } = d;

  const est = ESTACOES.find((e) => e.chave === p.est)?.chave ?? null;
  const vendo = p.ver === "atrasadas" ? "atrasadas" : est ? "estacao" : "fora";
  let lista: OsGerencia[] = d.lista.filter((o) =>
    vendo === "fora" ? o.desvios.length > 0 : vendo === "atrasadas" ? o.faixa === "vermelho" && o.estacao !== "sem_conserto" : o.estacao === est,
  );
  lista = [...lista].sort((a, b) => b.desvios.length - a.desvios.length || (b.falta ?? b.valor ?? 0) - (a.falta ?? a.valor ?? 0) || (b.dias ?? 0) - (a.dias ?? 0));
  const totalFora = d.lista.filter((o) => o.desvios.length > 0).length;
  const totalAtrasadas = d.lista.filter((o) => o.faixa === "vermelho" && o.estacao !== "sem_conserto").length;
  const antigasAbertas = d.lista.filter((o) => (o.data ?? "").slice(0, 10) < ALERTAS_DESDE).length;

  // Por dono: OS fora do mapa e valor, para saber quem cobrar.
  const porDono = new Map<string, { qtd: number; valor: number }>();
  for (const o of d.lista) {
    if (!o.desvios.length) continue;
    const dono = o.estacao ? estacao(o.estacao).dono : "Gestor";
    const x = porDono.get(dono) ?? { qtd: 0, valor: 0 };
    x.qtd++;
    x.valor += o.valor ?? 0;
    porDono.set(dono, x);
  }

  const tituloLista =
    vendo === "fora" ? `OS fora do mapa (${totalFora})` : vendo === "atrasadas" ? `Paradas além do prazo (${totalAtrasadas})` : `Estação ${estacao(est!).numero} · ${estacao(est!).rotulo} (${lista.length})`;
  const r = mes.recusadas;

  return (
    <div className="tela-gerencia">
      <div className="cartao-titulo-linha">
        <div>
          <h1>Gerência</h1>
          <p className="suave pequeno">
            Mês de {new Date(`${d.hoje}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" })} · mapa {MAPA_VERSAO} · só o gestor vê · só leitura (nada vai ao Bling).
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
            <p className="suave pequeno">Meta de faturamento = entrada × aprovação × ticket = <strong>{reais(metaFaturamento(metas))}</strong></p>
            <button type="submit">Salvar metas</button>
          </form>
        </details>
      </div>

      {p.ok === "metas" && <p className="mensagem sucesso pequeno">Metas salvas.</p>}
      {p.erro === "metas" && <p className="mensagem erro pequeno" role="alert">Não consegui salvar as metas.</p>}
      {!d.metasNoBanco && <p className="mensagem aviso pequeno" data-teste="metas-iniciais">Usando as metas ditas em 17/12/2026 (300 entradas, 90% aprovação, R$ 350). Ajuste em ⚙ Metas do mês.</p>}

      <section className="cuidar-hoje cartao" data-teste="cuidar-hoje">
        <h2>O que cuidar hoje</h2>
        <p className="suave pequeno">
          O resumo escrito pela IA chega nos próximos pedaços (teste cego ChatGPT x Claude). Por enquanto, as regras do mapa:
        </p>
        <ul className="lista-cuidar">
          <li><Link href="/gerencia">{totalFora} OS fora do mapa</Link> (entradas a partir de {dataCurta(ALERTAS_DESDE)})</li>
          <li><Link href="/gerencia?ver=atrasadas">{totalAtrasadas} OS paradas além do prazo da estação</Link></li>
          <li>Prontas esperando retirada: <strong>{reais(d.dinheiro.prontas)}</strong> a receber{d.dinheiro.estadia > 0 ? <> · estadia acumulada {reais(d.dinheiro.estadia)}</> : null}</li>
          {mes.entrada.faixa === "vermelho" && <li>Entrada do mês abaixo do ritmo da meta: reforçar captação.</li>}
        </ul>
      </section>

      <section className="cartoes-painel" data-teste="numeros-mes">
        <CartaoMeta teste="c-entrada" cor={mes.entrada.faixa} rotulo="Entrada do mês"
          valor={<>{mes.entrada.realizado} <span className="selo-ritmo">{SELO[mes.entrada.faixa]}</span></>}
          linha={<>meta {metas.entrada} · esperado até hoje {mes.entrada.esperadoAteHoje} · projeção {mes.entrada.projecao}</>} />
        <CartaoMeta teste="c-faturamento" cor={mes.faturamento.faixa} rotulo="Faturamento aprovado"
          valor={reais(mes.faturamento.realizado)}
          linha={<>meta {reais(mes.faturamento.meta)} · até hoje {reais(mes.faturamento.esperadoAteHoje)} · projeção {reais(mes.faturamento.projecao)}</>} />
        <CartaoMeta teste="c-potencial" cor="sem" rotulo="Potencial" valor={reais(d.dinheiro.potencial)} linha="falta receber: prontas + em produção" />
        <CartaoMeta teste="c-aprovacao" cor={corDe(mes.aprovacao, metas.aprovacao)} rotulo="Aprovação" valor={pct(mes.aprovacao)} linha={<>meta {pct(metas.aprovacao)} · {mes.decididas} OS do mês decididas</>} />
        <CartaoMeta teste="c-ticket" cor={corDe(mes.ticket, metas.ticket)} rotulo="Ticket médio" valor={reais(mes.ticket)} linha={<>meta {reais(metas.ticket)} · aprovadas do mês</>} />
        <CartaoMeta teste="c-tempo" cor="sem" rotulo="Tempo total" valor={mes.tempoMediano == null ? "—" : `${mes.tempoMediano.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} dias`}
          linha={<>mediana entrada → conclusão · {mes.concluidasMes} concluídas no mês</>} />
      </section>
      <p className="suave pequeno" data-teste="nao-aprovadas">
        Não aprovadas que entraram no mês: <strong>{r.total}</strong> · devolvidas {r.devolvidas} ({pct(r.total ? r.devolvidas / r.total : null)}, meta {pct(metas.devolvidas)}) ·
        repositório {r.repositorio} ({pct(r.total ? r.repositorio / r.total : null)}, meta {pct(metas.repositorio)}) · ainda na loja {r.naLoja}.
        Faturamento e aprovação contam as OS pela data de entrada.
      </p>

      <section className="funil-mapa" data-teste="funil">
        <h2>Funil pelas estações do mapa</h2>
        <div className="estacoes">
          {d.caixas.map((c) => {
            const e = estacao(c.chave);
            return (
              <Link key={c.chave} href={est === c.chave ? "/gerencia" : `/gerencia?est=${c.chave}`} className={`estacao${est === c.chave ? " ativa" : ""}${c.chave === "sem_conserto" ? " ramo" : ""}`} data-teste={`est-${c.chave}`} title={`Dono: ${e.dono} · prazo: ${e.prazo}`}>
                <span className="num">{e.numero}</span>
                <span className="nome">{e.rotulo}</span>
                <strong>{c.qtd}</strong>
                <span className="valor">{reais(c.valor)}</span>
                <span className={`marcas${c.atrasadas ? " tem" : ""}`}>{c.atrasadas} {c.atrasadas === 1 ? "atrasada" : "atrasadas"}</span>
                <span className={`marcas${c.fora ? " tem" : ""}`}>{c.fora} fora do mapa</span>
              </Link>
            );
          })}
          <div className="estacao saida" data-teste="est-saida" title="OS finalizadas (máquina saiu) concluídas neste mês">
            <span className="num">9</span>
            <span className="nome">Saída</span>
            <strong>{d.saidasMes}</strong>
            <span className="valor">finalizadas no mês</span>
          </div>
        </div>
        <p className="suave pequeno">
          Clique numa estação para ver as OS dela. {antigasAbertas} OS abertas entraram antes de {dataCurta(ALERTAS_DESDE)}: contam no funil, mas não nos alertas do mapa (lista do inventário).
        </p>
      </section>

      <div className="gerencia-duas">
        <section className="cartao" data-teste="lista-gerencia">
          <div className="cartao-titulo-linha">
            <h2>{tituloLista}</h2>
            <div className="pequeno">
              {vendo !== "fora" && <Link href="/gerencia">Fora do mapa</Link>}
              {vendo !== "atrasadas" && <> · <Link href="/gerencia?ver=atrasadas">Atrasadas</Link></>}
            </div>
          </div>
          {lista.length === 0 ? (
            <p className="suave">Nenhuma OS aqui.</p>
          ) : (
            <div className="tabela-rolagem">
              <table className="tabela-padrao">
                <thead>
                  <tr><th>OS</th><th>Cliente / máquina</th><th>Situação</th><th>Tempo</th><th>Valor</th><th>Dono</th><th>O que está fora do mapa</th></tr>
                </thead>
                <tbody>
                  {lista.slice(0, MAX_LINHAS).map((o) => (
                    <tr key={o.bling_id}>
                      <td><BotaoResumo blingId={o.bling_id} numero={o.numero} comoNumero /><br /><span className="suave pequeno">{o.data ? dataCurta(o.data.slice(0, 10)) : ""}</span></td>
                      <td>{o.cliente}<br /><span className="suave pequeno">{o.maquina}</span></td>
                      <td>{o.situacao}</td>
                      <td className={`faixa-${o.faixa}`}>{o.dias == null ? "—" : `${o.estimado ? "≥ " : ""}${o.dias} ${o.uteis ? (o.dias === 1 ? "dia útil" : "dias úteis") : o.dias === 1 ? "dia" : "dias"}`}</td>
                      <td>{reais(o.falta ?? o.valor)}</td>
                      <td>{o.estacao ? estacao(o.estacao as ChaveEstacao).dono : "Gestor"}</td>
                      <td className="desvios">
                        {o.desvios.length === 0 ? <span className="suave">—</span> : o.desvios.map((x, i) => (
                          <div key={i}><span className="selo">{ROTULO_DESVIO[x.tipo]}</span> {x.texto}</div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {lista.length > MAX_LINHAS && <p className="suave pequeno">Mostrando {MAX_LINHAS} de {lista.length}.</p>}
            </div>
          )}
        </section>

        <aside className="gerencia-lado">
          <section className="cartao" data-teste="por-dono">
            <h2>Quem cobrar</h2>
            {porDono.size === 0 ? <p className="suave pequeno">Nenhuma OS fora do mapa.</p> : (
              <table className="tabela-padrao">
                <tbody>
                  {[...porDono].sort((a, b) => b[1].qtd - a[1].qtd).map(([dono, x]) => (
                    <tr key={dono}><td>{dono}</td><td style={{ whiteSpace: "nowrap" }}>{x.qtd} OS</td><td>{reais(x.valor)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <section className="cartao" data-teste="dinheiro">
            <h2>Dinheiro</h2>
            <table className="tabela-padrao">
              <tbody>
                <tr><td>Prontas (falta receber)</td><td>{reais(d.dinheiro.prontas)}</td></tr>
                <tr><td>Em produção (falta receber)</td><td>{reais(d.dinheiro.producao)}</td></tr>
                <tr><td>Em negociação (valor cheio)</td><td>{reais(d.dinheiro.negociacao)}</td></tr>
                <tr><td>Estadia acumulada das prontas</td><td>{reais(d.dinheiro.estadia)}</td></tr>
              </tbody>
            </table>
            <p className="suave pequeno">Pago = linhas PG / PAGOU das Observações internas. Lucratividade (custo das peças) chega no pedaço 2.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
