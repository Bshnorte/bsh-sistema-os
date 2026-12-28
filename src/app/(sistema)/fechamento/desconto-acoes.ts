"use server";

import { conferirBrinde, type PedidoCombinado } from "@/lib/desconto";
import { combinar, mesaDeDesconto, type MesaDeDesconto } from "@/lib/desconto-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirComercial, exigirGestor } from "@/lib/usuario";

type Resposta = { ok: true } | { ok: false; erro: string };
const valida = (id: number) => Number.isSafeInteger(id) && id > 0;
const FALHOU: Resposta = { ok: false, erro: "Não consegui salvar. Tente de novo." };

/** Valores, custo e brindes da OS, lidos na hora. Só gestor e vendedor: tem custo. */
export async function abrirDesconto(blingId: number): Promise<MesaDeDesconto> {
  await exigirComercial();
  return valida(blingId) ? mesaDeDesconto(blingId) : { ok: false, erro: "OS inválida." };
}
export async function salvarCombinado(blingId: number, p: PedidoCombinado): Promise<Resposta> {
  const eu = await exigirComercial();
  return valida(blingId) ? combinar(blingId, p ?? ({} as PedidoCombinado), eu.id) : { ok: false, erro: "OS inválida." };
}
/** A linha fica guardada como desfeita. */
export async function tirarCombinado(id: number): Promise<Resposta> {
  const eu = await exigirComercial();
  if (!valida(id)) return FALHOU;
  const { error } = await clienteAdmin().from("fechamento_combinados").update({ desfeito_em: new Date().toISOString(), desfeito_por: eu.id }).eq("id", id).is("desfeito_em", null);
  return error ? FALHOU : { ok: true };
}
export async function porBrinde(b: { nome: string; custo: number | null; venda: number | null }): Promise<Resposta> {
  const eu = await exigirGestor(), c = conferirBrinde(b);
  if (!c.ok) return c;
  const { error } = await clienteAdmin().from("fechamento_brindes").insert({ ...c.brinde, posto_por: eu.id });
  return error ? FALHOU : { ok: true };
}
/** O que já foi combinado com este brinde continua valendo. */
export async function tirarBrinde(id: number): Promise<Resposta> {
  const eu = await exigirGestor();
  if (!valida(id)) return FALHOU;
  const { error } = await clienteAdmin().from("fechamento_brindes").update({ tirado_em: new Date().toISOString(), tirado_por: eu.id }).eq("id", id).is("tirado_em", null);
  return error ? FALHOU : { ok: true };
}
