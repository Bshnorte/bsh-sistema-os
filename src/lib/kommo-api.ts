import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { celularParaKommo, contatosComMesmoCelular, finalCelular, KOMMO_SUBDOMINIO, type ContatoKommoResumo } from "@/lib/kommo";
import { soDigitos } from "@/lib/formatos";

// Integração PRÓPRIA do Sistema de OS com o Kommo (separada do Make).
// O token fica só na Vercel (KOMMO_TOKEN) e nunca sai do servidor.
//
// O que este arquivo faz no Kommo: PROCURA contato pelo celular e, quando
// pedido no cadastro, CRIA o contato (nome e celular). Não cria lead, não
// mexe em funil, não roda salesbot e NUNCA envia mensagem ao cliente
// (decisão do gestor, 09/12/2026: mensagens continuam só pelo Make).

const SIMULADO = process.env.KOMMO_API_SIMULADO_LOCAL ?? "";
const KOMMO_API = /^http:\/\/127\.0\.0\.1:\d+$/.test(SIMULADO) ? SIMULADO : `https://${KOMMO_SUBDOMINIO}.kommo.com`;
const ESPERA_MS = 6000;

export function kommoConfigurado(): boolean {
  return Boolean(process.env.KOMMO_TOKEN);
}

async function kommo(caminho: string, init?: RequestInit): Promise<Response> {
  const token = process.env.KOMMO_TOKEN;
  if (!token) throw new Error("KOMMO_TOKEN não configurado.");
  const r = await fetch(`${KOMMO_API}${caminho}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(ESPERA_MS),
  });
  if (r.status === 204) return r;
  if (!r.ok) throw new Error(`Kommo respondeu ${r.status}`);
  return r;
}

type ContatoApi = {
  id: number;
  name?: string | null;
  custom_fields_values?: { field_code?: string | null; values?: { value?: unknown }[] }[] | null;
};

function resumir(c: ContatoApi): ContatoKommoResumo {
  const telefones = (c.custom_fields_values ?? [])
    .filter((f) => f.field_code === "PHONE")
    .flatMap((f) => (f.values ?? []).map((v) => String(v.value ?? "")));
  return { id: c.id, nome: (c.name ?? "").trim() || `Contato ${c.id}`, telefones };
}

/** Contatos do Kommo cujo telefone termina nos mesmos 8 dígitos do celular. */
export async function buscarContatosKommo(celular: string): Promise<ContatoKommoResumo[]> {
  const fim = finalCelular(celular);
  if (!fim) return [];
  const r = await kommo(`/api/v4/contacts?query=${fim}&limit=50`);
  if (r.status === 204) return [];
  const json = (await r.json()) as { _embedded?: { contacts?: ContatoApi[] } };
  return contatosComMesmoCelular((json._embedded?.contacts ?? []).map(resumir), celular);
}

/** Cria o contato no Kommo só com nome e celular. Devolve o ID. */
export async function criarContatoKommo(nome: string, celular: string): Promise<number> {
  const r = await kommo("/api/v4/contacts", {
    method: "POST",
    body: JSON.stringify([
      {
        name: nome,
        custom_fields_values: [{ field_code: "PHONE", values: [{ value: celularParaKommo(celular), enum_code: "MOB" }] }],
      },
    ]),
  });
  const json = (await r.json()) as { _embedded?: { contacts?: { id: number }[] } };
  const id = json._embedded?.contacts?.[0]?.id;
  if (!id) throw new Error("Kommo não devolveu o ID do contato criado.");
  return id;
}

export type ClienteParaKommo = {
  id: string;
  nome: string;
  celular: string | null;
  kommo_contato_id?: number | null;
  kommo_situacao?: string | null;
  kommo_celular?: string | null;
  kommo_verificado_em?: string | null;
};

/** Precisa procurar de novo? (nunca procurou, mudou o celular, ou falhou/não achou há mais de 1 dia) */
export function precisaVerificarKommo(c: ClienteParaKommo): boolean {
  if (!kommoConfigurado() || !finalCelular(c.celular)) return false;
  if (!c.kommo_situacao) return true;
  if (soDigitos(c.kommo_celular) !== soDigitos(c.celular)) return true;
  if (c.kommo_situacao === "ligado" || c.kommo_situacao === "varios") return false;
  const quando = c.kommo_verificado_em ? Date.parse(c.kommo_verificado_em) : 0;
  return Date.now() - quando > 24 * 60 * 60 * 1000;
}

/**
 * Liga o cliente ao contato do Kommo pelo celular.
 * - 1 contato com o mesmo celular: liga.
 * - mais de 1: guarda as opções para o atendente escolher na ficha.
 * - nenhum: cria o contato se podeCriar (cadastro/mudança de celular);
 *   senão só registra "não achado" (ficha de cliente antigo).
 * Nunca lança erro para quem chamou: falha vira situação "erro".
 */
export async function vincularClienteKommo(
  supabase: SupabaseClient,
  c: ClienteParaKommo,
  { podeCriar }: { podeCriar: boolean },
): Promise<void> {
  if (!kommoConfigurado() || !c.celular || !finalCelular(c.celular)) return;
  const gravar = (kommoId: number | null, situacao: string, opcoes: unknown = null) =>
    supabase.rpc("gravar_vinculo_kommo", {
      p_cliente: c.id,
      p_kommo_id: kommoId,
      p_situacao: situacao,
      p_opcoes: opcoes,
      p_celular: soDigitos(c.celular),
    });
  try {
    const achados = await buscarContatosKommo(c.celular);
    if (achados.length === 1) {
      await gravar(achados[0].id, "ligado");
    } else if (achados.length > 1) {
      await gravar(null, "varios", achados.slice(0, 10).map(({ id, nome }) => ({ id, nome })));
    } else if (podeCriar) {
      const id = await criarContatoKommo(c.nome, c.celular);
      await gravar(id, "ligado");
    } else {
      await gravar(null, "nao_achado");
    }
  } catch (e) {
    console.error("Kommo: falha ao ligar cliente", c.id, e instanceof Error ? e.message : e);
    await gravar(null, "erro");
  }
}
