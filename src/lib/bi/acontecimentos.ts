// BSH BI · Acontecimentos por regras (pedaço 3 do BSH Pulse v0.2, autorizado pelo gestor em 17/12/2026).
// Regras fixas, sem IA. Lêem a memória da operação (mudanças de situação desde 11/12/2026 e livro de
// mudanças por campo desde 17/12/2026) e o estado atual, e devolvem fatos com dois lados:
// problema ou oportunidade. Oportunidade nunca é crítica (decisão do gestor, 17/12/2026).
//
// Níveis do BSH Pulse: 1 acontecimento (o fato) → 2 interpretação (o texto com a consequência,
// calculado aqui pela regra) → 3 alerta → 4 ação operacional → 5 missão. Esta camada entrega 1 e 2.
import { ESTACOES, estacao, estacaoDe, type ChaveEstacao, type RegistroSituacao } from "../gerencia.ts";
import { LINHAS, type Fila, type SituacaoFila } from "./horizonte.ts";

export type Lado = "problema" | "oportunidade";
export type Gravidade = "critico" | "atencao" | "info";

export type OsRef = { bling_id: number; numero: string; cliente?: string };

export type Acontecimento = {
  /** Regra que gerou (estável, para o catálogo e para não repetir). */
  regra: string;
  lado: Lado;
  gravidade: Gravidade;
  titulo: string;
  /** Interpretação: o que significa, com a consequência em R$ ou prazo. */
  texto: string;
  valor: number | null;
  estacao: ChaveEstacao | null;
  /** Quando o sistema viu (o Bling não informa a hora da mudança). Vazio = estado de agora. */
  visto_em: string | null;
  os: OsRef[];
};

/** Catálogo das regras (versão 1, 17/12/2026). */
export const CATALOGO: { regra: string; lado: Lado; gravidade: Gravidade; nome: string; quando: string }[] = [
  { regra: "valor_caiu", lado: "problema", gravidade: "critico", nome: "Valor caiu depois de aprovada", quando: "o total de uma OS em Peças, Oficina ou Pronta ficou menor" },
  { regra: "data_combinada", lado: "problema", gravidade: "atencao", nome: "Data combinada mudada de novo", quando: "a Data prevista mudou e já tinha mudado antes (desde 17/12)" },
  { regra: "desconto", lado: "problema", gravidade: "atencao", nome: "Desconto aumentou", quando: "o desconto da OS ficou maior" },
  { regra: "fora_do_mapa", lado: "problema", gravidade: "atencao", nome: "Caminho fora do mapa", quando: "a OS mudou para uma estação que o mapa não permite" },
  { regra: "fila_cheia", lado: "problema", gravidade: "atencao", nome: "Fila acima da capacidade no prazo", quando: "a fila passou de 120% da capacidade no prazo" },
  { regra: "estadia", lado: "problema", gravidade: "atencao", nome: "Prontas entrando em estadia", quando: "OS pronta chegou a 7 dias sem retirada" },
  { regra: "componentes", lado: "problema", gravidade: "atencao", nome: "Componentes há 7 dias", quando: "OS esperando componentes chegou a 7 dias" },
  { regra: "entradas_baixas", lado: "problema", gravidade: "info", nome: "Entradas abaixo da média", quando: "entradas do último dia de loja abaixo de 70% da média" },
  { regra: "aprovadas", lado: "oportunidade", gravidade: "info", nome: "Orçamentos aprovados", quando: "OS passou para Peças ou Oficina vinda da decisão" },
  { regra: "peca_chegou", lado: "oportunidade", gravidade: "info", nome: "Peça chegou, a OS pode andar", quando: "OS saiu de Peças para a Oficina" },
  { regra: "prontas", lado: "oportunidade", gravidade: "info", nome: "Prontas para receber", quando: "OS chegou em Pronta" },
  { regra: "retirar_junto", lado: "oportunidade", gravidade: "info", nome: "Cliente com várias prontas", quando: "cliente tem 2 ou mais OS prontas e uma ficou pronta agora" },
  { regra: "saidas", lado: "oportunidade", gravidade: "info", nome: "Máquinas entregues", quando: "OS consertada foi finalizada" },
  { regra: "folga", lado: "oportunidade", gravidade: "info", nome: "Capacidade livre", quando: "fila abaixo de 50% da capacidade no prazo" },
  { regra: "sem_conserto_30", lado: "oportunidade", gravidade: "info", nome: "Sem conserto há 30 dias", quando: "máquina não aprovada chegou a 30 dias na loja" },
  { regra: "entradas_altas", lado: "oportunidade", gravidade: "info", nome: "Entradas acima da média", quando: "entradas do último dia de loja acima de 130% da média" },
];

export type OsAtual = {
  bling_id: number; numero: string; cliente: string; cliente_id: string | null;
  situacao: string; estacao: ChaveEstacao | null; valor: number | null; dias: number | null;
};
export type MudancaCampo = { bling_id: number; campo: string; antes: string | null; depois: string | null; visto_em: string };

export type EntradaRegras = {
  agora: string;
  /** Início da janela "o que mudou" (ISO). */
  desde: string;
  /** Dias da janela (para as regras de "chegou a N dias"). */
  diasJanela: number;
  /** Histórico de situações que cobre a janela (e antes, para os caminhos). */
  registros: RegistroSituacao[];
  /** Livro de mudanças por campo, desde 17/12/2026. */
  mudancas: MudancaCampo[];
  /** OS abertas agora. */
  abertas: OsAtual[];
  /** Total das OS citadas no histórico (abertas e fechadas). */
  valores: Map<number, { numero: string; cliente: string; valor: number | null }>;
  filas: Record<ChaveEstacao, Fila>;
  situacaoFila: Record<ChaveEstacao, SituacaoFila>;
  capacidade: Record<ChaveEstacao, number | null>;
  /** Entradas por dia de loja (aaaa-mm-dd → quantidade), últimos 8 dias, sem domingo. */
  entradasPorDia: { dia: string; qtd: number }[];
};

const reais = (v: number) => `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
const num = (t: string | null) => {
  const n = Number(String(t ?? "").replace("%", "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const APROVADAS = new Set<ChaveEstacao>(["pecas", "oficina", "pronta"]);
const DECISAO = new Set<ChaveEstacao>(["entrada", "orcamento", "consultor", "negociacao"]);

/** Aplica as regras e devolve os acontecimentos, problemas primeiro (crítico antes), depois oportunidades por R$. */
export function detectar(x: EntradaRegras): Acontecimento[] {
  const r: Acontecimento[] = [];
  const t0 = Date.parse(x.desde);
  const naJanela = (iso: string) => Date.parse(iso) >= t0 && Date.parse(iso) <= Date.parse(x.agora);
  const ref = (id: number): OsRef => {
    const v = x.valores.get(id);
    return { bling_id: id, numero: v?.numero ?? String(id), cliente: v?.cliente };
  };
  const valorDe = (id: number) => x.valores.get(id)?.valor ?? 0;
  const abertaPorId = new Map(x.abertas.map((o) => [o.bling_id, o]));

  // ── Livro de mudanças por campo (desde 17/12) ──
  const porOsCampo = new Map<string, MudancaCampo[]>();
  for (const m of x.mudancas) {
    const k = `${m.bling_id}|${m.campo}`;
    const l = porOsCampo.get(k) ?? [];
    l.push(m);
    porOsCampo.set(k, l);
  }
  for (const m of x.mudancas) {
    if (!naJanela(m.visto_em)) continue;
    const aberta = abertaPorId.get(m.bling_id);
    if (m.campo === "total") {
      const a = num(m.antes), d = num(m.depois);
      if (a != null && d != null && d < a && aberta?.estacao && APROVADAS.has(aberta.estacao)) {
        r.push({
          regra: "valor_caiu", lado: "problema", gravidade: "critico", titulo: `Valor caiu na OS ${ref(m.bling_id).numero}`,
          texto: `O total passou de ${reais(a)} para ${reais(d)} com a OS já aprovada (${aberta.situacao}): ${reais(a - d)} a menos.`,
          valor: a - d, estacao: aberta.estacao, visto_em: m.visto_em, os: [ref(m.bling_id)],
        });
      }
    } else if (m.campo === "data_prevista") {
      const vezes = (porOsCampo.get(`${m.bling_id}|data_prevista`) ?? []).filter((y) => Date.parse(y.visto_em) <= Date.parse(m.visto_em)).length;
      if (vezes >= 2) {
        r.push({
          regra: "data_combinada", lado: "problema", gravidade: "atencao", titulo: `Data combinada mudou ${vezes}ª vez na OS ${ref(m.bling_id).numero}`,
          texto: `De ${m.antes ?? "sem data"} para ${m.depois ?? "sem data"}. ${reais(valorDe(m.bling_id))} com a retirada adiada de novo.`,
          valor: valorDe(m.bling_id), estacao: aberta?.estacao ?? null, visto_em: m.visto_em, os: [ref(m.bling_id)],
        });
      }
    } else if (m.campo === "desconto") {
      const a = num(m.antes) ?? 0, d = num(m.depois);
      if (d != null && d > a) {
        r.push({
          regra: "desconto", lado: "problema", gravidade: "atencao", titulo: `Desconto aumentou na OS ${ref(m.bling_id).numero}`,
          texto: `Desconto de ${m.antes ?? "0"} para ${m.depois}. Total agora ${reais(valorDe(m.bling_id))}.`,
          valor: valorDe(m.bling_id), estacao: aberta?.estacao ?? null, visto_em: m.visto_em, os: [ref(m.bling_id)],
        });
      }
    }
  }

  // ── Mudanças de situação na janela ──
  const aprovadas: { id: number; em: string; para: ChaveEstacao }[] = [];
  const chegou: { id: number; em: string }[] = [];
  const prontas: { id: number; em: string }[] = [];
  const saidas: { id: number; em: string }[] = [];
  for (const h of x.registros) {
    if (h.origem !== "mudanca" || !naJanela(h.visto_em)) continue;
    const de = estacaoDe(h.situacao_anterior_nome);
    const para = estacaoDe(h.situacao_nome);
    if (!de || !para || de.chave === para.chave) continue;
    if (!de.proximas.includes(para.chave)) {
      r.push({
        regra: "fora_do_mapa", lado: "problema", gravidade: "atencao", titulo: `OS ${ref(h.bling_id).numero} fora do mapa`,
        texto: `Foi de ${de.rotulo} (${h.situacao_anterior_nome}) para ${para.rotulo} (${h.situacao_nome}), caminho que o mapa não permite.`,
        valor: valorDe(h.bling_id), estacao: para.chave === "saida" ? de.chave : para.chave, visto_em: h.visto_em, os: [ref(h.bling_id)],
      });
    }
    if (DECISAO.has(de.chave) && (para.chave === "pecas" || para.chave === "oficina")) aprovadas.push({ id: h.bling_id, em: h.visto_em, para: para.chave });
    if (de.chave === "pecas" && para.chave === "oficina") chegou.push({ id: h.bling_id, em: h.visto_em });
    if (para.chave === "pronta") prontas.push({ id: h.bling_id, em: h.visto_em });
    if (para.chave === "saida" && /^finalizad[ao]s?$/i.test(String(h.situacao_nome ?? "").trim())) saidas.push({ id: h.bling_id, em: h.visto_em });
  }
  const unicos = <T extends { id: number }>(l: T[]) => [...new Map(l.map((y) => [y.id, y])).values()];
  const ultimo = (l: { em: string }[]) => l.map((y) => y.em).sort().at(-1) ?? null;
  const grupo = (regra: string, lado: Lado, l: { id: number; em: string }[], titulo: (n: number, v: number) => string, texto: (n: number, v: number) => string, est: ChaveEstacao | null) => {
    const u = unicos(l);
    if (!u.length) return;
    const v = u.reduce((s, y) => s + valorDe(y.id), 0);
    r.push({ regra, lado, gravidade: "info", titulo: titulo(u.length, v), texto: texto(u.length, v), valor: v, estacao: est, visto_em: ultimo(u), os: u.map((y) => ref(y.id)) });
  };
  grupo("aprovadas", "oportunidade", aprovadas, (n, v) => `${plural(n, "orçamento aprovado", "orçamentos aprovados")}: ${reais(v)}`,
    (n) => `${plural(n, "OS passou", "OS passaram")} da decisão para peças ou oficina. Garantir peça e bancada para virar caixa dentro do prazo de 4 dias úteis.`, "pecas");
  grupo("peca_chegou", "oportunidade", chegou, (n, v) => `Peça chegou: ${plural(n, "OS pode", "OS podem")} andar (${reais(v)})`,
    () => "Saíram de Peças para a Oficina. Colocar na fila da bancada.", "oficina");
  grupo("prontas", "oportunidade", prontas, (n, v) => `${plural(n, "OS ficou pronta", "OS ficaram prontas")}: ${reais(v)} para receber`,
    () => "Avisar a retirada e combinar a data para o dinheiro entrar antes da estadia.", "pronta");
  grupo("saidas", "oportunidade", saidas, (n, v) => `${plural(n, "máquina entregue", "máquinas entregues")}: ${reais(v)}`,
    () => "OS consertadas finalizadas na janela.", null);

  // Cliente com 2 ou mais prontas, uma delas pronta agora: retirar junto.
  const prontasAgora = x.abertas.filter((o) => o.estacao === "pronta");
  const porCliente = new Map<string, OsAtual[]>();
  for (const o of prontasAgora) {
    const k = o.cliente_id ?? o.cliente;
    porCliente.set(k, [...(porCliente.get(k) ?? []), o]);
  }
  const novasProntas = new Set(prontas.map((p) => p.id));
  for (const l of porCliente.values()) {
    if (l.length < 2 || !l.some((o) => novasProntas.has(o.bling_id))) continue;
    const v = l.reduce((s, o) => s + (o.valor ?? 0), 0);
    r.push({
      regra: "retirar_junto", lado: "oportunidade", gravidade: "info", titulo: `${l[0].cliente}: ${l.length} OS prontas (${reais(v)})`,
      texto: "Uma ligação só para retirar e pagar tudo junto.", valor: v, estacao: "pronta", visto_em: null,
      os: l.map((o) => ({ bling_id: o.bling_id, numero: o.numero, cliente: o.cliente })),
    });
  }

  // ── Estado de agora: OS que chegaram a um limite de dias dentro da janela ──
  const cruzou = (o: OsAtual, limite: number) => o.dias != null && o.dias >= limite && o.dias < limite + Math.max(1, x.diasJanela);
  const estado = (regra: string, lado: Lado, l: OsAtual[], est: ChaveEstacao, titulo: (n: number, v: number) => string, texto: string) => {
    if (!l.length) return;
    const v = l.reduce((s, o) => s + (o.valor ?? 0), 0);
    r.push({ regra, lado, gravidade: lado === "problema" ? "atencao" : "info", titulo: titulo(l.length, v), texto, valor: v, estacao: est, visto_em: null,
      os: l.map((o) => ({ bling_id: o.bling_id, numero: o.numero, cliente: o.cliente })) });
  };
  estado("estadia", "problema", prontasAgora.filter((o) => cruzou(o, 7)), "pronta",
    (n, v) => `${plural(n, "pronta chegou", "prontas chegaram")} a 7 dias: ${reais(v)}`,
    "Começa a contar estadia. Ligar para combinar a retirada antes que o cliente esfrie.");
  estado("componentes", "problema", x.abertas.filter((o) => o.estacao === "pecas" && /componente/i.test(o.situacao) && cruzou(o, 7)), "pecas",
    (n, v) => `${plural(n, "OS chegou", "OS chegaram")} a 7 dias esperando componentes (${reais(v)})`,
    "Limite do PCP passou. Cobrar o fornecedor ou avisar o cliente da nova data.");
  estado("sem_conserto_30", "oportunidade", x.abertas.filter((o) => o.estacao === "sem_conserto" && cruzou(o, 30)), "sem_conserto",
    (n) => `${plural(n, "máquina sem conserto chegou", "máquinas sem conserto chegaram")} a 30 dias`,
    "Cobrar a taxa de análise e a retirada, ou, se abandonada, virar repositório do Hunter.");

  // ── Filas contra a capacidade no prazo ──
  for (const k of LINHAS) {
    const sit = x.situacaoFila[k];
    const cap = x.capacidade[k];
    const f = x.filas[k];
    if (cap == null) continue;
    if (sit === "congestionada") {
      r.push({
        regra: "fila_cheia", lado: "problema", gravidade: "atencao", titulo: `${estacao(k).rotulo} congestionada: ${f.qtd} OS para ${Math.round(cap)} no prazo`,
        texto: `Com a saída de hoje, ${Math.max(0, Math.round(f.qtd - cap))} OS já não cabem no prazo (${estacao(k).prazo}). ${reais(f.valor)} parados.`,
        valor: f.valor, estacao: k, visto_em: null, os: [],
      });
    } else if (sit === "folga" && (k === "entrada" || k === "orcamento" || k === "oficina")) {
      r.push({
        regra: "folga", lado: "oportunidade", gravidade: "info", titulo: `${estacao(k).rotulo} com folga: ${f.qtd} OS para ${Math.round(cap)} no prazo`,
        texto: k === "oficina" ? "A bancada dá conta de mais. Puxar aprovações paradas na negociação." : "Cabe mais entrada. Bom momento para captar e puxar orçamentos parados.",
        valor: null, estacao: k, visto_em: null, os: [],
      });
    }
  }

  // ── Entradas do último dia de loja contra a média dos 7 anteriores ──
  const dias = x.entradasPorDia.filter((d) => d.dia < x.agora.slice(0, 10)).sort((a, b) => a.dia.localeCompare(b.dia));
  const ontem = dias.at(-1);
  const antes = dias.slice(0, -1).slice(-7);
  if (ontem && antes.length >= 3) {
    const media = antes.reduce((s, d) => s + d.qtd, 0) / antes.length;
    if (media > 0 && ontem.qtd < media * 0.7) {
      r.push({ regra: "entradas_baixas", lado: "problema", gravidade: "info", titulo: `Entradas de ${ontem.dia.slice(8, 10)}/${ontem.dia.slice(5, 7)}: ${ontem.qtd} (média ${media.toFixed(1)})`,
        texto: "Abaixo de 70% da média dos dias de loja anteriores. Se repetir, falta captação.", valor: null, estacao: "entrada", visto_em: null, os: [] });
    } else if (media > 0 && ontem.qtd > media * 1.3) {
      r.push({ regra: "entradas_altas", lado: "oportunidade", gravidade: "info", titulo: `Entradas de ${ontem.dia.slice(8, 10)}/${ontem.dia.slice(5, 7)}: ${ontem.qtd} (média ${media.toFixed(1)})`,
        texto: "Acima de 130% da média. Conferir se o orçamento dá conta no prazo.", valor: null, estacao: "entrada", visto_em: null, os: [] });
    }
  }

  const peso = (a: Acontecimento) => (a.lado === "problema" ? 0 : 10) + (a.gravidade === "critico" ? 0 : a.gravidade === "atencao" ? 1 : 2);
  return r.sort((a, b) => peso(a) - peso(b) || (b.valor ?? 0) - (a.valor ?? 0));
}

/** Estações válidas do mapa (para conferência nos testes). */
export const ESTACOES_DO_MAPA = ESTACOES.map((e) => e.chave);
