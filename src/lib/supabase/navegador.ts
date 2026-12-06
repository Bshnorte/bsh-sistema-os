"use client";

import { createBrowserClient } from "@supabase/ssr";

/**
 * Cliente do Supabase no navegador, em nome da pessoa logada (respeita o
 * RLS). Usado só para enviar fotos direto ao armazenamento.
 */
export function clienteNavegador() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !chave) throw new Error("Supabase não configurado.");
  return createBrowserClient(url, chave);
}
