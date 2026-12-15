import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { acharVersoes, type VersaoResumo } from "@/lib/biblioteca";

/**
 * Versões ativas da biblioteca técnica (lista pequena: lida inteira).
 * Se a tabela ainda não existe (SQL não aplicado) devolve lista vazia:
 * a tela de atendimento segue funcionando sem a biblioteca.
 */
export async function versoesAtivas(supabase: SupabaseClient): Promise<VersaoResumo[]> {
  const { data, error } = await supabase
    .from("biblioteca_versoes")
    .select("id, fabricante, modelo, codigo_produto, codigo_formatado, tensao, pais, apelidos")
    .eq("ativa", true)
    .order("modelo")
    .limit(2000);
  if (error) return [];
  return (data ?? []) as VersaoResumo[];
}

/** Versões da biblioteca para uma máquina já gravada (OS aberta). */
export async function versoesDaMaquina(
  supabase: SupabaseClient,
  maquina: { modelo?: string | null; tensao?: string | null; codigo_produto?: string | null } | null,
) {
  if (!maquina) return { certas: [], parecidas: [], porCodigo: false };
  return acharVersoes(await versoesAtivas(supabase), { modelo: maquina.modelo, tensao: maquina.tensao, codigo: maquina.codigo_produto });
}
