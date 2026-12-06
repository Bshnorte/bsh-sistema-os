import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseUrl } from "@/lib/config";

/**
 * Chave secreta do Supabase: só existe no servidor (Vercel).
 * Ignora o RLS, por isso só é usada DEPOIS de conferir que quem pediu
 * é gestor ativo (ver exigirGestor em src/lib/usuario.ts).
 */
export function chaveSecretaPresente(): boolean {
  return Boolean(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function clienteAdmin() {
  const url = supabaseUrl();
  const chave = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !chave) {
    throw new Error("Chave secreta do Supabase não configurada no servidor.");
  }
  return createClient(url, chave, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
