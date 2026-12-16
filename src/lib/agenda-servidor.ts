import "server-only";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { CAPACIDADE_INICIAL, lerCapacidade, lerFeriados } from "@/lib/agenda-orcamento";

export type DadosAgenda = {
  /** OS em "Em aberto" no Bling agora (cópia atualizada a cada 5 min). */
  fila: number;
  porDia: number;
  feriados: string[];
  /** Falta a migração de 16/12: capacidade fica no valor inicial e não dá para mudar. */
  semParametro: boolean;
};

/** Fila de orçamento e capacidade (leitura pela sessão; nada vai ao Bling). Null se não deu para ler. */
export async function lerAgenda(): Promise<DadosAgenda | null> {
  const supabase = await clienteDaSessao();
  const [fila, params] = await Promise.all([
    supabase.from("os_bling").select("bling_id", { count: "exact", head: true }).ilike("situacao_nome", "em aberto"),
    supabase.from("parametros_loja").select("chave, valor").in("chave", ["orcamento_capacidade", "feriados"]),
  ]);
  if (fila.error || fila.count == null) return null;
  const p = new Map((params.data ?? []).map((l) => [String(l.chave), l.valor as unknown]));
  return {
    fila: fila.count,
    porDia: p.has("orcamento_capacidade") ? lerCapacidade(p.get("orcamento_capacidade")) : CAPACIDADE_INICIAL,
    feriados: lerFeriados(p.get("feriados")),
    semParametro: !p.has("orcamento_capacidade"),
  };
}
