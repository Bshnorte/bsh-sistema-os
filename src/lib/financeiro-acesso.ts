import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import type { UsuarioAtual } from "@/lib/usuario";

// Quem vê o financeiro (gestor, 25/12/2026): só o gestor e as pessoas que ele libera, uma a uma, na tela
// Usuários. A lista fica em parametros_loja, que só o servidor grava. Perfil não basta.
const CHAVE = "financeiro_usuarios";

/** Falha de leitura vira erro para quem grava e "ninguém" para quem consulta. */
export async function pessoasDoFinanceiro(): Promise<string[]> {
  const { data, error } = await clienteAdmin().from("parametros_loja").select("valor").eq("chave", CHAVE).maybeSingle();
  if (error) throw new Error("Não consegui ler quem vê o financeiro.");
  const ids = (data?.valor as { ids?: unknown } | null)?.ids;
  return Array.isArray(ids) ? ids.map(String) : [];
}

export async function podeVerFinanceiro(u: Pick<UsuarioAtual, "id" | "perfil">): Promise<boolean> {
  if (u.perfil === "gestor") return true;
  return (await pessoasDoFinanceiro().catch((): string[] => [])).includes(u.id);
}

/** Só chamar depois de exigirGestor(). */
export async function liberarFinanceiro(id: string, liberar: boolean, gestorId: string): Promise<void> {
  const ids = (await pessoasDoFinanceiro()).filter((x) => x !== id);
  if (liberar) ids.push(id);
  const { error } = await clienteAdmin().from("parametros_loja").upsert({
    chave: CHAVE, valor: { ids }, descricao: "Pessoas, além do gestor, que veem o financeiro na Chavinha.",
    atualizado_por: gestorId, atualizado_em: new Date().toISOString(),
  });
  if (error) throw new Error("Não consegui gravar quem vê o financeiro.");
}
