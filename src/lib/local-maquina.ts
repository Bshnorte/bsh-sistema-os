import type { clienteAdmin } from "@/lib/supabase/admin";

/**
 * Prateleira de cada máquina (campo "Localização" da OS no Bling, copiado para os_bling_localizacao: a API não
 * envia). Só ajuda a achar a máquina: falha aqui devolve vazio e não derruba a tela.
 */
export async function lerLocais(admin: ReturnType<typeof clienteAdmin>, ids: number[]): Promise<Map<number, string>> {
  try {
    const lotes: number[][] = [];
    for (let i = 0; i < ids.length; i += 150) lotes.push(ids.slice(i, i + 150));
    const r = await Promise.all(lotes.map((l) => admin.from("os_bling_localizacao").select("os_bling_id, local").in("os_bling_id", l)));
    const m = new Map<number, string>();
    for (const x of r) { if (x.error) throw new Error(x.error.message); for (const l of x.data ?? []) m.set(Number(l.os_bling_id), String(l.local)); }
    // O que foi informado no BSH Flow vale mais do que a cópia do Bling (gestor, 01/01/2027). Antes do SQL, não há nada aqui.
    const nossos = await Promise.all(lotes.map((l) => admin.from("os_localizacoes").select("bling_id, local").in("bling_id", l).is("saiu_em", null)));
    for (const x of nossos) for (const l of x.data ?? []) m.set(Number(l.bling_id), String(l.local).toLowerCase());
    return m;
  } catch (e) {
    console.error("os_bling_localizacao", e instanceof Error ? e.message : e);
    return new Map();
  }
}
