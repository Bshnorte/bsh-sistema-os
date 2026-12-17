import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { hojeManaus } from "@/lib/atendimento";
import { carregarPainel, type OsPainel } from "../painel/dados";
import { valorDaOs, valorEstadia, type Estadia } from "@/lib/painel";
import {
  ALERTAS_DESDE, ESTACOES, desviosDaOs, destinoRecusada, estacaoDe, lerMetas, mediana, metaFaturamento, ritmoDaMeta,
  type ChaveEstacao, type Desvio, type Metas, type MudancaMapa, type Ritmo,
} from "@/lib/gerencia";

// Página Gerência, pedaço 1 (aprovado pelo gestor em 17/12/2026). Só leitura:
// usa a cópia das OS do Bling e o histórico de situações; nada vai ao Bling.

export type OsGerencia = OsPainel & { estacao: ChaveEstacao | null; desvios: Desvio[]; dataPrevista: string | null };
export type CaixaEstacao = { chave: ChaveEstacao; qtd: number; valor: number; atrasadas: number; fora: number };
export type DadosGerencia = {
  hoje: string;
  metas: Metas;
  metasNoBanco: boolean;
  lista: OsGerencia[];
  caixas: CaixaEstacao[];
  saidasMes: number;
  mes: {
    entrada: Ritmo;
    faturamento: Ritmo;
    aprovacao: number | null;
    decididas: number;
    ticket: number | null;
    tempoMediano: number | null;
    concluidasMes: number;
    recusadas: { total: number; devolvidas: number; repositorio: number; naLoja: number };
  };
  dinheiro: { prontas: number; producao: number; negociacao: number; potencial: number; estadia: number };
  semParametros: boolean;
};

type Resposta<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

async function lerTudo<T>(ler: (de: number, ate: number) => Resposta<T>): Promise<T[]> {
  const todas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await ler(de, de + 999);
    if (error) throw new Error(`Não consegui ler as OS da Gerência: ${error.message}`);
    todas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return todas;
}

const PRODUCAO = new Set(["aprovada", "em_andamento", "aguardando_peca", "aguardando_componentes"]);
const soma = <T,>(l: T[], f: (o: T) => number | null) => l.reduce((s, o) => s + (f(o) ?? 0), 0);

export async function carregarGerencia(): Promise<DadosGerencia> {
  const admin = clienteAdmin();
  const hoje = hojeManaus();
  const inicioMes = `${hoje.slice(0, 7)}-01`;

  const [painel, { data: params }] = await Promise.all([
    carregarPainel(),
    admin.from("parametros_loja").select("chave, valor").in("chave", ["metas_gerencia", "feriados"]),
  ]);
  const p = new Map((params ?? []).map((x) => [x.chave as string, x.valor as unknown]));
  const metas = lerMetas(p.get("metas_gerencia"));
  const feriados = new Set(Array.isArray(p.get("feriados")) ? (p.get("feriados") as string[]).map(String) : []);

  // OS abertas que entram nos alertas do mapa: data prevista, conclusão e histórico de situações.
  const novas = painel.lista.filter((o) => (o.data ?? "").slice(0, 10) >= ALERTAS_DESDE).map((o) => o.bling_id);
  const extra = new Map<number, { data_prevista: string | null; data_conclusao: string | null; obs: string | null }>();
  const historico = new Map<number, MudancaMapa[]>();
  for (let i = 0; i < novas.length; i += 200) {
    const lote = novas.slice(i, i + 200);
    const [{ data: os }, { data: hist }] = await Promise.all([
      admin.from("os_bling").select("bling_id, data_prevista, data_conclusao, observacoes_internas").in("bling_id", lote),
      admin.from("os_bling_situacoes").select("bling_id, situacao_nome, visto_em, origem").in("bling_id", lote).order("visto_em"),
    ]);
    for (const o of os ?? []) extra.set(Number(o.bling_id), { data_prevista: o.data_prevista, data_conclusao: o.data_conclusao, obs: o.observacoes_internas });
    for (const h of hist ?? []) {
      const l = historico.get(Number(h.bling_id)) ?? [];
      l.push(h as MudancaMapa);
      historico.set(Number(h.bling_id), l);
    }
  }

  const lista: OsGerencia[] = painel.lista.map((o) => {
    const e = extra.get(o.bling_id);
    return {
      ...o,
      estacao: estacaoDe(o.situacao)?.chave ?? null,
      dataPrevista: e?.data_prevista ?? null,
      desvios: desviosDaOs(
        { situacao: o.situacao, data: o.data, data_prevista: e?.data_prevista ?? null, data_conclusao: e?.data_conclusao ?? null, obs: e?.obs ?? null, dias: o.dias, faixa: o.faixa },
        historico.get(o.bling_id) ?? [],
        hoje,
      ),
    };
  });

  // OS que entraram no mês (decisão e destino) e OS concluídas no mês (tempo e saídas).
  const [entradas, concluidas] = await Promise.all([
    lerTudo<{ situacao_nome: string | null; total: number | string | null }>((de, ate) =>
      admin.from("os_bling").select("situacao_nome, total").gte("data", inicioMes).order("bling_id").range(de, ate),
    ),
    lerTudo<{ data: string | null; data_conclusao: string | null; situacao_nome: string | null }>((de, ate) =>
      admin.from("os_bling").select("data, data_conclusao, situacao_nome").gte("data_conclusao", inicioMes).lte("data_conclusao", hoje).order("bling_id").range(de, ate),
    ),
  ]);
  // Aprovadas = estações Peças, Oficina, Pronta ou Finalizada (mapa v1); não aprovadas pelo destino (devolvida,
  // repositório = Sucata, ainda na loja), para comparar com as metas 90% / 10%.
  const comValor = entradas.map((m) => ({ valor: valorDaOs(m.total), sit: m.situacao_nome })).filter((m) => m.valor != null);
  const aprovadas = comValor.filter((m) => {
    const e = estacaoDe(m.sit)?.chave;
    return e === "pecas" || e === "oficina" || e === "pronta" || /^finalizad[ao]s?$/i.test(String(m.sit ?? "").trim());
  });
  const recusadas = comValor.map((m) => destinoRecusada(m.sit)).filter((d) => d != null);
  const decididas = aprovadas.length + recusadas.length;
  const faturado = soma(aprovadas, (m) => m.valor);
  const tempos = concluidas
    .filter((c) => c.data && c.data_conclusao && !c.data_conclusao.startsWith("0000"))
    .map((c) => Math.max(0, Math.round((Date.parse(c.data_conclusao!.slice(0, 10)) - Date.parse(c.data!.slice(0, 10))) / 86400000)));
  const saidasMes = concluidas.filter((c) => /^finalizad[ao]s?$/i.test(String(c.situacao_nome ?? "").trim())).length;

  const caixas: CaixaEstacao[] = ESTACOES.filter((e) => e.chave !== "saida").map((e) => {
    const l = lista.filter((o) => o.estacao === e.chave);
    return {
      chave: e.chave,
      qtd: l.length,
      valor: soma(l, (o) => o.valor),
      atrasadas: l.filter((o) => o.faixa === "vermelho").length,
      fora: l.filter((o) => o.desvios.length > 0).length,
    };
  });

  const prontas = lista.filter((o) => o.chave === "servico_concluido");
  const producao = lista.filter((o) => PRODUCAO.has(o.chave));
  const estadia: Estadia = painel.estadia;

  return {
    hoje,
    metas,
    metasNoBanco: p.has("metas_gerencia"),
    lista,
    caixas,
    saidasMes,
    mes: {
      entrada: ritmoDaMeta(entradas.length, metas.entrada, hoje, feriados),
      faturamento: ritmoDaMeta(Math.round(faturado), metaFaturamento(metas), hoje, feriados),
      aprovacao: decididas ? aprovadas.length / decididas : null,
      decididas,
      ticket: aprovadas.length ? faturado / aprovadas.length : null,
      tempoMediano: mediana(tempos),
      concluidasMes: concluidas.length,
      recusadas: {
        total: recusadas.length,
        devolvidas: recusadas.filter((d) => d === "devolvida").length,
        repositorio: recusadas.filter((d) => d === "repositorio").length,
        naLoja: recusadas.filter((d) => d === "na_loja").length,
      },
    },
    dinheiro: {
      prontas: soma(prontas, (o) => o.falta),
      producao: soma(producao, (o) => o.falta),
      negociacao: soma(lista.filter((o) => o.grupo === "negociacao"), (o) => o.valor),
      potencial: soma([...prontas, ...producao], (o) => o.falta),
      estadia: soma(prontas, (o) => (o.dias == null ? 0 : valorEstadia(o.dias, estadia))),
    },
    semParametros: painel.semParametros,
  };
}
