import Link from "next/link";
import Form from "next/form";
import { usuarioAtual } from "@/lib/usuario";
import { dataCurta, reais } from "@/lib/atendimento";
import { CARTOES_ESCOLHA, SITUACOES_PAINEL, ordenar, semAcento } from "@/lib/painel";
import { carregarEncerradas, carregarPainel, contarEncerradas, MAX_ENCERRADAS, preferenciasDoUsuario, usuariosDoSistema, type OsPainel, type Vendedor, type DadosPainel } from "./dados";
import { apagarVisao, salvarCartao, salvarVendedor, salvarVisao } from "./acoes";
import { Atualizando, AutoSelect, AutoTexto, EscolhaVisao } from "./Controles";
import PeriodoEntrada from "./Periodo";
import FiltroSituacoes, { type OpcaoSituacao } from "./Situacoes";
import { cookies } from "next/headers";
import Documentos from "./Documentos";
import { combinaMaquina } from "@/lib/busca-maquina";
import { BotaoResumo } from "../resumo/ResumoOS";
import { nomeVendedorBling } from "@/lib/os-para-bling";

// Painel de OS, visão operacional (resumo aprovado pelo gestor em 11/12/2026).
// Só leitura: nada muda no Bling e nenhuma mensagem é enviada.
// Filtros na própria URL (dá para voltar, favoritar e salvar como visão).
type Params = Record<string, string | undefined>;

const MAX_LINHAS = 300;
const CAMPOS = ["g", "marca", "vend", "pf", "per", "de", "ate", "sits", "q", "ordem", "c_os", "c_cli", "c_maq", "c_sit", "c_prazo", "c_min", "c_chance", "c_acao"];
const APROVADAS = new Set(["aprovada", "em_andamento", "aguardando_peca"]);

function consulta(p: Params, muda: Params = {}): string {
  const q = new URLSearchParams();
  for (const k of CAMPOS) {
    const v = k in muda ? muda[k] : p[k];
    if (v) q.set(k, v);
  }
  return q.toString();
}
const url = (p: Params, muda: Params = {}) => {
  const s = consulta(p, muda);
  return s ? `/painel?${s}` : "/painel";
};
const norm = (t: string) => semAcento(t).toLowerCase().trim();
const soma = (l: OsPainel[], f: (o: OsPainel) => number | null) => l.reduce((s, o) => s + (f(o) ?? 0), 0);
const nomeVendedor = (codigo: number, vendedores: Map<number, Vendedor>) => vendedores.get(codigo)?.nome ?? nomeVendedorBling(codigo) ?? `Vendedor ${codigo}`;

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const somarDias = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const ROTULOS_PER: Record<string, string> = { hoje: "Hoje", ontem: "Ontem", "7d": "Últimos 7 dias", semana: "Esta semana", semana_ant: "Semana passada", mes: "Este mês", mes_ant: "Mês passado" };

/** Período da data de entrada: atalho (per) ou datas (de/até). Só "de" = aquele dia. */
function periodoEntrada(p: Params, hoje: string): { de: string; ate: string } | null {
  switch (p.per) {
    case "hoje": return { de: hoje, ate: hoje };
    case "ontem": return { de: somarDias(hoje, -1), ate: somarDias(hoje, -1) };
    case "7d": return { de: somarDias(hoje, -6), ate: hoje };
    case "semana": { const de = somarDias(hoje, -new Date(`${hoje}T12:00:00Z`).getUTCDay()); return { de, ate: somarDias(de, 6) }; }
    case "semana_ant": { const de = somarDias(hoje, -new Date(`${hoje}T12:00:00Z`).getUTCDay() - 7); return { de, ate: somarDias(de, 6) }; }
    case "mes": return { de: `${hoje.slice(0, 7)}-01`, ate: hoje };
    case "mes_ant": {
      const fim = somarDias(`${hoje.slice(0, 7)}-01`, -1);
      return { de: `${fim.slice(0, 7)}-01`, ate: fim };
    }
  }
  const de = DIA.test(p.de ?? "") ? p.de! : "";
  const ate = DIA.test(p.ate ?? "") ? p.ate! : "";
  if (!de && !ate) return null;
  if (de && !ate) return { de, ate: de };
  if (!de) return { de: "0000-01-01", ate };
  return de <= ate ? { de, ate } : { de: ate, ate: de };
}

/** OS de cada cartão (clicar no cartão filtra a lista por ele). */
function doCartao(g: string, l: OsPainel[], d: DadosPainel, hoje: string): OsPainel[] {
  switch (g) {
    case "mes": return l.filter((o) => (o.data ?? "").slice(0, 7) === hoje.slice(0, 7));
    case "componente": return l.filter((o) => o.chave === "aguardando_componentes");
    case "concluidas": return l.filter((o) => o.chave === "servico_concluido");
    case "negociacao": return l.filter((o) => o.grupo === "negociacao");
    case "potencial": return l.filter((o) => (o.chave === "servico_concluido" || o.chave === "aguardando_componentes" || APROVADAS.has(o.chave)) && (o.falta ?? 0) > 0);
    case "atrasadas": return l.filter((o) => o.faixa === "vermelho" && o.grupo !== "recusadas");
    case "em_aberto": return l.filter((o) => o.chave === "em_aberto");
    case "aguardando_peca": return l.filter((o) => o.chave === "aguardando_peca");
    case "em_conserto": return l.filter((o) => o.chave === "aprovada" || o.chave === "em_andamento");
    case "prontas_estadia": return l.filter((o) => o.chave === "servico_concluido" && (o.dias ?? 0) >= d.estadia.a_partir_do_dia);
    case "recusadas": return l.filter((o) => o.grupo === "recusadas");
    case "hoje": return l.filter((o) => (o.data ?? "").slice(0, 10) === hoje);
    default: return l;
  }
}

function Tempo({ o }: { o: OsPainel }) {
  if (o.dias == null) return <span className="suave">—</span>;
  const titulo = o.estimado
    ? o.inicioRegistro
      ? `Já estava nesta situação antes de ${dataCurta(o.inicioRegistro)} (quando o registro começou). Contado desde a entrada: o tempo real pode ser menor.`
      : "Sem registro de mudança: contado desde a entrada da OS."
    : o.chave === "servico_concluido" ? "Desde a data de conclusão no Bling" : "Desde que o sistema viu a OS entrar nesta situação";
  return (
    <span className={`tempo faixa-${o.faixa}`} title={titulo}>
      <i aria-hidden="true" />
      {o.estimado ? "≥ " : ""}
      {o.dias} {o.uteis ? (o.dias === 1 ? "dia útil" : "dias úteis") : o.dias === 1 ? "dia" : "dias"}
    </span>
  );
}

function Cartao({ href, ativo, cor, rotulo, valor, linha, teste, children }: {
  href?: string; ativo?: boolean; cor: string; rotulo: string; valor: React.ReactNode; linha?: React.ReactNode; teste: string; children?: React.ReactNode;
}) {
  const corpo = (
    <>
      <span className="rotulo">{rotulo}</span>
      <strong>{valor}</strong>
      {linha && <span className="qtd">{linha}</span>}
    </>
  );
  return (
    <div className={`cartao-painel c-${cor}${ativo ? " ativo" : ""}`} data-teste={teste}>
      {href ? <Link href={href} className="corpo">{corpo}</Link> : <div className="corpo">{corpo}</div>}
      {children}
    </div>
  );
}

export default async function PaginaPainel({ searchParams }: { searchParams: Promise<Params> }) {
  const usuario = await usuarioAtual();
  const gestor = usuario.perfil === "gestor";
  const p = { ...(await searchParams) };
  const [dados, pref, encerradas] = await Promise.all([carregarPainel(), preferenciasDoUsuario(usuario.id), contarEncerradas()]);
  const { vendedores, mes } = dados;
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Manaus" });

  // Vendedor ligado a um código abre já com as dele (o filtro mostra "Minhas").
  const meuCodigo = [...vendedores.values()].find((v) => v.usuario_id === usuario.id)?.codigo ?? null;
  if (p.vend == null && meuCodigo != null && !gestor) p.vend = String(meuCodigo);
  const vend = p.vend && p.vend !== "todos" ? p.vend : "";

  // Situações que o Painel carrega (marcadas pelo usuário; guardadas no cookie deste computador).
  const ordemSit = (nome: string) => { const i = SITUACOES_PAINEL.findIndex((x) => x.re.test(norm(nome))); return i < 0 ? 99 : i; };
  const contagem = new Map<string, OpcaoSituacao>();
  for (const o of dados.lista) {
    const c = contagem.get(o.situacao) ?? { nome: o.situacao, qtd: 0, recusada: o.grupo === "recusadas" };
    c.qtd++;
    contagem.set(o.situacao, c);
  }
  const opcoesSit = [
    ...[...contagem.values()].sort((a, b) => ordemSit(a.nome) - ordemSit(b.nome) || a.nome.localeCompare(b.nome)),
    // Encerradas (Finalizada, sem conserto, Sucata...): só carregam quando marcadas.
    ...encerradas.filter((e) => !contagem.has(e.nome)).map((e) => ({ nome: e.nome, qtd: e.qtd, recusada: false, encerrada: true })),
  ];
  const sitsDaUrl = Boolean(p.sits);
  const sits = p.sits || decodeURIComponent((await cookies()).get("painel_sits")?.value ?? "") || "padrao";
  const sitsMarcadas = sits === "padrao" || sits === "todas" ? null : new Set(sits.split("|"));

  // Filtros gerais (valem para cartões e lista).
  const periodo = periodoEntrada(p, hoje);
  const encMarcadas = sitsMarcadas ? encerradas.filter((e) => sitsMarcadas.has(e.nome) && !contagem.has(e.nome)) : [];
  const listaEnc = await carregarEncerradas(encMarcadas.map((e) => e.id), periodo);
  const limitouEnc = listaEnc.length >= MAX_ENCERRADAS;
  const maquinaDaBusca = combinaMaquina(p.q ?? "");
  const base = [...dados.lista, ...listaEnc].filter((o) => {
    if (sitsMarcadas && !sitsMarcadas.has(o.situacao)) return false;
    if (periodo) {
      const d = (o.data ?? "").slice(0, 10);
      if (!d || d < periodo.de || d > periodo.ate) return false;
    }
    if (vend === "sem" ? o.vendedor != null : vend && String(o.vendedor) !== vend) return false;
    if (p.marca === "outras" ? o.marca === "Bosch" || o.marca === "Makita" : p.marca && o.marca !== p.marca) return false;
    if (p.pf === "pf" && o.pessoa !== "fisica") return false;
    if (p.pf === "pj" && o.pessoa !== "juridica") return false;
    if (p.q) {
      const q = norm(p.q);
      if (!norm(`${o.numero} ${o.cliente} ${o.maquina}`).includes(q) && !o.textoBusca.includes(q) && !maquinaDaBusca(`${o.maquina} ${o.marca}`)) return false;
    }
    return true;
  });

  // Lista: cartão escolhido + filtros das colunas. Recusadas só quando pedidas.
  const sitEscolhida = SITUACOES_PAINEL.find((s) => s.chave === p.c_sit);
  const verRecusadas = sits !== "padrao" || p.g === "recusadas" || p.c_sit === "recusadas" || sitEscolhida?.grupo === "recusadas";
  const maquinaDoFiltro = combinaMaquina(p.c_maq ?? "");
  const minimo = Number(String(p.c_min ?? "").replace(",", "."));
  let lista = doCartao(p.g ?? "", base, dados, hoje).filter((o) => {
    if (!verRecusadas && o.grupo === "recusadas") return false;
    if (p.c_sit === "recusadas" ? o.grupo !== "recusadas" : p.c_sit && o.chave !== p.c_sit) return false;
    if (p.c_os && !o.numero.includes(p.c_os.trim())) return false;
    if (p.c_cli && !norm(o.cliente).includes(norm(p.c_cli))) return false;
    if (p.c_maq && !maquinaDoFiltro(`${o.maquina} ${o.marca}`)) return false;
    if (p.c_prazo === "atrasadas" && o.faixa !== "vermelho") return false;
    if (p.c_prazo === "vencendo" && o.faixa !== "amarelo") return false;
    if (p.c_prazo === "no_prazo" && o.faixa !== "ok") return false;
    if (Number.isFinite(minimo) && minimo > 0 && (o.falta ?? 0) < minimo) return false;
    if (p.c_chance && norm(o.chance?.rotulo ?? "") !== norm(p.c_chance)) return false;
    if (p.c_acao && !norm(o.acao).includes(norm(p.c_acao)) && !o.textoBusca.includes(norm(p.c_acao))) return false;
    return true;
  });
  const recentes = p.ordem === "recentes";
  lista = recentes ? [...lista].sort((a, b) => (b.data ?? "").localeCompare(a.data ?? "") || b.bling_id - a.bling_id) : ordenar(lista);

  // Cartões
  const componente = doCartao("componente", base, dados, hoje);
  const concluidas = doCartao("concluidas", base, dados, hoje);
  const negociacao = doCartao("negociacao", base, dados, hoje);
  const potencial = doCartao("potencial", base, dados, hoje);
  const m = mes.metrica;
  const numero = (v: number | null, casas = 1) => (v == null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: casas }));
  const ativoG = (g: string) => p.g === g;
  const linkG = (g: string) => url(p, { g: ativoG(g) ? "" : g });

  const cartaoEscolhido = (chave: string, pos: number) => {
    const def = CARTOES_ESCOLHA.find((c) => c.chave === chave)!;
    const l = doCartao(chave, base, dados, hoje);
    const ajuste = (
      <details className="ajuste-cartao">
        <summary title="Trocar este cartão">⚙</summary>
        <form action={salvarCartao}>
          <input type="hidden" name="posicao" value={pos} />
          <input type="hidden" name="volta" value={url(p)} />
          <select name="cartao" defaultValue={chave} aria-label="Cartão">
            {CARTOES_ESCOLHA.map((c) => <option key={c.chave} value={c.chave}>{c.rotulo}</option>)}
          </select>
          <button type="submit" className="pequeno">Trocar</button>
        </form>
      </details>
    );
    if (chave === "aprovacao_mes")
      return <Cartao key={pos} cor="escolha" rotulo={def.rotulo} valor={mes.aprovacao == null ? "—" : `${Math.round(mes.aprovacao * 100)}%`} linha="das OS do mês já decididas" teste={`cartao-escolha-${pos}`}>{ajuste}</Cartao>;
    if (chave === "ticket_mes")
      return <Cartao key={pos} cor="escolha" rotulo={def.rotulo} valor={reais(mes.ticket)} linha="das aprovadas que entraram no mês" teste={`cartao-escolha-${pos}`}>{ajuste}</Cartao>;
    if (chave === "hoje")
      return <Cartao key={pos} cor="escolha" rotulo={def.rotulo} valor={mes.hoje} linha={`${l.length} ainda abertas`} href={linkG(chave)} ativo={ativoG(chave)} teste={`cartao-escolha-${pos}`}>{ajuste}</Cartao>;
    return (
      <Cartao key={pos} cor={chave === "atrasadas" ? "vermelho" : "escolha"} rotulo={def.rotulo} valor={l.length}
        linha={`${reais(soma(l, (o) => o.falta))}${chave === "atrasadas" ? " parados" : ""}`} href={linkG(chave)} ativo={ativoG(chave)} teste={`cartao-escolha-${pos}`}>
        {ajuste}
      </Cartao>
    );
  };

  const codigos = [...new Set([...dados.lista.map((o) => o.vendedor).filter((c): c is number => c != null), ...vendedores.keys()])].sort(
    (a, b) => dados.lista.filter((o) => o.vendedor === b).length - dados.lista.filter((o) => o.vendedor === a).length,
  );
  const usuarios = gestor ? await usuariosDoSistema() : [];
  const filtrosAtuais = consulta(p);
  const visaoAtual = pref.visoes.find((v) => v.filtros === filtrosAtuais);
  // Muda a cada filtro: as listas e campos voltam a mostrar o que está valendo de verdade
  // (o navegador não "lembra" uma escolha que não foi aplicada).
  const chaveFiltros = CAMPOS.map((k) => p[k] ?? "").join("|");
  const ROTULOS: Record<string, string> = { g: "Cartão", marca: "Marca", vend: "Vendedor", pf: "PF/PJ", per: "Entrada", de: "Entrada de", ate: "Entrada até", q: "Procurar", c_os: "Nº", c_cli: "Cliente", c_maq: "Máquina", c_sit: "Situação", c_prazo: "Prazo", c_min: "Mín. R$", c_chance: "Chance", c_acao: "Próxima ação" };
  const rotuloCartao: Record<string, string> = { mes: "OS novas do mês", componente: "Aguardando componente", concluidas: "OS concluídas", negociacao: "Em negociação", potencial: "Potencial", ...Object.fromEntries(CARTOES_ESCOLHA.map((c) => [c.chave, c.rotulo])) };
  const valorAtivo = (k: string, v: string): string => {
    if (k === "g") return rotuloCartao[v] ?? v;
    if (k === "vend") return v === "sem" ? "Sem vendedor" : Number(v) === meuCodigo ? "Minhas" : nomeVendedor(Number(v), vendedores);
    if (k === "pf") return v === "pj" ? "Pessoa jurídica" : "Pessoa física";
    if (k === "marca") return v === "outras" ? "Outras" : v;
    if (k === "per") return ROTULOS_PER[v] ?? v;
    if (k === "de" && !p.per) return p.ate ? dataCurta(v) : `${dataCurta(v)} (só este dia)`;
    if (k === "de" || k === "ate") return dataCurta(v);
    if (k === "c_sit") return v === "recusadas" ? "Todas as recusadas" : SITUACOES_PAINEL.find((s) => s.chave === v)?.rotulo ?? v;
    if (k === "c_prazo") return ({ atrasadas: "Atrasadas", vencendo: "Vencendo", no_prazo: "No prazo" } as Record<string, string>)[v] ?? v;
    if (k === "c_chance") return ({ alta: "Alta", media: "Média", baixa: "Baixa" } as Record<string, string>)[v] ?? v;
    return v;
  };
  const ativos = CAMPOS.filter((k) => k !== "ordem" && k !== "per" && k !== "de" && k !== "ate" && k !== "sits" && p[k] && !(k === "vend" && (p.vend === "todos" || (p.vend === String(meuCodigo) && !gestor))))
    .map((k) => ({ k, rotulo: ROTULOS[k] ?? k, valor: valorAtivo(k, p[k]!) }));
  const rotuloPeriodo = p.per
    ? `Entrada: ${ROTULOS_PER[p.per] ?? p.per}`
    : periodo
      ? `Entrada: ${periodo.de === periodo.ate ? dataCurta(periodo.de) : periodo.de === "0000-01-01" ? `até ${dataCurta(periodo.ate)}` : `${dataCurta(periodo.de)} a ${dataCurta(periodo.ate)}`}`
      : "";
  const temFiltro = CAMPOS.some((k) => k !== "ordem" && p[k] && !(k === "vend" && p.vend === String(meuCodigo) && !gestor));

  return (
    <div className="tela-painel">
      <Atualizando />
      <div className="cartao-titulo-linha">
        <div>
          <h1>Painel de OS</h1>
          <p className="suave pequeno">Visão operacional: OS abertas, situações do Bling conferidas a cada 5 minutos (a cada 20 das 17:30 às 21:00, sem leitura à noite) e cada OS aberta relida em até ~45 min. Valores gerenciais. Só leitura.</p>
        </div>
        <div className="visoes-painel">
          <EscolhaVisao visoes={pref.visoes} atual={filtrosAtuais} />
          <details className="salvar-visao">
            <summary className="botao-link" data-teste="salvar-visao">+ Salvar</summary>
            <form action={salvarVisao}>
              <input type="hidden" name="filtros" value={filtrosAtuais} />
              <input type="text" name="nome" maxLength={40} placeholder="Nome da visão" required aria-label="Nome da visão" defaultValue={visaoAtual?.nome ?? ""} />
              <button type="submit" className="pequeno">Salvar</button>
            </form>
          </details>
          {visaoAtual && (
            <form action={apagarVisao}>
              <input type="hidden" name="id" value={visaoAtual.id} />
              <button type="submit" className="secundario pequeno" title={`Apagar a visão "${visaoAtual.nome}"`}>Apagar visão</button>
            </form>
          )}
        </div>
      </div>

      {dados.semParametros && (
        <p className="mensagem aviso pequeno" data-teste="sem-parametros">
          Os parâmetros da loja ainda não estão no banco: o painel usa os valores iniciais aprovados e os nomes dos vendedores não podem ser gravados.
        </p>
      )}
      {p.ok === "vendedor" && <p className="mensagem sucesso pequeno">Vendedor salvo.</p>}
      {p.ok === "visao" && <p className="mensagem sucesso pequeno">Visão salva.</p>}
      {(p.erro === "vendedor" || p.erro === "visao") && <p className="mensagem erro pequeno" role="alert">Não consegui salvar.</p>}

      <section className="cartoes-painel" data-teste="cartoes">
        <Cartao cor={`ritmo-${m.faixa}`} rotulo="OS novas do mês" href={linkG("mes")} ativo={ativoG("mes")} teste="cartao-mes"
          valor={<>{m.entraram} <span className={`selo-ritmo r-${m.faixa}`} title="Comparado com o esperado até hoje">{m.faixa === "verde" ? "🟢 na curva" : m.faixa === "amarelo" ? "🟡 pouco abaixo" : m.faixa === "vermelho" ? "🔴 abaixo" : ""}</span></>}
          linha={
            <>
              esperado até hoje {m.esperadoAteHoje} · projeção {m.projecao} de {m.esperadoMes}
              <br />
              <small title="Média de OS por dia de loja aberta (segunda a sábado, sem feriados)">por dia: {numero(m.mediaDia)} · mês ant. {numero(m.mediaMesAnterior)} · ano {numero(m.mediaAno)}</small>
            </>
          }
        />
        <Cartao cor="componente" rotulo="Aguardando componente" href={linkG("componente")} ativo={ativoG("componente")} teste="cartao-componente"
          valor={reais(soma(componente, (o) => o.falta))} linha={`${componente.length} OS · falta receber`} />
        <Cartao cor="concluidas" rotulo="OS concluídas" href={linkG("concluidas")} ativo={ativoG("concluidas")} teste="cartao-concluidas"
          valor={reais(soma(concluidas, (o) => o.falta))} linha={`${concluidas.length} OS · falta receber`}>
          <Link href="/painel/conferencia" className="link-conferencia" data-teste="link-conferencia">🖨️ Lista para conferir</Link>
        </Cartao>
        <Cartao cor="negociacao" rotulo="Em negociação" href={linkG("negociacao")} ativo={ativoG("negociacao")} teste="cartao-negociacao"
          valor={reais(soma(negociacao, (o) => o.valor))} linha={`${negociacao.length} OS`} />
        {pref.cartoes.map((c, i) => cartaoEscolhido(c, i))}
        <Cartao cor="potencial" rotulo="Potencial" href={linkG("potencial")} ativo={ativoG("potencial")} teste="cartao-potencial"
          valor={reais(soma(potencial, (o) => o.falta))} linha="falta receber: concluídas + componente + aprovadas" />
      </section>

      <Form id="filtros" key={`f-${chaveFiltros}`} action="/painel" autoComplete="off" className="cartao filtros-gerais">
        {p.g && <input type="hidden" name="g" value={p.g} />}
        {p.ordem && <input type="hidden" name="ordem" value={p.ordem} />}
        <label>Marca
          <AutoSelect name="marca" defaultValue={p.marca ?? ""}>
            <option value="">Todas</option><option value="Bosch">Bosch</option><option value="Makita">Makita</option><option value="outras">Outras</option>
          </AutoSelect>
        </label>
        <label>Vendedor
          <AutoSelect name="vend" defaultValue={p.vend ?? ""} data-teste="filtro-vendedor">
            <option value={meuCodigo != null && !gestor ? "todos" : ""}>Todos</option>
            {codigos.map((c) => <option key={c} value={String(c)}>{c === meuCodigo ? `Minhas (${nomeVendedor(c, vendedores)})` : nomeVendedor(c, vendedores)}</option>)}
            <option value="sem">Sem vendedor</option>
          </AutoSelect>
        </label>
        <label>PF/PJ
          <AutoSelect name="pf" defaultValue={p.pf ?? ""}>
            <option value="">PF e PJ</option><option value="pf">Pessoa física</option><option value="pj">Pessoa jurídica</option>
          </AutoSelect>
        </label>
        <AutoTexto type="search" name="q" defaultValue={p.q ?? ""} placeholder="Procurar (nº, cliente, máquina, observações)" aria-label="Procurar" />
        <PeriodoEntrada key={`per-${p.per ?? ""}-${p.de ?? ""}-${p.ate ?? ""}`} per={p.per ?? ""} de={p.per ? "" : p.de ?? ""} ate={p.per ? "" : p.ate ?? ""} hoje={hoje} rotulo={rotuloPeriodo} />
        <button type="submit" className="secundario">Filtrar</button>
        {temFiltro && <Link href={meuCodigo != null && !gestor ? "/painel?vend=todos" : "/painel"} className="pequeno" data-teste="limpar">Limpar tudo</Link>}
      </Form>
      {(ativos.length > 0 || rotuloPeriodo || sits !== "padrao") && (
        <p className="filtros-ativos" data-teste="filtros-ativos">
          <span className="suave">Filtrando por:</span>
          {ativos.map((a) => (
            <Link key={a.k} href={url(p, { [a.k]: a.k === "vend" && meuCodigo != null && !gestor ? "todos" : "" })} className="filtro-ativo" title="Tirar este filtro">
              {a.rotulo}: <strong>{a.valor}</strong> ✕
            </Link>
          ))}
          {sits !== "padrao" && (
            <Link href={url(p, { sits: "padrao" })} className="filtro-ativo" title="Voltar ao padrão (todas menos as recusadas)" data-teste="chip-situacoes">
              Situação: <strong>{sits === "todas" ? "todas" : sitsMarcadas!.size === 1 ? [...sitsMarcadas!][0] : `${sitsMarcadas!.size} marcadas`}</strong> ✕
            </Link>
          )}
          {rotuloPeriodo && (
            <Link href={url(p, { per: "", de: "", ate: "" })} className="filtro-ativo" title="Tirar este filtro" data-teste="chip-periodo">
              Entrada: <strong>{rotuloPeriodo.replace(/^Entrada: /, "")}</strong> ✕
            </Link>
          )}
        </p>
      )}

      <section className="cartao">
        <div className="cartao-titulo-linha">
          <p className="resumo-lista" data-teste="resumo">
            <strong>{lista.length} OS</strong> · {reais(soma(lista, (o) => o.falta))} falta receber
            {!(sits === "padrao" && verRecusadas) && <span className="suave"> · {sits === "todas" ? "todas as abertas" : sitsMarcadas ? (sitsMarcadas.size === 1 ? [...sitsMarcadas][0] : `${sitsMarcadas.size} situações marcadas`) : verRecusadas ? "" : "todas as situações, menos as recusadas"}</span>}
            {limitouEnc && <span className="selo selo-laranja" data-teste="aviso-encerradas" title="Use 📅 Período para ver outras datas"> · encerradas: só as {MAX_ENCERRADAS} mais recentes (use 📅 Período)</span>}
          </p>
          <Link href={url(p, { ordem: recentes ? "" : "recentes" })} className="pequeno" data-teste="ordem">
            Ordem: {recentes ? "mais recentes primeiro" : "mais atrasadas primeiro"} ⇄
          </Link>
        </div>
        <div className="tabela-rolagem">
          <table key={`t-${chaveFiltros}`} className="tabela-painel" data-teste="lista-painel">
            <thead>
              <tr>
                <th>OS</th><th>Cliente</th><th>Máquina</th><th>Situação</th><th>Tempo · prazo</th><th className="num">Falta receber</th><th>Chance</th><th>Próxima ação</th><th>Documentos</th>
              </tr>
              <tr className="filtros-coluna">
                <th><AutoTexto form="filtros" name="c_os" defaultValue={p.c_os ?? ""} placeholder="Nº" aria-label="Filtrar nº da OS" /></th>
                <th><AutoTexto form="filtros" name="c_cli" defaultValue={p.c_cli ?? ""} placeholder="Cliente…" aria-label="Filtrar cliente" /></th>
                <th><AutoTexto form="filtros" name="c_maq" defaultValue={p.c_maq ?? ""} placeholder="Máquina…" aria-label="Filtrar máquina" /></th>
                <th className="th-situacoes"><FiltroSituacoes key={`sit-${sits}`} opcoes={opcoesSit} valor={sits} daUrl={sitsDaUrl} /></th>
                <th>
                  <AutoSelect form="filtros" name="c_prazo" defaultValue={p.c_prazo ?? ""} aria-label="Filtrar prazo">
                    <option value="">Todos</option><option value="atrasadas">🔴 Atrasadas</option><option value="vencendo">🟡 Vencendo</option><option value="no_prazo">🟢 No prazo</option>
                  </AutoSelect>
                </th>
                <th><AutoTexto form="filtros" name="c_min" defaultValue={p.c_min ?? ""} placeholder="mín. R$" inputMode="decimal" aria-label="Valor mínimo" /></th>
                <th>
                  <AutoSelect form="filtros" name="c_chance" defaultValue={p.c_chance ?? ""} aria-label="Filtrar chance">
                    <option value="">Todas</option><option value="alta">Alta</option><option value="media">Média</option><option value="baixa">Baixa</option>
                  </AutoSelect>
                </th>
                <th><AutoTexto form="filtros" name="c_acao" defaultValue={p.c_acao ?? ""} placeholder="Contém…" aria-label="Filtrar próxima ação e observações" /></th>
                <th>
                  <button type="submit" form="filtros" className="secundario pequeno">Filtrar</button>
                </th>
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr><td colSpan={9} className="suave">Nenhuma OS com esses filtros.</td></tr>
              )}
              {lista.slice(0, MAX_LINHAS).map((o) => (
                <tr key={o.bling_id} className={`linha-${o.faixa}`} data-teste="linha-os">
                  <td className="nowrap"><BotaoResumo blingId={o.bling_id} numero={o.numero} comoNumero /></td>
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
                  <td className="num nowrap" data-teste="valor">
                    {o.grupo === "encerradas" ? (
                      o.total != null ? <span className="suave" title="OS encerrada: valor total da OS">total {reais(o.total)}</span> : "—"
                    ) : o.valor == null ? (
                      o.total != null ? <span className="suave" title="Valor de R$ 20 mil ou mais (peça marcadora): fora das somas">fora da soma</span> : "—"
                    ) : (
                      <>
                        <strong>{reais(o.falta)}</strong>
                        {o.pago > 0 && <small className="suave bloco">de {reais(o.valor)} · pago {reais(o.pago)}</small>}
                      </>
                    )}
                    {o.conferirPagamento && <small className="selo selo-laranja bloco" title="As observações internas falam em pagamento sem um valor PG R$ / PAGOU R$ claro">conferir pagamento</small>}
                  </td>
                  <td>
                    {o.chance ? (
                      <span className={`chance ch-${norm(o.chance.rotulo)}`} title={`${o.chance.pct}% de aprovação em OS parecidas (máquina, valor${o.cliente_id ? " e cliente" : ""})`}>
                        {o.chance.rotulo}
                      </span>
                    ) : null}
                  </td>
                  <td className={`acao faixa-${o.faixa}`}>{o.acao}{gestor && o.chave === "aprovada" && <Link href={`/pcp?picking=${o.bling_id}`} prefetch={false} className="botao secundario pequeno bloco" data-teste="picking">Picking</Link>}</td>
                  <td className="nowrap">
                    <Documentos blingId={o.bling_id} numero={o.numero} docs={o.docs} pago={o.pago} falta={o.falta} conferir={o.conferirPagamento} grupo={o.grupoPagamento} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {lista.length > MAX_LINHAS && <p className="suave pequeno">Mostrando as {MAX_LINHAS} primeiras de {lista.length}. Use os filtros para ver as outras.</p>}
        </div>
        <p className="suave pequeno legenda-painel">
          🔴 atrasada · 🟡 vencendo · &quot;≥&quot; = a OS já estava na situação antes de o registro de mudanças começar (11/12), então o tempo conta desde a entrada.
          Falta receber = total da OS menos o que está escrito como &quot;PG R$&quot; ou &quot;PAGOU R$&quot; nas Observações internas.
          Chance = aprovação de OS parecidas nos últimos 2 anos.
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
              <p className="suave pequeno">Ligar ao usuário faz o vendedor abrir o painel já com as OS dele (&quot;Minhas&quot;). Nome vazio volta a mostrar o código.</p>
            </div>
          )}
        </details>
      )}
    </div>
  );
}
