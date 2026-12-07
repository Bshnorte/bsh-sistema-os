// Lê as variáveis de ambiente do Supabase. Aceita os nomes novos
// (publishable/secret) e os nomes antigos que a integração Vercel ↔
// Supabase cria (anon/service_role). Nunca devolve o valor das chaves
// secretas para o navegador.

export function supabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || undefined;
}

export function supabaseChavePublica(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    undefined
  );
}

export function supabaseConfigurado(): boolean {
  return Boolean(supabaseUrl() && supabaseChavePublica());
}

export const VERSAO_SISTEMA = "0.3.1";
