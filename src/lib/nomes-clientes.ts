import "server-only";
import type { clienteAdmin } from "@/lib/supabase/admin";

type LinhaDeOs = { cliente_id?: unknown; contato_bling_id?: unknown };

/**
 * Nome do cliente de cada OS, lido pelo servidor: o cadastro do sistema e, sem ele, o contato do Bling.
 * O servidor pode não ter permissão de ler `clientes` no Supabase hospedado; `contatos_bling` ele sempre lê.
 */
export async function nomesDosClientes(admin: ReturnType<typeof clienteAdmin>, linhas: LinhaDeOs[]): Promise<(o: LinhaDeOs) => string> {
  const unicos = <T,>(l: T[]) => [...new Set(l)];
  const ids = unicos(linhas.map((o) => o.cliente_id).filter(Boolean).map(String)), contatos = unicos(linhas.map((o) => Number(o.contato_bling_id)).filter((c) => c > 0));
  const partes = <T,>(l: T[]) => Array.from({ length: Math.ceil(l.length / 100) }, (_, i) => l.slice(i * 100, i * 100 + 100));
  const [cadastro, bling] = await Promise.all([
    Promise.all(partes(ids).map(async (l) => (await admin.from("clientes").select("id, nome").in("id", l)).data ?? [])),
    Promise.all(partes(contatos).map(async (l) => {
      const { data, error } = await admin.from("contatos_bling").select("bling_id, nome").in("bling_id", l);
      if (error) console.error("nomes dos clientes", error.message);
      return data ?? [];
    })),
  ]);
  const doCadastro = new Map(cadastro.flat().map((c) => [String(c.id), String(c.nome ?? "").trim()])), doBling = new Map(bling.flat().map((c) => [Number(c.bling_id), String(c.nome ?? "").trim()]));
  return (o) => doCadastro.get(String(o.cliente_id)) || doBling.get(Number(o.contato_bling_id)) || "Cliente sem cadastro";
}
