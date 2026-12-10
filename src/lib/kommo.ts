// Sem import de outros arquivos, para o teste rodar direto no Node.
const soDigitos = (v: unknown): string => String(v ?? "").replace(/\D/g, "");

/**
 * Endereço da conta Kommo da loja. Não é segredo (é só o começo do endereço),
 * mas pode ser trocado pela variável NEXT_PUBLIC_KOMMO_SUBDOMINIO na Vercel.
 */
export const KOMMO_SUBDOMINIO = process.env.NEXT_PUBLIC_KOMMO_SUBDOMINIO || "olympio";

/** Os últimos 8 dígitos do celular: o mesmo critério que o Make usa no Kommo. */
export function finalCelular(celular: string | null | undefined): string | null {
  const d = soDigitos(celular);
  return d.length >= 8 ? d.slice(-8) : null;
}

/**
 * Link que abre a busca de contatos do Kommo pelo celular do cliente.
 * Sem chave nem API: é só um link, aberto no navegador de quem já está
 * logado no Kommo. Devolve null quando o celular é curto demais.
 */
export function linkBuscaKommo(celular: string | null | undefined): string | null {
  const termo = finalCelular(celular);
  if (!termo) return null;
  return `https://${KOMMO_SUBDOMINIO}.kommo.com/contacts/list/contacts/?term=${termo}`;
}

/** Link direto para o contato no Kommo (quando o cliente já está ligado). */
export function linkContatoKommo(id: number | string): string {
  return `https://${KOMMO_SUBDOMINIO}.kommo.com/contacts/detail/${id}`;
}

/**
 * Link do botão: se ligado, passa pelo sistema (/kommo/<cliente>), que abre o
 * lead com a conversa mais recente (onde o chat aparece); senão, a busca pelo celular.
 */
export function linkKommoDoCliente(c: { id?: string; kommo_contato_id?: number | string | null; celular?: string | null }): string | null {
  if (c.id && (c.kommo_contato_id || finalCelular(c.celular))) return `/kommo/${c.id}`;
  if (c.kommo_contato_id) return linkContatoKommo(c.kommo_contato_id);
  return linkBuscaKommo(c.celular);
}

export function linkLeadKommo(id: number | string): string {
  return `https://${KOMMO_SUBDOMINIO}.kommo.com/leads/detail/${id}`;
}

export type ContatoKommoResumo = { id: number; nome: string; telefones: string[]; criado_em?: number };

/**
 * Dos contatos que a busca do Kommo devolveu, fica só com quem tem um
 * telefone que termina nos mesmos 8 dígitos (a busca do Kommo é por texto
 * e pode trazer contatos que só têm esses números em outro campo).
 */
export function contatosComMesmoCelular(contatos: ContatoKommoResumo[], celular: string): ContatoKommoResumo[] {
  const fim = finalCelular(celular);
  if (!fim) return [];
  return contatos.filter((c) => c.telefones.some((t) => soDigitos(t).endsWith(fim)));
}

/** Celular no formato que o Kommo/WhatsApp entende: +55 + DDD + número. */
export function celularParaKommo(celular: string): string {
  const d = soDigitos(celular);
  return d.startsWith("55") && d.length >= 12 ? `+${d}` : `+55${d}`;
}
