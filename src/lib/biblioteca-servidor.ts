import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { acharVersoes, type VersaoResumo } from "@/lib/biblioteca";

/**
 * Versões ativas da biblioteca técnica (lista pequena: lida inteira).
 * Se a tabela ainda não existe (SQL não aplicado) devolve lista vazia:
 * a tela de atendimento segue funcionando sem a biblioteca.
 */
export async function versoesAtivas(supabase: SupabaseClient): Promise<VersaoResumo[]> {
  const ler = (colunas: string) =>
    supabase.from("biblioteca_versoes").select(colunas).eq("ativa", true).order("modelo").limit(2000);
  const base = "id, fabricante, modelo, codigo_produto, codigo_formatado, tensao, pais, apelidos";
  let { data, error } = await ler(`${base}, etiqueta, foto_caminho`);
  // SQL da etiqueta/foto (20261215020000) ainda não aplicado: segue sem elas.
  if (error) ({ data, error } = await ler(base));
  if (error) return [];
  return (data ?? []) as unknown as VersaoResumo[];
}

/** Versões da biblioteca para uma máquina já gravada (OS aberta). */
export async function versoesDaMaquina(
  supabase: SupabaseClient,
  maquina: { id?: string; modelo?: string | null; tensao?: string | null; codigo_produto?: string | null; biblioteca_versao_id?: string | null } | null,
) {
  if (!maquina) return { certas: [], parecidas: [], porCodigo: false };
  const achado = acharVersoes(await versoesAtivas(supabase), { modelo: maquina.modelo, tensao: maquina.tensao, codigo: maquina.codigo_produto });
  return { ...achado, maquinaId: maquina.id ?? null, escolhida: maquina.biblioteca_versao_id ?? null };
}
