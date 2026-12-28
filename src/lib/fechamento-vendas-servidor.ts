import "server-only";
import type { ItemCotacao } from "@/lib/cotacao";
import type { ContatoVenda, Venda } from "@/lib/fechamento-vendas";
import { diaManaus } from "@/lib/painel";
import { clienteAdmin } from "@/lib/supabase/admin";

const COLUNAS = "id, codigo, contato_bling_id, cliente_nome, celular, vendedor, itens, total, situacao, motivo_perda, detalhe_perda, pedido_bling_id, pedido_numero, versao, criado_por, criado_em, atualizado_em";
type Linha = {
  id: number; codigo: string; contato_bling_id: number | null; cliente_nome: string | null; celular: string | null; vendedor: number | null; itens: ItemCotacao[]; total: number | string;
  situacao: Venda["situacao"]; motivo_perda: string | null; detalhe_perda: string | null; pedido_bling_id: number | null; pedido_numero: string | null; versao: number; criado_por: string; criado_em: string; atualizado_em: string;
};
/** Todas as abertas, ou uma só em qualquer situação. null = falta rodar o SQL (ou não deu para ler). */
export async function lerVendas(so?: { id: number } | { codigo: string }): Promise<Venda[] | null> {
  const admin = clienteAdmin(), q = admin.from("fechamento_vendas").select(COLUNAS);
  const { data, error } = await (so ? ("id" in so ? q.eq("id", so.id) : q.eq("codigo", so.codigo)) : q.eq("situacao", "aberta").order("id", { ascending: false }).limit(300));
  if (error) { console.error("[vendas] ler:", error.message); return null; }
  const linhas = (data ?? []) as Linha[];
  if (!linhas.length) return [];
  const contatos: { id: number; venda_id: number; segura: string | null; obs: string | null; volta_em: string; feito_por: string; feito_em: string }[] = [];
  for (let i = 0; i < linhas.length; i += 50) {
    const r = await admin.from("fechamento_vendas_contatos").select("id, venda_id, segura, obs, volta_em, feito_por, feito_em").in("venda_id", linhas.slice(i, i + 50).map((l) => l.id)).order("id", { ascending: false });
    if (r.error) { console.error("[vendas] contatos:", r.error.message); return null; }
    contatos.push(...(r.data ?? []));
  }
  const { data: pessoas } = await admin.from("usuarios").select("id, nome").in("id", [...new Set([...linhas.map((l) => l.criado_por), ...contatos.map((c) => c.feito_por)])]);
  const nome = (id: string) => pessoas?.find((p) => p.id === id)?.nome ?? "Usuário";
  return linhas.map((l) => ({
    id: Number(l.id), codigo: l.codigo, versao: l.versao, vendedor: l.vendedor == null ? null : Number(l.vendedor), itens: l.itens, total: Number(l.total),
    cliente: l.contato_bling_id == null ? null : { blingId: Number(l.contato_bling_id), nome: l.cliente_nome ?? "", celular: l.celular ?? "" },
    situacao: l.situacao, motivoPerda: l.motivo_perda, detalhePerda: l.detalhe_perda, pedido: l.pedido_bling_id == null ? null : { id: Number(l.pedido_bling_id), numero: l.pedido_numero ?? "" },
    por: l.criado_por, quem: nome(l.criado_por), criada: diaManaus(l.criado_em), atualizada: diaManaus(l.atualizado_em),
    contatos: contatos.filter((c) => Number(c.venda_id) === Number(l.id)).map((c): ContatoVenda => ({ id: Number(c.id), segura: c.segura, obs: c.obs, volta: c.volta_em, quem: nome(c.feito_por), quando: diaManaus(c.feito_em) })),
  }));
}

/** Pedido que já nasceu desta venda (não deixa gravar outro). Sem o SQL, null. */
export async function pedidoDaVenda(codigo: string): Promise<{ id: number; numero: string } | null> {
  const { data } = await clienteAdmin().from("fechamento_vendas").select("pedido_bling_id, pedido_numero").eq("codigo", codigo).maybeSingle();
  return data?.pedido_bling_id ? { id: Number(data.pedido_bling_id), numero: String(data.pedido_numero ?? "") } : null;
}
/** O pedido foi gravado no Bling: a venda guardada com esse código fecha. Falhar aqui não desfaz o pedido. */
export async function fecharVendaComPedido(codigo: string, pedido: { id: number; numero: string }, usuario: string): Promise<void> {
  const { error } = await clienteAdmin().from("fechamento_vendas")
    .update({ situacao: "fechada", motivo_perda: null, detalhe_perda: null, pedido_bling_id: pedido.id, pedido_numero: pedido.numero, atualizado_por: usuario, atualizado_em: new Date().toISOString() }).eq("codigo", codigo);
  if (error) console.error("[vendas] fechar com o pedido:", error.message);
}
