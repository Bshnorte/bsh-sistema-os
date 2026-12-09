import { soDigitos } from "@/lib/formatos";

/**
 * Endereço da conta Kommo da loja. Não é segredo (é só o começo do endereço),
 * mas pode ser trocado pela variável NEXT_PUBLIC_KOMMO_SUBDOMINIO na Vercel.
 */
const SUBDOMINIO = process.env.NEXT_PUBLIC_KOMMO_SUBDOMINIO || "olympio";

/**
 * Link que abre a busca de contatos do Kommo pelo celular do cliente.
 * Usa só os últimos 8 dígitos, porque o Kommo guarda o número em formatos
 * diferentes (+55 92 9..., 92 9..., com ou sem traço). Sem chave nem API:
 * é só um link, aberto no navegador de quem já está logado no Kommo.
 * Devolve null quando o celular é curto demais para uma busca segura.
 */
export function linkBuscaKommo(celular: string | null | undefined): string | null {
  const d = soDigitos(celular);
  if (d.length < 8) return null;
  const termo = d.slice(-8);
  return `https://${SUBDOMINIO}.kommo.com/contacts/list/contacts/?term=${termo}`;
}
