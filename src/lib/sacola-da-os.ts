import type { clienteAdmin } from "@/lib/supabase/admin";
import { montarPecas, montarSacola, type SacolaDaOs } from "@/lib/pecas-da-os";

/** A sacola de uma OS, só para consulta: a mesma leitura no Painel do comercial e no PCP. Vazio quando não deu para ler. */
export async function lerSacolaDaOs(admin: ReturnType<typeof clienteAdmin>, id: number): Promise<SacolaDaOs | null> {
  const [nossa, itens, estados, compras] = await Promise.all([
    admin.from("oficina_os").select("sacola").eq("bling_id", id).maybeSingle(),
    admin.from("os_bling_itens").select("os_bling_id, codigo, nome, quantidade").eq("tipo", "peca").eq("os_bling_id", id).order("ordem"),
    admin.from("oficina_pecas").select("*").eq("bling_id", id),
    admin.from("compras_itens").select("bling_id, chave, situacao, lote_id, prazo, codigo_usado, qtd, fornecedor, pedido_em").eq("bling_id", id).in("situacao", ["cotando", "marcus", "comprada"]),
  ]);
  if (nossa.error || itens.error || estados.error || compras.error) return null;
  const pecas = [...(montarPecas(itens.data, estados.data, compras.data).get(id)?.values() ?? [])];
  return montarSacola(nossa.data?.sacola == null ? null : Number(nossa.data.sacola), pecas, estados.data);
}
