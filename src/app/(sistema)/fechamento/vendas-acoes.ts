"use server";

import { hojeManaus } from "@/lib/atendimento";
import { blingConfigurado, blingGet } from "@/lib/bling";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { CODIGO_COTACAO, novoCodigoCotacao, type ClienteCotacao } from "@/lib/cotacao";
import { buscarClientes } from "@/lib/cotacao-pedido";
import { conferirPerda, conferirRetorno, limparCliente, limparDados, totalDaVenda, type DadosVenda, type PedidoRetorno, type Venda } from "@/lib/fechamento-vendas";
import { lerVendas } from "@/lib/fechamento-vendas-servidor";
import { maquinasDoHistorico, primeiraLinha, resumoFicha, type MaquinaHistorico, type OsFicha, type ResumoFicha } from "@/lib/ficha-cliente";
import { linkKommoDoCliente } from "@/lib/kommo";
import { listaExcecao } from "@/lib/orcamento-servidor";
import { VENDEDORES_BLING } from "@/lib/os-para-bling";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { exigirComercial } from "@/lib/usuario";
import { lerFeriados } from "./feriados";

// Etapa 2 da Central de Fechamento: vendas em andamento e ficha do cliente. Grava só nas nossas tabelas. O pedido no
// Bling e o envio pelo Kommo continuam nas ações da Cotação rápida, sempre com prévia e Confirmar.
export type RespostaVenda = { ok: true; venda: Venda } | { ok: false; erro: string };
const falha = (erro: string): RespostaVenda => ({ ok: false, erro });
const FALTA_SQL = "Não consegui guardar. Se o SQL das vendas (fechamento_vendas) ainda não foi rodado, rode e tente de novo.";
const valida = (id: number) => Number.isSafeInteger(id) && id > 0;

async function devolver(id: number): Promise<RespostaVenda> {
  const v = (await lerVendas({ id }))?.[0];
  return v ? { ok: true, venda: v } : falha("Não achei essa venda. Atualize a tela.");
}
const colunas = (d: DadosVenda) => ({
  contato_bling_id: d.cliente?.blingId ?? null, cliente_nome: d.cliente?.nome ?? null, celular: d.cliente?.celular ?? null,
  vendedor: VENDEDORES_BLING.some((v) => v.id === d.vendedor) ? d.vendedor : null, itens: d.itens, total: totalDaVenda(d.itens),
});

/** Abre uma venda, vazia ou com a cotação que estava na tela. O mesmo código volta para a mesma venda. */
export async function novaVenda(dados: Partial<DadosVenda>, codigo?: string): Promise<RespostaVenda> {
  const eu = await exigirComercial();
  const cod = codigo ?? novoCodigoCotacao(new Date());
  if (!CODIGO_COTACAO.test(cod)) return falha("Código da cotação inválido. Recarregue a página.");
  const d = limparDados(dados);
  const { data, error } = await clienteAdmin().from("fechamento_vendas").insert({ codigo: cod, ...colunas(d), criado_por: eu.id, atualizado_por: eu.id }).select("id").single();
  if (!error) return devolver(Number(data.id));
  if (error.code !== "23505") { console.error("[vendas] nova:", error.message); return falha(FALTA_SQL); }
  const ja = (await lerVendas({ codigo: cod }))?.[0];
  if (!ja) return falha("Não consegui guardar. Tente de novo.");
  return ja.situacao === "aberta" ? salvarVenda(ja.id, ja.versao, d) : { ok: true, venda: ja };
}

/** Salva o que mudou. Se outra pessoa salvou antes, não grava por cima. */
export async function salvarVenda(id: number, versao: number, dados: DadosVenda): Promise<RespostaVenda> {
  const eu = await exigirComercial();
  if (!valida(id) || !Number.isSafeInteger(versao)) return falha("Venda inválida.");
  const { data, error } = await clienteAdmin().from("fechamento_vendas")
    .update({ ...colunas(limparDados(dados)), versao: versao + 1, atualizado_por: eu.id, atualizado_em: new Date().toISOString() })
    .eq("id", id).eq("versao", versao).eq("situacao", "aberta").select("id");
  if (error) { console.error("[vendas] salvar:", error.message); return falha("Não consegui salvar. Confira a internet."); }
  return data.length ? devolver(id) : falha("Esta venda mudou em outra tela. Abra de novo para ver como está.");
}

export async function combinarRetorno(id: number, p: PedidoRetorno): Promise<RespostaVenda> {
  const eu = await exigirComercial();
  if (!valida(id)) return falha("Venda inválida.");
  const feriados = await lerFeriados().catch(() => null);
  if (!feriados) return falha("Não consegui conferir os feriados. Tente de novo.");
  const c = conferirRetorno(p, hojeManaus(), new Set(feriados));
  if (!c.ok) return falha(c.erro);
  const v = (await lerVendas({ id }))?.[0];
  if (v?.situacao !== "aberta") return falha("Esta venda não está mais aberta. Atualize a tela.");
  const { error } = await clienteAdmin().from("fechamento_vendas_contatos").insert({ venda_id: id, segura: c.segura, obs: c.obs, volta_em: c.dia, feito_por: eu.id });
  return error ? falha("Não consegui registrar. Tente de novo.") : devolver(id);
}

export async function perderVenda(id: number, motivo: string, detalhe: string): Promise<RespostaVenda> {
  const eu = await exigirComercial();
  const c = conferirPerda(motivo, detalhe);
  if (!valida(id)) return falha("Venda inválida.");
  if (!c.ok) return falha(c.erro);
  const { data, error } = await clienteAdmin().from("fechamento_vendas")
    .update({ situacao: "perdida", motivo_perda: c.motivo, detalhe_perda: c.detalhe, atualizado_por: eu.id, atualizado_em: new Date().toISOString() }).eq("id", id).eq("situacao", "aberta").select("id");
  if (error) return falha("Não consegui registrar. Tente de novo.");
  return data.length ? devolver(id) : falha("Esta venda não está mais aberta. Atualize a tela.");
}
export async function reabrirVenda(id: number): Promise<RespostaVenda> {
  const eu = await exigirComercial();
  if (!valida(id)) return falha("Venda inválida.");
  const { data, error } = await clienteAdmin().from("fechamento_vendas")
    .update({ situacao: "aberta", motivo_perda: null, detalhe_perda: null, atualizado_por: eu.id, atualizado_em: new Date().toISOString() }).eq("id", id).eq("situacao", "perdida").select("id");
  return error || !data.length ? falha("Não consegui reabrir. Atualize a tela.") : devolver(id);
}
export async function abrirVenda(id: number): Promise<RespostaVenda> {
  await exigirComercial();
  return valida(id) ? devolver(id) : falha("Venda inválida.");
}

/** Cliente de uma OS, já como cliente da venda (vender junto com o conserto). */
export async function clienteDaOs(blingId: number): Promise<ClienteCotacao | null> {
  await exigirComercial();
  if (!valida(blingId)) return null;
  const { data } = await clienteAdmin().from("os_bling").select("contato_bling_id, clientes(nome, celular)").eq("bling_id", blingId).maybeSingle();
  const c = data?.clientes as unknown as { nome: string; celular: string } | null;
  return limparCliente({ blingId: Number(data?.contato_bling_id), nome: c?.nome, celular: c?.celular });
}

export type ClienteAchado = { id: string | null; nome: string; celular: string; blingId: number | null };
/** Primeiro o nosso cadastro; o Bling (só leitura) quando pedem. */
export async function acharClientes(termo: string, noBling: boolean): Promise<{ clientes: ClienteAchado[]; aviso?: string }> {
  await exigirComercial();
  const t = String(termo ?? "").trim().slice(0, 80);
  if (t.length < 3) return { clientes: [] };
  const supabase = await clienteDaSessao();
  if (!noBling) {
    const { data, error } = await supabase.rpc("buscar_clientes", { p_termo: t });
    if (error) return { clientes: [], aviso: "Não consegui procurar agora." };
    return { clientes: ((data ?? []) as { id: string; nome: string; celular: string }[]).slice(0, 8).map((c) => ({ id: c.id, nome: c.nome, celular: c.celular, blingId: null })) };
  }
  if (!blingConfigurado()) return { clientes: [], aviso: "Bling não configurado." };
  try {
    const l = (await buscarClientes(t)).slice(0, 12);
    const { data } = l.length ? await supabase.from("clientes").select("id, bling_contato_id").in("bling_contato_id", l.map((c) => c.blingId)) : { data: [] };
    const nossos = new Map((data ?? []).map((c) => [Number(c.bling_contato_id), String(c.id)]));
    return { clientes: l.map((c) => ({ id: nossos.get(c.blingId) ?? null, nome: c.nome, celular: c.celular, blingId: c.blingId })) };
  } catch (e) { return { clientes: [], aviso: mensagemErroBling(e) }; }
}

export type Compra = { id: number; numero: string; data: string; total: number };
export type FichaAberta =
  | { ok: true; id: string; cliente: ClienteCotacao | null; nome: string; celular: string; documento: boolean; kommo: string | null; semWhats: boolean; resumo: ResumoFicha; maquinas: MaquinaHistorico[]; consertos: { numero: string; data: string | null; maquina: string; situacao: string; total: number | null }[] }
  | { ok: false; erro: string };
/** O que o cliente já fez na loja, pelas OS que temos. As compras vêm à parte, porque são lidas no Bling. */
export async function abrirFicha(id: string): Promise<FichaAberta> {
  await exigirComercial();
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return { ok: false, erro: "Cliente inválido." };
  const supabase = await clienteDaSessao();
  const [{ data: c }, { data: os, error }, excecao] = await Promise.all([
    supabase.from("clientes").select("id, nome, celular, documento, bling_contato_id, kommo_contato_id").eq("id", id).maybeSingle(),
    supabase.from("os_bling").select("bling_id, numero, data, data_conclusao, situacao_nome, equipamento, numero_serie, problema, servicos, pecas, total").eq("cliente_id", id).order("data", { ascending: false }).limit(300),
    listaExcecao(),
  ]);
  if (!c || error) return { ok: false, erro: "Não consegui abrir o cliente. Tente de novo." };
  const lista = (os ?? []) as unknown as OsFicha[];
  return {
    ok: true, id: c.id, nome: c.nome, celular: c.celular, documento: Boolean(c.documento), cliente: limparCliente({ blingId: Number(c.bling_contato_id), nome: c.nome, celular: c.celular }),
    kommo: linkKommoDoCliente(c), semWhats: excecao.has(Number(c.bling_contato_id)), resumo: resumoFicha(lista), maquinas: maquinasDoHistorico(lista).slice(0, 8),
    consertos: lista.slice(0, 6).map((o) => ({ numero: o.numero, data: o.data, maquina: primeiraLinha(o.equipamento), situacao: o.situacao_nome ?? "", total: o.total == null ? null : Number(o.total) })),
  };
}
/** Últimos pedidos de venda do cliente, lidos no Bling (só leitura). */
export async function comprasDoCliente(blingId: number): Promise<{ compras: Compra[]; aviso?: string }> {
  await exigirComercial();
  if (!valida(blingId)) return { compras: [] };
  if (!blingConfigurado()) return { compras: [], aviso: "Bling não configurado." };
  try {
    const r = await blingGet<{ data?: { id: number; numero?: number | string; data?: string; total?: number }[] }>("/pedidos/vendas", { idContato: blingId, limite: 100, pagina: 1 });
    return { compras: (r.data ?? []).map((p) => ({ id: p.id, numero: String(p.numero ?? ""), data: String(p.data ?? "").slice(0, 10), total: Number(p.total ?? 0) })).sort((a, b) => b.data.localeCompare(a.data)).slice(0, 6) };
  } catch (e) { return { compras: [], aviso: mensagemErroBling(e) }; }
}
