import Link from "next/link";
import { usuarioAtual } from "@/lib/usuario";
import { dataCurta, reais } from "@/lib/atendimento";
import { GRUPOS_OP, SITUACOES_PAINEL, ordenar, semAcento, totais, type GrupoOp } from "@/lib/painel";
import { carregarPainel, usuariosDoSistema, type OsPainel, type Vendedor } from "./dados";
import { salvarVendedor } from "./acoes";

// Painel de OS, visão operacional (pedaço 2; spec v0.3 aprovada em 11/12/2026).
// Só leitura: nada muda no Bling e nenhuma mensagem é enviada.
// Filtros na própria URL (chips = links), para funcionar sem JavaScript e poder voltar.
type Params = {
  g?: string; sit?: string; prazo?: string; marca?: string; vend?: string; minhas?: string; q?: string; ok?: string; erro?: string;
};

const MAX_LINHAS = 200;
const GRUPOS_VALIDOS = new Set<string>(["receber", "faturar", "negociacao", "orcar", "recusadas", "outras"]);
const MARCAS = ["Bosch", "Makita", "outras"];

function url(p: Params, muda: Partial<Params>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...p, ...muda })) if (v && k !== "ok" && k !== "erro") q.set(k, v);
  const s = q.toString();
  return s ? `/painel?${s}` : "/painel";
}

const nomeVendedor = (codigo: number | null, vendedores: Map<number, Vendedor>) =>
  codigo == null ? "Sem vendedor" : vendedores.get(codigo)?.nome ?? `Vendedor ${codigo}`;

function Tempo({ o }: { o: OsPainel }) {
  if (o.dias == null) return <span className="suave">—</span>;
  const titulo = o.estimado
    ? o.inicioRegistro
      ? `Já estava nesta situação antes de ${dataCurta(o.inicioRegistro)} (quando o registro começou). Contado desde a ${o.chave === "remontado" ? "conclusão" : "entrada"}: o tempo real pode ser menor.`
      : "Sem registro de mudança: contado desde a entrada da OS."
    : o.chave === "servico_concluido"
      ? "Desde a data de conclusão no Bling"
      : "Desde que o sistema viu a OS entrar nesta situação";
  return (
    <span className={`tempo faixa-${o.faixa}`} title={titulo}>
      <i aria-hidden="true" />
      {o.estimado ? "≥ " : ""}
      {o.dias} {o.uteis ? (o.dias === 1 ? "dia útil" : "dias úteis") : o.dias === 1 ? "dia" : "dias"}
    </span>
  );
}

export default async function PaginaPainel({ searchParams }: { searchParams: Promise<Params> }) {
  const usuario = await usuarioAtual();
  const gestor = usuario.perfil === "gestor";
  const p = await searchParams;
  const dados = await carregarPainel();
  const { vendedores } = dados;

  // "Minhas" (valor inicial 10): o vendedor já abre com as dele, se o gestor ligou o usuário a um código.
  const meuCodigo = [...vendedores.values()].find((v) => v.usuario_id === usuario.id)?.codigo ?? null;
  const minhas = meuCodigo != null && (p.minhas === "1" || (p.minhas == null && !gestor && !p.vend));

  const grupo = GRUPOS_VALIDOS.has(p.g ?? "") ? (p.g as GrupoOp) : null;
  const sit = SITUACOES_PAINEL.find((s) => s.chave === p.sit) ?? (p.sit === "outra" ? { chave: "outra", grupo: "outras" as GrupoOp } : null);
  const prazo = p.prazo === "atrasadas" || p.prazo === "vencendo" ? p.prazo : "";
  const marca = MARCAS.includes(p.marca ?? "") ? (p.marca as string) : "";
  const vend = minhas ? String(meuCodigo) : p.vend ?? "";
  const busca = semAcento(String(p.q ?? "")).toLowerCase().trim();

  // Base dos cartões e da faixa: filtros de vendedor, marca e busca (não os de situação).
  const base = dados.lista.filter((o) => {
    if (vend === "sem" ? o.vendedor != null : vend && String(o.vendedor) !== vend) return false;
    if (marca === "outras" ? o.marca === "Bosch" || o.marca === "Makita" : marca && o.marca !== marca) return false;
    if (busca && !semAcento(`${o.numero} ${o.cliente} ${o.maquina}`).toLowerCase().includes(busca)) return false;
    return true;
  });
  const t = totais(base);
  const porSit = new Map<string, { qtd: number; soma: number; atrasadas: number }>();
  for (const o of base) {
    const s = porSit.get(o.chave) ?? { qtd: 0, soma: 0, atrasadas: 0 };
    s.qtd += 1;
    s.soma += o.valor ?? 0;
    if (o.faixa === "vermelho") s.atrasadas += 1;
    porSit.set(o.chave, s);
  }

  // Recusadas (valor inicial 12): só na faixa, fora da lista padrão.
  const verRecusadas = grupo === "recusadas" || sit?.grupo === "recusadas";
  const filtradas = base.filter((o) => {
    if (sit) return o.chave === sit.chave;
    if (grupo) return o.grupo === grupo;
    return o.grupo !== "recusadas" || verRecusadas;
  }).filter((o) => (prazo === "atrasadas" ? o.faixa === "vermelho" : prazo === "vencendo" ? o.faixa === "amarelo" : true))
    .filter((o) => (prazo === "atrasadas" && !verRecusadas ? o.grupo !== "recusadas" : true));
  const lista = ordenar(filtradas);

  const codigosVistos = [...new Set(dados.lista.map((o) => o.vendedor).filter((c): c is number => c != null))];
  const codigos = [...new Set([...codigosVistos, ...vendedores.keys()])].sort(
    (a, b) => dados.lista.filter((o) => o.vendedor === b).length - dados.lista.filter((o) => o.vendedor === a).length,
  );
  const usuarios = gestor ? await usuariosDoSistema() : [];
  const algumFiltro = Boolean(grupo || sit || prazo || marca || (vend && !minhas) || busca);
  const recusadas = SITUACOES_PAINEL.filter((s) => s.grupo === "recusadas");
  const outras = porSit.get("outra");

  return (
    <div className="tela-painel">
      <div className="cartao-titulo-linha">
        <div>
          <h1>Painel de OS</h1>
          <p className="suave pequeno">
            Visão <strong>operacional</strong>: só OS abertas, do que está mais perto do dinheiro ao que falta orçar.
            Situações do Bling relidas a cada 5 minutos. Só leitura.
          </p>
        </div>
        {gestor && (
          <div className="seg-visao" aria-label="Visão">
            <span className="ativo">Operacional</span>
            <span className="desligado" title="Visão gerencial: próximo pedaço">Gerencial (em breve)</span>
          </div>
        )}
      </div>

      {dados.semParametros && (
        <p className="mensagem aviso pequeno" data-teste="sem-parametros">
          Os parâmetros da loja ainda não estão no banco: o painel usa os valores iniciais aprovados e os nomes dos vendedores não podem ser gravados.
        </p>
      )}
      {p.ok === "vendedor" && <p className="mensagem sucesso pequeno">Vendedor salvo.</p>}
      {p.erro === "vendedor" && <p className="mensagem erro pequeno" role="alert">Não consegui salvar o vendedor.</p>}

      <section className="cartoes-painel" data-teste="cartoes">
        {GRUPOS_OP.map((g) => {
          const v = t.porGrupo.get(g.grupo) ?? { qtd: 0, soma: 0 };
          return (
            <Link key={g.grupo} href={url(p, { g: grupo === g.grupo ? "" : g.grupo, sit: "" })}
              className={`cartao-painel g-${g.grupo}${grupo === g.grupo ? " ativo" : ""}`} data-teste={`cartao-${g.grupo}`} title={g.explica}>
              <span className="rotulo">{g.rotulo}</span>
              <strong>{reais(v.soma)}</strong>
              <span className="qtd">{v.qtd} {v.qtd === 1 ? "OS" : "OS"}</span>
            </Link>
          );
        })}
        <Link href={url(p, { prazo: prazo === "atrasadas" ? "" : "atrasadas" })}
          className={`cartao-painel g-atrasadas${prazo === "atrasadas" ? " ativo" : ""}`} data-teste="cartao-atrasadas"
          title="OS que passaram do limite vermelho da situação (sem as recusadas)">
          <span className="rotulo">Atrasadas</span>
          <strong>{t.atrasadas}</strong>
          <span className="qtd">{reais(t.atrasadasValor)} parados</span>
        </Link>
      </section>

      <section className="cartao" aria-label="Situações">
        <div className="faixa-situacoes" data-teste="faixa">
          {SITUACOES_PAINEL.map((s, i) => {
            const v = porSit.get(s.chave);
            if (!v) return null;
            const primeiraRecusada = s.chave === recusadas.find((r) => porSit.has(r.chave))?.chave;
            return (
              <span key={s.chave} className="item-faixa">
                {primeiraRecusada && i > 0 && <span className="divisor-faixa">Recusadas</span>}
                <Link href={url(p, { sit: sit?.chave === s.chave ? "" : s.chave, g: "" })} className={sit?.chave === s.chave ? "ativo" : ""}>
                  <span className={`sit ${s.selo}`}>{s.rotulo}</span>
                  <b>{v.qtd}</b>
                  {v.atrasadas > 0 && <em title={`${v.atrasadas} atrasada(s)`}>· 🔴 {v.atrasadas}</em>}
                </Link>
              </span>
            );
          })}
          {outras && (
            <span className="item-faixa">
              <span className="divisor-faixa">Outras</span>
              <Link href={url(p, { sit: sit?.chave === "outra" ? "" : "outra", g: "" })} className={sit?.chave === "outra" ? "ativo" : ""}>
                <span className="sit s-aberto">Outra situação</span>
                <b>{outras.qtd}</b>
              </Link>
            </span>
          )}
        </div>
      </section>

      <section className="cartao filtros-painel">
        <div className="chips-link">
          <span className="rotulo-filtro">Prazo</span>
          <Link href={url(p, { prazo: "" })} className={!prazo ? "ativo" : ""}>Todas</Link>
          <Link href={url(p, { prazo: "atrasadas" })} className={prazo === "atrasadas" ? "ativo" : ""}>🔴 Atrasadas</Link>
          <Link href={url(p, { prazo: "vencendo" })} className={prazo === "vencendo" ? "ativo" : ""}>🟡 Vencendo</Link>
          <span className="rotulo-filtro">Marca</span>
          <Link href={url(p, { marca: "" })} className={!marca ? "ativo" : ""}>Todas</Link>
          {MARCAS.map((m) => (
            <Link key={m} href={url(p, { marca: m })} className={marca === m ? "ativo" : ""}>{m === "outras" ? "Outras" : m}</Link>
          ))}
        </div>
        <div className="chips-link">
          <span className="rotulo-filtro">Vendedor</span>
          {meuCodigo != null && (
            <Link href={url(p, { minhas: minhas ? "0" : "1", vend: "" })} className={minhas ? "ativo" : ""} data-teste="chip-minhas">Minhas</Link>
          )}
          <Link href={url(p, { vend: "", minhas: meuCodigo != null ? "0" : "" })} className={!vend ? "ativo" : ""}>Todos</Link>
          {codigosVistos.length > 0 &&
            codigos.filter((c) => codigosVistos.includes(c)).map((c) => (
              <Link key={c} href={url(p, { vend: String(c), minhas: meuCodigo != null ? "0" : "" })} className={vend === String(c) && !minhas ? "ativo" : ""}>
                {nomeVendedor(c, vendedores)}
              </Link>
            ))}
          {dados.lista.some((o) => o.vendedor == null) && (
            <Link href={url(p, { vend: "sem", minhas: meuCodigo != null ? "0" : "" })} className={vend === "sem" ? "ativo" : ""}>Sem vendedor</Link>
          )}
        </div>
        <form className="busca-painel" action="/painel">
          {Object.entries({ g: p.g, sit: p.sit, prazo: p.prazo, marca: p.marca, vend: p.vend, minhas: p.minhas }).map(([k, v]) =>
            v ? <input key={k} type="hidden" name={k} value={v} /> : null,
          )}
          <input type="search" name="q" defaultValue={p.q ?? ""} placeholder="Nº da OS, cliente ou máquina" aria-label="Procurar" />
          <button type="submit" className="secundario">Procurar</button>
          {algumFiltro && <Link href={minhas ? "/painel?minhas=1" : "/painel"} className="pequeno">Limpar filtros</Link>}
        </form>
      </section>

      <section className="cartao">
        <h2>
          <span className="n">{lista.length}</span>
          {sit ? `OS em "${SITUACOES_PAINEL.find((s) => s.chave === sit.chave)?.rotulo ?? "outra situação"}"` : grupo ? GRUPOS_OP.find((g) => g.grupo === grupo)?.rotulo ?? "Recusadas" : "OS abertas"}
          {!verRecusadas && !sit && !grupo && <span className="suave pequeno" style={{ textTransform: "none", letterSpacing: 0 }}> · sem as recusadas · atrasadas primeiro, depois valor × dias</span>}
        </h2>
        {lista.length === 0 ? (
          <p className="suave">Nenhuma OS com esses filtros.</p>
        ) : (
          <div className="tabela-rolagem">
            <table className="tabela-painel" data-teste="lista-painel">
              <thead>
                <tr>
                  <th>OS</th><th>Cliente</th><th>Máquina</th><th>Situação</th><th>Tempo</th><th className="num">Valor</th><th>Vendedor</th><th>Próxima ação</th>
                </tr>
              </thead>
              <tbody>
                {lista.slice(0, MAX_LINHAS).map((o) => (
                  <tr key={o.bling_id} className={`linha-${o.faixa}`} data-teste="linha-os">
                    <td className="nowrap"><strong>{o.numero}</strong></td>
                    <td>
                      {o.cliente_id ? (
                        <Link href={`/?cliente=${o.cliente_id}`} title="Abrir o cliente no Atendimento">{o.cliente}</Link>
                      ) : (
                        <span className="suave" title="A OS do Bling não está ligada a um cliente da base nova">{o.cliente}</span>
                      )}
                    </td>
                    <td>{o.maquina}{o.marca && !o.maquina.toLowerCase().includes(o.marca.toLowerCase()) ? <span className="suave"> · {o.marca}</span> : null}</td>
                    <td><span className={`sit ${o.selo}`}>{o.situacao}</span></td>
                    <td className="nowrap"><Tempo o={o} /></td>
                    <td className="num nowrap">
                      {o.valor != null ? reais(o.valor) : o.total != null ? <span className="suave" title="Valor de R$ 20 mil ou mais (peça marcadora): fora das somas">fora da soma</span> : "—"}
                    </td>
                    <td className="pequeno">{nomeVendedor(o.vendedor, vendedores)}</td>
                    <td className={`acao faixa-${o.faixa}`}>{o.acao}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {lista.length > MAX_LINHAS && (
              <p className="suave pequeno">Mostrando as {MAX_LINHAS} primeiras de {lista.length}. Use os filtros para ver as outras.</p>
            )}
          </div>
        )}
        <p className="suave pequeno legenda-painel">
          🔴 atrasada · 🟡 vencendo · &quot;≥&quot; = a OS já estava na situação antes de o registro de mudanças começar (11/12), então o tempo é
          contado desde a entrada. Aprovada e Em andamento contam dias úteis desde a aprovação. Valores: total da OS no Bling.
        </p>
      </section>

      {gestor && (
        <details className="cartao" id="vendedores" open={p.ok === "vendedor" || p.erro === "vendedor"}>
          <summary><strong>Nomes dos vendedores</strong> <span className="suave pequeno">(código do vendedor no Bling → nome que aparece no painel)</span></summary>
          {dados.semParametros ? (
            <p className="suave pequeno">Disponível depois de aplicar a migração do painel no banco.</p>
          ) : (
            <div className="lista-vendedores">
              {codigos.map((c) => {
                const v = vendedores.get(c);
                return (
                  <form key={c} action={salvarVendedor} className="linha-vendedor" data-teste="form-vendedor">
                    <input type="hidden" name="codigo" value={c} />
                    <span className="codigo">{c}<small className="suave"> · {dados.lista.filter((o) => o.vendedor === c).length} abertas</small></span>
                    <input type="text" name="nome" defaultValue={v?.nome ?? ""} placeholder="Nome do vendedor" maxLength={60} aria-label={`Nome do vendedor ${c}`} />
                    <select name="usuario_id" defaultValue={v?.usuario_id ?? ""} aria-label="Usuário do sistema">
                      <option value="">Usuário do sistema (opcional)</option>
                      {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
                    </select>
                    <button type="submit" className="secundario pequeno">Salvar</button>
                  </form>
                );
              })}
              <p className="suave pequeno">Ligar ao usuário faz o vendedor abrir o painel já com as OS dele (chip &quot;Minhas&quot;). Nome vazio volta a mostrar o código.</p>
            </div>
          )}
        </details>
      )}
    </div>
  );
}
