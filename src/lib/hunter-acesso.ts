import "server-only";
import { redirect } from "next/navigation";
import { clienteAdmin } from "@/lib/supabase/admin";
import { usuarioAtual, type UsuarioAtual } from "@/lib/usuario";

// Quem usa o Hunter (gestor, 29/12/2026): o gestor e os vendedores que ele libera, um a um, na tela Usuários.
// A lista fica em parametros_loja, que só o servidor grava; o banco confere a mesma lista em pode_usar_hunter().
// "Nome padrão" e "Localizações" continuam só do gestor.
const CHAVE = "hunter_usuarios";

/** Falha de leitura vira erro para quem grava e "ninguém" para quem consulta. */
export async function pessoasDoHunter(): Promise<string[]> {
  const { data, error } = await clienteAdmin().from("parametros_loja").select("valor").eq("chave", CHAVE).maybeSingle();
  if (error) throw new Error("Não consegui ler quem usa o Hunter.");
  const ids = (data?.valor as { ids?: unknown } | null)?.ids;
  return Array.isArray(ids) ? ids.map(String) : [];
}

export async function podeUsarHunter(u: Pick<UsuarioAtual, "id" | "perfil">): Promise<boolean> {
  if (u.perfil === "gestor") return true;
  // A tela tem preço de venda: o PCP não entra, mesmo que tenha sido liberado quando era vendedor.
  if (u.perfil !== "vendedor") return false;
  return (await pessoasDoHunter().catch((): string[] => [])).includes(u.id);
}

/** Para a tela e as ações do Hunter. Quem não pode vai para o início. */
export async function exigirHunter(): Promise<UsuarioAtual> {
  const u = await usuarioAtual();
  if (!(await podeUsarHunter(u))) redirect("/?aviso=so-gestor");
  return u;
}

/** Só chamar depois de exigirGestor(). */
export async function liberarHunter(id: string, liberar: boolean, gestorId: string): Promise<void> {
  const ids = (await pessoasDoHunter()).filter((x) => x !== id);
  if (liberar) ids.push(id);
  const { error } = await clienteAdmin().from("parametros_loja").upsert({
    chave: CHAVE, valor: { ids }, descricao: "Vendedores, além do gestor, que usam o Hunter.",
    atualizado_por: gestorId, atualizado_em: new Date().toISOString(),
  });
  if (error) throw new Error("Não consegui gravar quem usa o Hunter.");
}
