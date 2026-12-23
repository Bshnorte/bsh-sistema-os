import "server-only";
import { buscarContatosKommo, conversasDosContatos, criarContatoKommo, KOMMO_API } from "@/lib/kommo-api";
import { finalCelular } from "@/lib/kommo";
import type { PedidoKommo } from "@/lib/kommo-envio-nucleo";

// Pedaço 0 do envio de mensagens pelo Kommo sem o Make: o ENSAIO (autorizado por Marcus em
// 20/12/2026, "pode sim"). Só o gestor, só a OS do cliente TESTE BSH, só para o contato do
// Kommo de Marcus. Na virada das boas-vindas (entrada-envio.ts), só ELAS saem para clientes reais;
// ensaio e Cotação rápida continuam travados nos celulares de teste.

/** Contato "Marcus" no Kommo. A OS do ensaio tem de ser de um cliente "TESTE BSH" no Bling
 *  com o MESMO celular deste contato (não há ID fixo no Bling: a OS 95066 usou o 18597773706). */
export const CONTATO_KOMMO_ENSAIO = 24962;

const ESPERA_MS = 10_000;

/** Fala com o Kommo sem lançar erro por status: devolve status, JSON e texto (para mostrar o motivo). */
export const pedidoKommo: PedidoKommo = async (caminho, init) => {
  const token = process.env.KOMMO_TOKEN;
  if (!token) throw new Error("KOMMO_TOKEN não configurado.");
  const r = await fetch(`${KOMMO_API}${caminho}`, {
    method: init?.method ?? "GET",
    body: init?.body,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(ESPERA_MS),
  });
  const texto = r.status === 204 ? "" : await r.text();
  let json: unknown = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = null; }
  return { status: r.status, json, texto };
};

/** Celulares (8 dígitos finais) do contato do Kommo do ensaio. */
export async function finaisDoContatoEnsaio(): Promise<string[]> {
  const r = await pedidoKommo(`/api/v4/contacts/${CONTATO_KOMMO_ENSAIO}`);
  if (r.status !== 200) throw new Error(`Não consegui ler o contato do ensaio no Kommo (HTTP ${r.status}).`);
  const c = r.json as { custom_fields_values?: { field_code?: string | null; values?: { value?: unknown }[] }[] | null };
  return (c.custom_fields_values ?? [])
    .filter((f) => f.field_code === "PHONE")
    .flatMap((f) => (f.values ?? []).map((v) => String(v.value ?? "").replace(/\D/g, "").slice(-8)))
    .filter((d) => d.length === 8);
}

/**
 * Fase de testes (Marcus, 21/12/2026): além do celular dele (contato do ensaio), só o celular
 * da loja (92 98273-3819) pode receber. Vale para quem não pede "clientesReais" (Cotação rápida).
 */
export const FINAIS_LIBERADOS_TESTE = ["82733819"];

export type ContatoParaEnvio = { contatoId: number | null; detalhe: string; motivo: string | null };

/**
 * Acha o contato do Kommo para onde vão as mensagens: pelo celular (8 dígitos finais).
 * Nenhum = cria; um = usa; vários = o que tem a conversa mais recente (é para ele que o
 * salesbot escreve); vários sem conversa = não adivinha (vermelho).
 * Sem clientesReais, só os celulares de teste passam (o padrão é travado).
 */
export async function contatoParaEnvio(celular: string, nome: string, opcoes: { clientesReais?: boolean } = {}): Promise<ContatoParaEnvio> {
  const fim = finalCelular(celular);
  if (!fim) return { contatoId: null, detalhe: "", motivo: "Sem celular válido no cadastro nem na pessoa de contato." };
  const liberado = opcoes.clientesReais || [...(await finaisDoContatoEnsaio()), ...FINAIS_LIBERADOS_TESTE].includes(fim);
  if (!liberado) return { contatoId: null, detalhe: "", motivo: `Fase de testes: o celular ${celular} não está liberado (só o seu e o da loja). Nada foi enviado.` };
  const achados = await buscarContatosKommo(celular);
  if (achados.length === 0) {
    const id = await criarContatoKommo(nome || `Cliente ${fim}`, celular);
    return { contatoId: id, detalhe: `contato novo no Kommo (${id})`, motivo: null };
  }
  if (achados.length === 1) return { contatoId: achados[0].id, detalhe: `contato ${achados[0].nome}`, motivo: null };
  const conversa = (await conversasDosContatos(achados.map((c) => c.id))).find((c) => c.contact_id);
  const escolhido = achados.find((c) => c.id === conversa?.contact_id);
  if (!escolhido) return { contatoId: null, detalhe: "", motivo: `Há ${achados.length} contatos no Kommo com o celular ${celular} e nenhum tem conversa: junte-os no Kommo e use Reenviar.` };
  return { contatoId: escolhido.id, detalhe: `contato ${escolhido.nome} (conversa mais recente entre ${achados.length} com este celular)`, motivo: null };
}
