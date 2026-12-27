import "server-only";
import { unstable_cache } from "next/cache";
import { clienteAdmin } from "@/lib/supabase/admin";
import { valorDaOs } from "@/lib/painel";
import { aprovacoesNoMes, lerMetas, metaFaturamento, situacaoAprovada, situacaoSemConserto, type RegistroSituacao } from "@/lib/gerencia";
import { somarDias, type EventoMeta } from "@/lib/painel-filtros";

// Metas do alto do Painel: máquinas que entraram e OS aprovadas no mês, uma a uma, para o
// navegador somar por dia, semana, mês e vendedor. As metas e a regra "vale o mês em que foi
// aprovada" são as da Gerência (17/12/2026). Só leitura.
export type ResultadoMes = {
  entradas: EventoMeta[];
  aprovacoes: EventoMeta[];
  metas: { entrada: number; aprovacoes: number; valor: number };
  feriados: string[];
};
type Resposta<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

async function lerTudo<T>(ler: (de: number, ate: number) => Resposta<T>): Promise<T[]> {
  const todas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await ler(de, de + 999);
    if (error) throw new Error(`Não consegui ler as metas do Painel: ${error.message}`);
    todas.push(...(data ?? []));
    if (!data || data.length < 1000) return todas;
  }
}

type LinhaOs = { bling_id: number; data: string | null; situacao_nome: string | null; total: number | string | null; vendedor: number | string | null };
const COLUNAS = "bling_id, data, situacao_nome, total, vendedor:bruto->vendedor->id";

/** Guardado por 2 minutos: a leitura do Bling é a cada 5. */
export const carregarResultado = unstable_cache(async (hoje: string): Promise<ResultadoMes> => {
  const admin = clienteAdmin();
  const inicioMes = `${hoje.slice(0, 7)}-01`;
  const [{ data: params }, doMes, registrosBrutos] = await Promise.all([
    admin.from("parametros_loja").select("chave, valor").in("chave", ["metas_gerencia", "feriados"]),
    lerTudo<LinhaOs>((de, ate) => admin.from("os_bling").select(COLUNAS).gte("data", inicioMes).order("bling_id").range(de, ate) as unknown as Resposta<LinhaOs>),
    lerTudo<RegistroSituacao>((de, ate) =>
      admin.from("os_bling_situacoes").select("bling_id, situacao_nome, situacao_anterior_nome, visto_em, origem").gte("visto_em", `${somarDias(inicioMes, -1)}T00:00:00Z`).order("id").range(de, ate)),
  ]);
  const p = new Map((params ?? []).map((x) => [x.chave as string, x.valor as unknown]));
  const metas = lerMetas(p.get("metas_gerencia"));
  const registros = registrosBrutos.map((r) => ({ ...r, bling_id: Number(r.bling_id) }));

  const os = new Map(doMes.map((o) => [Number(o.bling_id), o]));
  const comRegistro = new Set(registros.map((r) => r.bling_id));
  const faltam = [...comRegistro].filter((id) => !os.has(id));
  for (let i = 0; i < faltam.length; i += 200) {
    const { data, error } = await admin.from("os_bling").select(COLUNAS).in("bling_id", faltam.slice(i, i + 200));
    if (error) throw new Error(`Não consegui ler as metas do Painel: ${error.message}`);
    for (const o of (data ?? []) as unknown as LinhaOs[]) os.set(Number(o.bling_id), o);
  }

  const vendedor = (o: LinhaOs | undefined) => { const n = Number(o?.vendedor ?? 0); return Number.isFinite(n) && n > 0 ? n : null; };
  const aprovadas = [
    ...aprovacoesNoMes(registros, inicioMes, hoje, new Map([...os].map(([id, o]) => [id, o.data]))).filter((a) => !situacaoSemConserto(os.get(a.bling_id)?.situacao_nome)),
    // Entraram no mês e já aparecem aprovadas, sem nenhuma mudança registrada (mesma regra da Gerência).
    ...doMes.filter((o) => !comRegistro.has(Number(o.bling_id)) && valorDaOs(o.total) != null && situacaoAprovada(o.situacao_nome)).map((o) => ({ bling_id: Number(o.bling_id), dia: String(o.data).slice(0, 10) })),
  ];
  return {
    entradas: doMes.filter((o) => o.data && o.data.slice(0, 10) <= hoje).map((o) => ({ dia: o.data!.slice(0, 10), v: vendedor(o) })),
    aprovacoes: aprovadas.map((a) => ({ dia: a.dia, v: vendedor(os.get(a.bling_id)), valor: valorDaOs(os.get(a.bling_id)?.total) ?? 0 })),
    metas: { entrada: metas.entrada, aprovacoes: Math.round(metas.entrada * metas.aprovacao), valor: metaFaturamento(metas) },
    feriados: Array.isArray(p.get("feriados")) ? (p.get("feriados") as unknown[]).map(String) : [],
  };
}, ["painel-resultado-v1"], { revalidate: 120 });
