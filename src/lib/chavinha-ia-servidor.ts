import "server-only";
import { LIMITE_CHAVINHA_USD, PADRAO_CHAVINHA } from "@/lib/chavinha-ia";
import { perguntarIA } from "@/lib/ia-porta";
import { inicioDoMesManaus } from "@/lib/ia-precos";
import { clienteAdmin } from "@/lib/supabase/admin";

/** Chama a porta de IA dentro do limite próprio da Chavinha, que vale também para as perguntas da Programação do PCP. */
export async function chamarIaChavinha(instrucoes: string, texto: string, usuarioId: string, tempoMs = 20_000): Promise<{ texto: string } | { motivo: "limite" | "falhou" }> {
  try {
    const admin = clienteAdmin();
    // Soma em páginas: a leitura do banco vem de 1000 em 1000.
    let gasto = 0;
    for (let de = 0; ; de += 1000) {
      const { data, error } = await admin.from("ia_chamadas").select("custo_usd").eq("tarefa", "chavinha").eq("origem", "uso").gte("criado_em", inicioDoMesManaus()).order("id").range(de, de + 999);
      if (error) return { motivo: "falhou" };
      gasto += (data ?? []).reduce((s, x) => s + (Number(x.custo_usd) || 0), 0);
      if (!data || data.length < 1000) break;
    }
    if (gasto >= LIMITE_CHAVINHA_USD) return { motivo: "limite" };
    const r = await perguntarIA({ tarefa: "chavinha", instrucoes, texto, usuarioId, padrao: PADRAO_CHAVINHA, tempoMs });
    return r.ok ? { texto: r.texto } : { motivo: /Limite do mês/.test(r.erro ?? "") ? "limite" : "falhou" };
  } catch (e) {
    console.error("chavinha ia", e instanceof Error ? e.message : e);
    return { motivo: "falhou" };
  }
}
