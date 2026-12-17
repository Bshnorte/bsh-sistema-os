import Link from "next/link";
import { exigirGestor } from "@/lib/usuario";
import { ESTACOES, MAPA_VERSAO, estacao, type ChaveEstacao } from "@/lib/gerencia";
import { CATALOGO, type Acontecimento } from "@/lib/bi/acontecimentos";
import { DIAS_FUTURO, JANELA_VELOCIDADE, LINHAS, PRAZO_DIAS, type SituacaoFila } from "@/lib/bi/horizonte";
import { JANELAS, carregarMapaVivo, type ChaveJanela, type DadosMapaVivo, type LinhaHorizonte } from "@/lib/bi/servidor";
import { BotaoResumo } from "../resumo/ResumoOS";

// BSH Pulse · Mapa vivo (gestor, 17/12/2026). Pedaços 1 a 3 do BSH Pulse v0.2, autorizados pelo gestor:
// 1 mapa de processos na tela, 2 mapa vivo na alternativa C "Horizonte" (passado, agora, estimativa),
// 3 acontecimentos por regras (problemas e oportunidades), sem IA. Só leitura: nada vai ao Bling.
type Params = Record<string, string | undefined>;

const mil = (v: number) => `R$ ${(v / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
const reais = (v: number) => `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
const um = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const diaMes = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit" });

const COR: Record<SituacaoFila, { area: string; linha: string; texto: string; rotulo: string }> = {
  folga: { area: "#32D583", linha: "#12965A", texto: "#067647", rotulo: "com folga" },
  no_limite: { area: "#FDB022", linha: "#DC6803", texto: "#B54708", rotulo: "no limite" },
  congestionada: { area: "#F04438", linha: "#D92D20", texto: "#B42318", rotulo: "congestionada" },
  sem_medida: { area: "#98A2B3", linha: "#667085", texto: "#475467", rotulo: "sem saída medida" },
};

// ───────────────────────── Horizonte (alternativa C) ─────────────────────────
const W = 1600, X0 = 250, XAGORA = 1150, XFIM = 1470, ALT_LINHA = 86, TOPO = 44, ALTURA_AREA = 62;

function Horizonte({ d }: { d: DadosMapaVivo }) {
  const t0 = Date.parse(d.passado[0].em);
  const tA = Date.parse(d.agora);
  const xp = (iso: string) => X0 + ((Date.parse(iso) - t0) / Math.max(1, tA - t0)) * (XAGORA - X0);
  const xf = (dia: number) => XAGORA + (dia / DIAS_FUTURO) * (XFIM - XAGORA);
  const H = TOPO + LINHAS.length * ALT_LINHA + 10;

  // Marcas de dia no passado (meia-noite de Manaus = 04:00 UTC).
  const dias: string[] = [];
  for (let t = Date.parse(new Date(t0).toISOString().slice(0, 10) + "T04:00:00Z"); t <= tA; t += 86400000) if (t >= t0) dias.push(new Date(t).toISOString());
  const marcas = dias.filter((_, i) => dias.length <= 8 || i % 2 === 0);

  const pontos = (l: LinhaHorizonte) => d.passado.map((p) => ({ x: xp(p.em), v: p.filas[l.chave]?.qtd ?? 0 }));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mv-horizonte" role="img" aria-label="Filas de cada estação no tempo: passado, agora e estimativa" data-teste="horizonte">
      <rect x={XAGORA} y={TOPO - 8} width={XFIM - XAGORA} height={H - TOPO} fill="#EFF4FF" />
      {marcas.map((m) => (
        <g key={m}>
          <line x1={xp(m)} x2={xp(m)} y1={TOPO - 8} y2={H - 10} stroke="#EAECF0" />
          <text x={xp(m)} y={TOPO - 16} textAnchor="middle" fontSize="13" fill="#475467">{diaMes(m)}</text>
        </g>
      ))}
      {[DIAS_FUTURO / 2, DIAS_FUTURO].map((n) => (
        <g key={n}>
          <line x1={xf(n)} x2={xf(n)} y1={TOPO - 8} y2={H - 10} stroke="#D1E0FF" />
          <text x={xf(n)} y={TOPO - 16} textAnchor={n === DIAS_FUTURO ? "end" : "middle"} fontSize="13" fill="#1D4ED8">+{String(n).replace(".", ",")} dias</text>
        </g>
      ))}
      <text x={XAGORA} y={TOPO - 16} textAnchor="middle" fontSize="13" fontWeight="800" fill="#101828">AGORA</text>

      {d.linhas.map((l, i) => {
        const base = TOPO + (i + 1) * ALT_LINHA - 14;
        const ps = pontos(l);
        const max = Math.max(1, ...ps.map((p) => p.v), ...l.estimativa, l.capacidade ?? 0);
        const y = (v: number) => base - (v / max) * ALTURA_AREA;
        const cor = COR[l.situacao];
        const area = `M${X0} ${base} ` + ps.map((p) => `L${p.x.toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ") + ` L${XAGORA} ${base} Z`;
        const fut = `M${XAGORA} ${base} ` + l.estimativa.map((v, k) => `L${xf(k).toFixed(1)} ${y(v).toFixed(1)}`).join(" ") + ` L${XFIM} ${base} Z`;
        const fim = l.estimativa.at(-1) ?? 0;
        const eventos = d.acontecimentos.filter((a) => a.estacao === l.chave && a.visto_em && Date.parse(a.visto_em) >= t0);
        return (
          <g key={l.chave} data-teste={`linha-${l.chave}`}>
            <title>{`${estacao(l.chave).rotulo}: ${l.agora.qtd} OS agora (${reais(l.agora.valor)}). Entra ${um(l.velocidade.entra)} e sai ${um(l.velocidade.sai)} OS por dia (média de ${JANELA_VELOCIDADE} dias).`}</title>
            <line x1={X0} x2={XFIM} y1={base} y2={base} stroke="#D0D5DD" />
            {l.capacidade != null && <line x1={X0} x2={XFIM} y1={y(l.capacidade)} y2={y(l.capacidade)} stroke="#F79009" strokeWidth="1.5" strokeDasharray="6 6" />}
            <path d={area} fill={cor.area} fillOpacity="0.5" stroke={cor.linha} strokeWidth="2" />
            <path d={fut} fill={cor.area} fillOpacity="0.15" stroke={cor.linha} strokeWidth="2" strokeDasharray="7 6" />
            <text x={XFIM + 10} y={y(fim) + 5} fontSize="14" fontWeight="600" fill="#1D4ED8">{Math.round(fim)} OS</text>
            {eventos.map((a, k) => (
              <circle key={k} cx={xp(a.visto_em!)} cy={base - 6} r="7" fill={a.lado === "problema" ? "#D92D20" : "#12965A"} stroke="#fff" strokeWidth="2.5">
                <title>{`${hora(a.visto_em!)} · ${a.titulo}`}</title>
              </circle>
            ))}
            <text x="16" y={base - 40} fontSize="16" fontWeight="700" fill="#101828">{estacao(l.chave).rotulo}</text>
            <text x="16" y={base - 20} fontSize="13.5" fill={cor.texto}>{l.agora.qtd} OS · {mil(l.agora.valor)}</text>
            <text x="16" y={base - 3} fontSize="12.5" fill="#475467">
              {cor.rotulo}{l.capacidade != null ? ` · cabe ${Math.round(l.capacidade)} no prazo` : ""}
            </text>
          </g>
        );
      })}
      <line x1={XAGORA} x2={XAGORA} y1={TOPO - 8} y2={H - 10} stroke="#101828" strokeWidth="2.5" />
    </svg>
  );
}

// ───────────────────────── Acontecimentos ─────────────────────────
function Cartao({ a }: { a: Acontecimento }) {
  const os = a.os.slice(0, 10);
  return (
    <div className={`mv-acontecimento ${a.lado} ${a.gravidade}`} data-teste={`ac-${a.regra}`}>
      <div className="mv-ac-topo">
        <span className="mv-selo">{a.gravidade === "critico" ? "Crítico" : a.lado === "problema" ? "Atenção" : "Oportunidade"}</span>
        {a.estacao && <span className="mv-est">{estacao(a.estacao).rotulo}</span>}
        <span className="mv-quando">{a.visto_em ? `visto ${hora(a.visto_em)}` : "agora"}</span>
      </div>
      <b>{a.titulo}</b>
      <p>{a.texto}</p>
      {os.length > 0 && (
        <div className="mv-os">
          {os.map((o) => <span key={o.bling_id} title={o.cliente}><BotaoResumo blingId={o.bling_id} numero={o.numero} comoNumero /></span>)}
          {a.os.length > os.length && <span className="suave pequeno">+{a.os.length - os.length}</span>}
        </div>
      )}
    </div>
  );
}

export default async function PaginaMapaVivo({ searchParams }: { searchParams: Promise<Params> }) {
  await exigirGestor();
  const p = await searchParams;
  const janela: ChaveJanela = p.janela === "3d" || p.janela === "7d" ? p.janela : "24h";
  const d = await carregarMapaVivo(janela);
  const problemas = d.acontecimentos.filter((a) => a.lado === "problema");
  const oportunidades = d.acontecimentos.filter((a) => a.lado === "oportunidade");
  const minutos = d.lidoEm ? Math.max(0, Math.round((Date.parse(d.agora) - Date.parse(d.lidoEm)) / 60000)) : null;

  return (
    <div className="tela-mapa-vivo">
      <div className="cartao-titulo-linha">
        <div>
          <h1>Mapa vivo</h1>
          <p className="suave pequeno">
            BSH Pulse · como a operação está funcionando agora, comparada ao mapa de processos {MAPA_VERSAO} · só o gestor vê · só leitura (nada vai ao Bling)
            {minutos != null && <> · última leitura do Bling há {minutos} min</>}
          </p>
        </div>
        <Link href="/gerencia" className="botao-link">Central Gerencial</Link>
      </div>

      <section className="cg-cartao" aria-label="O que mudou" data-teste="o-que-mudou">
        <div className="cartao-titulo-linha">
          <h2>O que mudou · {d.janela.rotulo}</h2>
          <div className="mv-janelas pequeno">
            {(Object.keys(JANELAS) as ChaveJanela[]).map((k) => (
              k === janela ? <b key={k}>{JANELAS[k].rotulo}</b> : <Link key={k} href={`/mapa-vivo?janela=${k}`}>{JANELAS[k].rotulo}</Link>
            ))}
          </div>
        </div>
        <p className="cg-nota">Regras fixas, sem IA, recalculadas a cada abertura com a leitura mais recente do Bling. Crítico só para problema; oportunidade nunca é crítica.</p>
        <div className="mv-colunas">
          <div>
            <h3 className="mv-h3 problema">Problemas ({problemas.length})</h3>
            {problemas.length === 0 ? <p className="suave">Nenhum problema detectado nesta janela.</p> : problemas.map((a, i) => <Cartao key={i} a={a} />)}
          </div>
          <div>
            <h3 className="mv-h3 oportunidade">Oportunidades ({oportunidades.length})</h3>
            {oportunidades.length === 0 ? <p className="suave">Nenhuma oportunidade detectada nesta janela.</p> : oportunidades.map((a, i) => <Cartao key={i} a={a} />)}
          </div>
        </div>
      </section>

      <section className="cg-cartao" aria-label="Horizonte" data-teste="secao-horizonte">
        <h2>Horizonte · passado, agora e estimativa</h2>
        <p className="cg-nota">
          Uma faixa por estação: altura = OS na fila (cada faixa na própria escala). À esquerda do AGORA, o filme reconstruído pelo histórico de situações
          {d.inicioRegistro ? <> (gravado desde {diaMes(d.inicioRegistro)})</> : null}; à direita, a <b>estimativa</b> tracejada se nada mudar: fila + (entra − sai por dia) × dias, com a média dos últimos {JANELA_VELOCIDADE} dias.
          Linha laranja = <b>capacidade no prazo</b> (saída por dia × prazo do mapa): acima dela, a fila já não cabe no prazo. Pontos: <span className="mv-vermelho">●</span> problema, <span className="mv-verde">●</span> oportunidade. Passa o mouse para ver detalhes.
        </p>
        <div className="mv-rolagem"><Horizonte d={d} /></div>
        <div className="tabela-rolagem">
          <table className="tabela-padrao mv-tabela" data-teste="tabela-horizonte">
            <thead><tr><th>Estação</th><th>Agora</th><th>Entra / dia</th><th>Sai / dia</th><th>Cabe no prazo</th><th>Situação</th><th>Em {DIAS_FUTURO} dias (estimativa)</th><th>Esvazia em (estimativa)</th></tr></thead>
            <tbody>
              {d.linhas.map((l) => (
                <tr key={l.chave}>
                  <td><b>{estacao(l.chave).rotulo}</b></td>
                  <td>{l.agora.qtd} OS · {reais(l.agora.valor)}</td>
                  <td>{um(l.velocidade.entra)}</td>
                  <td>{um(l.velocidade.sai)}</td>
                  <td>{l.capacidade == null ? "—" : `${Math.round(l.capacidade)} OS`}</td>
                  <td style={{ color: COR[l.situacao].texto, fontWeight: 600 }}>{COR[l.situacao].rotulo}</td>
                  <td>{Math.round(l.estimativa.at(-1) ?? 0)} OS</td>
                  <td>{l.esvazia == null ? "não esvazia no ritmo atual" : l.esvazia === 0 ? "vazia" : `${l.esvazia} dias`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="cg-nota">
          Limites: o Bling não informa a hora da mudança; o sistema vê a situação em até ~5 min e valores e observações em até ~45 min. R$ do passado usa o valor atual da OS (o valor só tem histórico desde 17/12).
          Passivo antigo (aberta em Peças, Oficina ou Pronta há mais de 90 dias) fica fora, como na Central. Oficina = cliques no Bling, não a bancada, até existir o registro da bancada.
        </p>
      </section>

      <section className="cg-cartao" aria-label="Mapa de processos" data-teste="mapa-processos">
        <h2>Mapa de processos · como deve funcionar ({MAPA_VERSAO})</h2>
        <p className="cg-nota">A régua do mapa vivo. Só o gestor altera; cada mudança gera nova versão.</p>
        <div className="mv-mapa">
          {ESTACOES.map((e) => (
            <div key={e.chave} className="mv-estacao" data-teste={`mapa-${e.chave}`}>
              <div className="mv-num">{e.numero}</div>
              <b>{e.rotulo}</b>
              <span><span className="suave">Dono:</span> {e.dono}</span>
              <span><span className="suave">Prazo:</span> {e.prazo}{PRAZO_DIAS[e.chave] ? ` (${PRAZO_DIAS[e.chave]} d na conta)` : ""}</span>
              <span><span className="suave">Segue para:</span> {e.proximas.length ? e.proximas.map((k) => estacao(k as ChaveEstacao).rotulo).join(", ") : "fim"}</span>
              {(d.situacoesPorEstacao[e.chave]?.length ?? 0) > 0 && <span className="pequeno suave">Situações hoje: {d.situacoesPorEstacao[e.chave]!.join(", ")}</span>}
            </div>
          ))}
        </div>
      </section>

      <details className="cg-cartao" data-teste="catalogo">
        <summary><b>Catálogo das regras de acontecimentos (v1)</b></summary>
        <div className="tabela-rolagem">
          <table className="tabela-padrao">
            <thead><tr><th>Regra</th><th>Lado</th><th>Gravidade</th><th>Quando aparece</th></tr></thead>
            <tbody>{CATALOGO.map((c) => <tr key={c.regra}><td>{c.nome}</td><td>{c.lado}</td><td>{c.gravidade}</td><td>{c.quando}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
