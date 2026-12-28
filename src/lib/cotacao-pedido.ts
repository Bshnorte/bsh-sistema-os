import "server-only";
import { blingEscrever, blingGet, ErroBling } from "@/lib/bling";
import { buscarContatosBling } from "@/lib/bling-leitura";
import { diaDoCodigo } from "@/lib/fechamento-vendas";
import { celularValido, type ClienteCotacao, type CorpoPedidoVenda } from "@/lib/cotacao";

// Escritas da cotação rápida no Bling (Marcus, 22/12/2026): cadastro rápido de cliente e
// pedido de venda. Sempre por clique de Confirmar. Nunca apaga nada.

type Lista<T> = { data?: T[] };
type ContatoApi = { id: number; nome?: string; fantasia?: string; celular?: string; telefone?: string; situacao?: string };
const conv = (c: ContatoApi): ClienteCotacao => ({ blingId: c.id, nome: (c.nome || c.fantasia || "").trim(), celular: (c.celular || c.telefone || "").replace(/\D/g, "") });

export async function buscarClientes(termo: string): Promise<ClienteCotacao[]> {
  const l = await buscarContatosBling(termo);
  return l.map((c) => ({ blingId: c.bling_id, nome: (c.nome || c.fantasia).trim(), celular: (c.celular || c.telefone || "").replace(/\D/g, "") }));
}

/**
 * Cadastro rápido (nome + celular). Antes de criar, procura no Bling pelo celular: achou um,
 * usa; achou vários, devolve para escolher (não cria duplicado).
 */
export async function cadastrarRapido(nome: string, celularDigitado: string): Promise<{ cliente?: ClienteCotacao; achados?: ClienteCotacao[]; aviso?: string }> {
  const n = nome.trim().replace(/\s+/g, " ").toUpperCase();
  const cel = celularValido(celularDigitado);
  if (n.length < 3) return { aviso: "Escreva o nome do cliente." };
  if (!cel) return { aviso: "Celular com DDD (10 ou 11 números)." };
  const ja = ((await blingGet<Lista<ContatoApi>>("/contatos", { telefone: cel, limite: 20, pagina: 1 })).data ?? []).filter((c) => c.situacao !== "E");
  if (ja.length === 1) return { cliente: conv(ja[0]), aviso: "Esse celular já tinha cadastro no Bling: usei o cadastro existente." };
  if (ja.length > 1) return { achados: ja.map(conv), aviso: "Esse celular tem mais de um cadastro no Bling: escolha um." };
  try {
    const r = await blingEscrever<{ data?: { id?: number } }>("POST", "/contatos", { nome: n, tipo: "F", situacao: "A", celular: cel });
    const id = Number(r.json?.data?.id);
    if (!id) return { aviso: "O Bling não devolveu o número do cadastro. Procure o cliente pelo celular antes de tentar de novo." };
    return { cliente: { blingId: id, nome: n, celular: cel } };
  } catch (e) {
    if (e instanceof ErroBling && e.codigo === "SEM_PERMISSAO") return { aviso: "O Bling não deixou cadastrar: falta a permissão de contatos no aplicativo do sistema." };
    if (e instanceof ErroBling && e.codigo === "INCERTO") return { aviso: "A ligação caiu ao cadastrar. Procure o cliente pelo celular antes de tentar de novo (pode ter sido gravado)." };
    throw e;
  }
}

type PedidoApi = { id: number; numero?: number | string; observacoesInternas?: string };

/** Pedido desta cotação já gravado para o contato, desde o dia em que ela nasceu (procura o código nas observações internas). */
export async function pedidoDaCotacao(contatoId: number, codigo: string, data: string): Promise<{ id: number; numero: string } | null> {
  const lista = (await blingGet<Lista<PedidoApi>>("/pedidos/vendas", { idContato: contatoId, dataInicial: diaDoCodigo(codigo) ?? data, dataFinal: data, limite: 100, pagina: 1 })).data ?? [];
  for (const p of lista.slice(0, 15)) {
    const d = (await blingGet<{ data?: PedidoApi }>(`/pedidos/vendas/${p.id}`)).data;
    if ((d?.observacoesInternas ?? "").includes(codigo)) return { id: p.id, numero: String(d?.numero ?? p.numero ?? "") };
  }
  return null;
}

export type ResultadoPedido = { ok: true; id: number; numero: string; jaExistia: boolean } | { ok: false; erro: string; incerto?: boolean };

/** Grava o pedido de venda. Se esta cotação já virou pedido, devolve o que existe (sem duplicar). */
export async function gravarPedido(corpo: CorpoPedidoVenda, codigo: string): Promise<ResultadoPedido> {
  const antes = await pedidoDaCotacao(corpo.contato.id, codigo, corpo.data);
  if (antes) return { ok: true, ...antes, jaExistia: true };
  try {
    const r = await blingEscrever<{ data?: { id?: number; numero?: number | string } }>("POST", "/pedidos/vendas", corpo);
    const id = Number(r.json?.data?.id);
    if (!id) return { ok: false, erro: "O Bling não devolveu o número do pedido. Toque Confirmar de novo: o sistema procura antes de gravar outro.", incerto: true };
    let numero = String(r.json?.data?.numero ?? "");
    if (!numero) numero = String((await blingGet<{ data?: PedidoApi }>(`/pedidos/vendas/${id}`).catch(() => ({ data: undefined }))).data?.numero ?? "");
    return { ok: true, id, numero, jaExistia: false };
  } catch (e) {
    if (e instanceof ErroBling && e.codigo === "SEM_PERMISSAO") return { ok: false, erro: "O Bling recusou: o aplicativo do sistema não tem permissão de Pedidos de Venda. O gestor libera o escopo e reconecta no Diagnóstico. Nada foi gravado." };
    if (e instanceof ErroBling && e.codigo === "INCERTO") return { ok: false, erro: `${e.message} Tocar Confirmar de novo procura o pedido antes de gravar outro.`, incerto: true };
    if (e instanceof ErroBling) return { ok: false, erro: e.message };
    throw e;
  }
}
