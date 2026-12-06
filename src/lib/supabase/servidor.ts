import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseChavePublica, supabaseUrl } from "@/lib/config";

/**
 * Cliente do Supabase em nome da pessoa logada (respeita o RLS).
 * Usado em páginas e ações do servidor.
 */
export async function clienteDaSessao() {
  // Ler os cookies primeiro deixa a tela sempre dinâmica (nunca pré-gerada no build).
  const loja = await cookies();
  const url = supabaseUrl();
  const chave = supabaseChavePublica();
  if (!url || !chave) {
    throw new Error("Supabase não configurado (variáveis de ambiente ausentes).");
  }
  return createServerClient(url, chave, {
    cookies: {
      getAll() {
        return loja.getAll();
      },
      setAll(lista) {
        try {
          lista.forEach(({ name, value, options }) => loja.set(name, value, options));
        } catch {
          // Chamado de um Server Component: o proxy já renova a sessão.
        }
      },
    },
  });
}
