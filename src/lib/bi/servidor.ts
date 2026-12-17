import "server-only";
// BSH BI · leitura da memória da operação para o mapa vivo e os acontecimentos.
// Só lê (service role no servidor); nada vai ao Bling, nada é gravado.
import { clienteAdmin } from "@/lib/supabase/admin";
import { hojeManaus } from "@/lib/atendimento";
import { carregarPainel } from "@/app/(sistema)/painel/dados";
import { estacaoDe, ehPassivo, type ChaveEstacao, type RegistroSituacao } from "@/lib/gerencia";
import { valorDaOs } from "@/lib/painel";
import {
  DIAS_FUTURO, LINHAS, capacidadeNoPrazo, diasParaEsvaziar, estimarFila, instantes, reconstruirFilas, situacaoDaFila, velocidades,
  type Fila, type PontoFila, type SituacaoFila, type Velocidade,
} from "./horizonte";
import { detectar, type Acontecimento, type MudancaCampo, type OsAtual } from "./acontecimentos";

export type LinhaHorizonte = {
  chave: ChaveEstacao;
  agora: Fila;
  velocidade: Velocidade;
  capacidade: number | null;
  situacao: SituacaoFila;
  estimativa: number[];
  esvazia: number | null;
};
export type DadosMapaVivo = {
  agora: string;
  lidoEm: string | null;
  inicioRegistro: string | null;
  passado: PontoFila[];
  linhas: LinhaHorizonte[];
  acontecimentos: Acontecimento[];
  janela: { desde: string; dias: number; rotulo: string };
  /** Situações do Bling vistas hoje em cada estação (OS abertas). */
  situacoesPorEstacao: Partial<Record<ChaveEstacao, string[]>>;
};

type Resposta<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
async function lerTudo<T>(ler: (de: number, ate: number) => Resposta<T>): Promise<T[]> {
  const todas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await ler(de, de + 999);
    if (error) throw new Error(`Não consegui ler a memória da operação: ${error.message}`);
    todas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return todas;
}

export const JANELAS = { "24h": { dias: 1, rotulo: "últimas 24 horas" }, "3d": { dias: 3, rotulo: "últimos 3 dias" }, "7d": { dias: 7, rotulo: "últimos 7 dias" } } as const;
export type ChaveJanela = keyof typeof JANELAS;

/** Dias de passado desenhados no Horizonte (limitado ao início do registro, 11/12/2026). */
const DIAS_PASSADO = 14;
const PASSO_HORAS = 3;

export async function carregarMapaVivo(janela: ChaveJanela): Promise<DadosMapaVivo> {
  const admin = clienteAdmin();
  const agora = new Date().toISOString();
  const hoje = hojeManaus();
  const j = JANELAS[janela];
  const desde = new Date(Date.parse(agora) - j.dias * 86400000).toISOString();

  const dezDias = new Date(`${hoje}T12:00:00Z`);
  dezDias.setUTCDate(dezDias.getUTCDate() - 10);

  const [painel, registrosBrutos, mudancas, entradas, { data: lido }] = await Promise.all([
    carregarPainel(),
    lerTudo<RegistroSituacao>((de, ate) =>
      admin.from("os_bling_situacoes").select("bling_id, situacao_nome, situacao_anterior_nome, visto_em, origem").order("id").range(de, ate)),
    lerTudo<MudancaCampo>((de, ate) =>
      admin.from("os_bling_mudancas").select("bling_id, campo, antes, depois, visto_em")
        .in("campo", ["total", "data_prevista", "desconto"]).gte("visto_em", new Date(Date.parse(agora) - 30 * 86400000).toISOString())
        .order("id").range(de, ate)),
    lerTudo<{ data: string | null }>((de, ate) =>
      admin.from("os_bling").select("data").gte("data", dezDias.toISOString().slice(0, 10)).order("bling_id").range(de, ate)),
    admin.from("os_bling").select("lido_em").order("lido_em", { ascending: false }).limit(1),
  ]);
  const registros = registrosBrutos.map((r) => ({ ...r, bling_id: Number(r.bling_id) }));
  const mud = mudancas.map((m) => ({ ...m, bling_id: Number(m.bling_id) }));

  // Número, entrada e total de todas as OS citadas no histórico (abertas e já fechadas).
  const ids = [...new Set(registros.map((r) => r.bling_id).concat(mud.map((m) => m.bling_id)))];
  const info = new Map<number, { numero: string; data: string | null; valor: number | null }>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await admin.from("os_bling").select("bling_id, numero, data, total").in("bling_id", ids.slice(i, i + 300));
    if (error) throw new Error(`Não consegui ler as OS: ${error.message}`);
    for (const o of data ?? []) info.set(Number(o.bling_id), { numero: String(o.numero), data: o.data, valor: valorDaOs(o.total) });
  }
  const abertas: OsAtual[] = painel.lista.map((o) => ({
    bling_id: o.bling_id, numero: o.numero, cliente: o.cliente, cliente_id: o.cliente_id, situacao: o.situacao,
    estacao: estacaoDe(o.situacao)?.chave ?? null, valor: o.chave === "servico_concluido" ? (o.falta ?? o.valor) : o.valor, dias: o.dias,
  }));
  const clientePorId = new Map(abertas.map((o) => [o.bling_id, o.cliente]));

  // Agora: OS abertas, sem o passivo antigo (mesma regra da Central Gerencial).
  const filasAgora = Object.fromEntries(LINHAS.map((k) => [k, { qtd: 0, valor: 0 }])) as Record<ChaveEstacao, Fila>;
  for (const o of painel.lista) {
    const est = estacaoDe(o.situacao)?.chave ?? null;
    if (!est || est === "saida" || !(est in filasAgora) || ehPassivo({ estacao: est, data: o.data }, hoje)) continue;
    filasAgora[est].qtd++;
    filasAgora[est].valor += (est === "pronta" ? o.falta ?? o.valor : o.valor) ?? 0;
  }

  // Passado: reconstruído pelo histórico de situações, de 3 em 3 horas.
  const inicioRegistro = registros.reduce<string | null>((m, r) => (m == null || r.visto_em < m ? r.visto_em : m), null);
  const limitePassado = new Date(Date.parse(agora) - DIAS_PASSADO * 86400000).toISOString();
  const inicio = inicioRegistro && inicioRegistro > limitePassado ? inicioRegistro : limitePassado;
  const pontos = instantes(inicio, agora, PASSO_HORAS);
  const passado = reconstruirFilas(registros, pontos.slice(0, -1), new Map([...info].map(([id, o]) => [id, { data: o.data, valor: o.valor }])));
  passado.push({ em: agora, filas: { ...filasAgora, saida: { qtd: 0, valor: 0 } } });

  const vel = velocidades(registros, agora);
  const capacidade = {} as Record<ChaveEstacao, number | null>;
  const situacaoFila = {} as Record<ChaveEstacao, SituacaoFila>;
  const linhas: LinhaHorizonte[] = LINHAS.map((k) => {
    const cap = capacidadeNoPrazo(k, vel[k]);
    capacidade[k] = cap;
    situacaoFila[k] = situacaoDaFila(filasAgora[k].qtd, cap);
    return {
      chave: k, agora: filasAgora[k], velocidade: vel[k], capacidade: cap, situacao: situacaoFila[k],
      estimativa: estimarFila(filasAgora[k].qtd, vel[k], DIAS_FUTURO), esvazia: diasParaEsvaziar(filasAgora[k].qtd, vel[k]),
    };
  });

  const porDia = new Map<string, number>();
  for (const e of entradas) {
    const d = String(e.data ?? "").slice(0, 10);
    if (!d || new Date(`${d}T12:00:00Z`).getUTCDay() === 0) continue;
    porDia.set(d, (porDia.get(d) ?? 0) + 1);
  }

  const acontecimentos = detectar({
    agora, desde, diasJanela: j.dias, registros, mudancas: mud, abertas,
    valores: new Map([...info].map(([id, o]) => [id, { numero: o.numero, cliente: clientePorId.get(id) ?? "", valor: o.valor }])),
    filas: { ...filasAgora, saida: { qtd: 0, valor: 0 } }, situacaoFila, capacidade,
    entradasPorDia: [...porDia].map(([dia, qtd]) => ({ dia, qtd })),
  });

  const situacoesPorEstacao: Partial<Record<ChaveEstacao, string[]>> = {};
  for (const o of painel.lista) {
    const est = estacaoDe(o.situacao)?.chave;
    if (!est) continue;
    const l = situacoesPorEstacao[est] ?? [];
    if (!l.includes(o.situacao)) l.push(o.situacao);
    situacoesPorEstacao[est] = l;
  }

  return {
    situacoesPorEstacao,
    agora, lidoEm: lido?.[0]?.lido_em ?? null, inicioRegistro, passado, linhas, acontecimentos,
    janela: { desde, dias: j.dias, rotulo: j.rotulo },
  };
}
