import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";

/** Feriados da loja (parametros_loja), para não oferecer dia fechado. */
export async function lerFeriados(): Promise<string[]> {
  const { data, error } = await clienteAdmin().from("parametros_loja").select("valor").eq("chave", "feriados").maybeSingle();
  if (error) throw new Error(`Não consegui ler os feriados: ${error.message}`);
  return Array.isArray(data?.valor) ? (data.valor as unknown[]).map(String) : [];
}
