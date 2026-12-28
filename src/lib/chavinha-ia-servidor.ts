import "server-only";
import { LIMITE_CHAVINHA_USD, PADRAO_CHAVINHA } from "@/lib/chavinha-ia";
import { perguntarIA, transcreverAudio, type ImagemIA } from "@/lib/ia-porta";
import { inicioDoMesManaus } from "@/lib/ia-precos";
import { clienteAdmin } from "@/lib/supabase/admin";

type Falha = { motivo: "limite" | "falhou" };
const falha = (erro: string | undefined): Falha => ({ motivo: /Limite do mês/.test(erro ?? "") ? "limite" : "falhou" });

/** Ainda cabe no limite próprio da Chavinha neste mês? */
async function semSaldo(): Promise<Falha | null> {
  const admin = clienteAdmin();
  // Soma em páginas: a leitura do banco vem de 1000 em 1000.
  let gasto = 0;
  for (let de = 0; ; de += 1000) {
    const { data, error } = await admin.from("ia_chamadas").select("custo_usd").eq("tarefa", "chavinha").eq("origem", "uso").gte("criado_em", inicioDoMesManaus()).order("id").range(de, de + 999);
    if (error) return { motivo: "falhou" };
    gasto += (data ?? []).reduce((s, x) => s + (Number(x.custo_usd) || 0), 0);
    if (!data || data.length < 1000) break;
  }
  return gasto >= LIMITE_CHAVINHA_USD ? { motivo: "limite" } : null;
}

/** Chama a porta de IA dentro do limite próprio da Chavinha, que vale também para as perguntas da Programação do PCP. */
export async function chamarIaChavinha(instrucoes: string, texto: string, usuarioId: string, tempoMs = 20_000, imagens: ImagemIA[] = []): Promise<{ texto: string } | Falha> {
  try {
    const sem = await semSaldo();
    if (sem) return sem;
    const r = await perguntarIA({ tarefa: "chavinha", instrucoes, texto, imagens, usuarioId, padrao: PADRAO_CHAVINHA, tempoMs });
    return r.ok ? { texto: r.texto } : falha(r.erro);
  } catch (e) {
    console.error("chavinha ia", e instanceof Error ? e.message : e);
    return { motivo: "falhou" };
  }
}

/** Áudio em texto, no mesmo limite. */
export async function ouvirChavinha(bytes: Uint8Array, nome: string, palavras: string[], usuarioId: string): Promise<{ texto: string } | Falha> {
  try {
    const sem = await semSaldo();
    if (sem) return sem;
    const r = await transcreverAudio({ tarefa: "chavinha", bytes, nome, palavras, usuarioId, tempoMs: 40_000 });
    return r.ok ? { texto: r.texto } : falha(r.erro);
  } catch (e) {
    console.error("chavinha áudio", e instanceof Error ? e.message : e);
    return { motivo: "falhou" };
  }
}
