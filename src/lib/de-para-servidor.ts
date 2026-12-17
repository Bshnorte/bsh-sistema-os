import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { chaveDePara, resolverDePara, textoDePara, type ParDePara, type ResultadoDePara } from "@/lib/de-para";

const COLUNAS = "fonte, tipo, antigo, novo, antigo_texto, novo_texto, descricao_antiga, descricao_nova, modelo";

/**
 * Lê do banco os pares que tocam estes códigos (seguindo a cadeia até 8 saltos)
 * e resolve cada um. Se a tabela ainda não existe (SQL não aplicado), devolve vazio:
 * quem chama segue funcionando sem o de/para.
 */
export async function consultarDePara(codigos: string[], modelo?: string | null): Promise<Map<string, ResultadoDePara>> {
  const saida = new Map<string, ResultadoDePara>();
  const pedidos = [...new Set(codigos.map(chaveDePara).filter((c) => c.length >= 3))];
  if (!pedidos.length) return saida;
  const admin = clienteAdmin();
  const pares: ParDePara[] = [];
  const lidos = new Set<string>();
  let fila = pedidos;
  for (let salto = 0; salto < 8 && fila.length; salto++) {
    fila.forEach((c) => lidos.add(c));
    const novos = new Set<string>();
    for (let i = 0; i < fila.length; i += 150) {
      const lote = fila.slice(i, i + 150);
      const lista = lote.join(",");
      const { data, error } = await admin.from("pecas_de_para").select(COLUNAS).or(`antigo.in.(${lista}),novo.in.(${lista})`).limit(2000);
      if (error) return saida;
      for (const p of (data ?? []) as ParDePara[]) {
        pares.push(p);
        if (!lidos.has(p.novo)) novos.add(p.novo);
      }
    }
    // Só segue a cadeia pelos destinos (o caminho de volta não muda o código atual).
    fila = salto < 7 ? [...novos].filter((c) => !lidos.has(c)).slice(0, 600) : [];
  }
  const unicos = [...new Map(pares.map((p) => [`${p.fonte}|${p.antigo}|${p.novo}|${p.modelo ?? ""}|${p.tipo}`, p])).values()];
  for (const c of pedidos) saida.set(c, resolverDePara(c, unicos, modelo));
  return saida;
}

/** Linha de de/para de um código para a IA ("" quando não há nada). */
export function linhaDePara(mapa: Map<string, ResultadoDePara>, codigo: string | null | undefined): string {
  const r = mapa.get(chaveDePara(codigo));
  return r ? textoDePara(r) : "";
}

/** Situação da tabela (para o gestor). */
export async function resumoDePara(): Promise<{ total: number; porFonte: Record<string, number>; atualizadoEm: string | null } | null> {
  const admin = clienteAdmin();
  const { data, error } = await admin.from("pecas_de_para").select("atualizado_em").order("atualizado_em", { ascending: false }).limit(1);
  if (error) return null;
  const porFonte: Record<string, number> = {};
  let total = 0;
  for (const f of ["telecontrol", "planilha_makita", "vista_bosch", "vista_makita", "bling_nome"]) {
    const { count } = await admin.from("pecas_de_para").select("id", { count: "exact", head: true }).eq("fonte", f);
    porFonte[f] = count ?? 0;
    total += count ?? 0;
  }
  return { total, porFonte, atualizadoEm: (data?.[0]?.atualizado_em as string | undefined) ?? null };
}
