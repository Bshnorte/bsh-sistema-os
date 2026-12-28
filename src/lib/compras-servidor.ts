import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { grupoDoItem, lerFrete, marcaDaPeca, marcarInicial, montarLinhas, respostaAnterior, type Cotacao, type Divergencia, type ItemCompra, type Linha, type Regra } from "@/lib/compras";
import { diaDe, minutoManaus } from "@/lib/oficina";
import type { Admin, Oficina } from "@/lib/oficina-servidor";

// Lotes de compra do PCP no banco. Quem chama já conferiu o perfil (gestor ou PCP; aprovar, só gestor).

export type SitLote = "cotando" | "marcus" | "comprado" | "fim";
export type Lote = { id: number; situacao: SitLote; urgente: boolean; motivo: string | null; fretes: Record<string, number>; linhas: Linha[]; itens: ItemCompra[] };
export type Fornecedor = { nome: string; contato: string | null; canal: string };

const ATIVAS = ["cotando", "marcus", "comprada", "chegou"];

export function regraDeCompra(of: Oficina, frete?: number): Regra {
  return { os: new Map(of.entrada.os.map((o) => [o.id, o])), cal: of.entrada.cal, agora: of.entrada.agora, regras: of.entrada.regras, frete };
}
/** A regra com o valor real das buscas deste lote. */
export const regraDoLote = (r: Regra, l: Pick<Lote, "fretes">): Regra => ({ ...r, fretes: l.fretes });
const lerFretes = (v: unknown): Record<string, number> => Object.fromEntries(Object.entries((v ?? {}) as Record<string, unknown>).filter(([, x]) => typeof x === "number" && x >= 0) as [string, number][]);
/** Custo de cada busca de peça, que o gestor ajusta na Gerência. */
export async function freteDaLoja(): Promise<number> {
  const { data } = await clienteAdmin().from("parametros_loja").select("valor").eq("chave", "compras").maybeSingle();
  return lerFrete(data?.valor);
}

/** Lotes abertos e os que terminaram nos últimos 3 dias (ou só o lote pedido). */
export async function carregarLotes(so?: number): Promise<Lote[]> {
  const admin = clienteAdmin();
  const base = admin.from("compras_lotes").select("*");
  const { data: lotes, error } = await (so ? base.eq("id", so) : base.or(`situacao.neq.fim,decidido_em.gte.${new Date(Date.now() - 3 * 86400000).toISOString()}`).order("id").limit(60));
  if (error) throw new Error(error.message);
  const ids = (lotes ?? []).map((l) => Number(l.id));
  if (!ids.length) return [];
  const [it, co, re] = await Promise.all([
    admin.from("compras_itens").select("*, os_bling(numero)").in("lote_id", ids).in("situacao", ATIVAS).order("id").limit(2000),
    admin.from("compras_cotacoes").select("*").in("lote_id", ids).limit(5000),
    admin.from("compras_respostas").select("lote_id, grupo, fornecedor, nao_tem, preco, por").in("lote_id", ids).order("id", { ascending: false }).limit(5000),
  ]);
  // Só informa o preço de antes: sem ela a compra segue.
  if (re.error) console.error("compras respostas", re.error.message);
  if (it.error || co.error) throw new Error((it.error ?? co.error)!.message);
  const doadoras = [...new Set((it.data ?? []).map((i) => i.hunter_os).filter(Boolean))].map(Number);
  const { data: nums } = doadoras.length ? await admin.from("os_bling").select("bling_id, numero").in("bling_id", doadoras) : { data: [] };
  const numero = new Map((nums ?? []).map((n) => [Number(n.bling_id), String(n.numero)]));
  return (lotes ?? []).map((l) => {
    const id = Number(l.id);
    const itens = (it.data ?? []).filter((i) => Number(i.lote_id) === id).map((i): ItemCompra => ({
      id: Number(i.id), os: i.bling_id == null ? null : Number(i.bling_id), n: (i.os_bling as { numero?: string } | null)?.numero ?? null, chave: i.chave, codigo: i.codigo,
      nome: i.nome, marca: marcaDaPeca(i.nome, i.marca), qtd: Number(i.qtd), usado: i.codigo_usado, situacao: i.situacao, fornecedor: i.fornecedor, preco: i.preco == null ? null : Number(i.preco),
      prazo: i.prazo, hunterOs: i.hunter_os == null ? null : Number(i.hunter_os), hunterN: numero.get(Number(i.hunter_os)) ?? null, hunterConferida: Boolean(i.hunter_conferida_em), clienteAceitou: Boolean(i.cliente_aceitou_em), origem: i.origem, decididoEm: i.decidido_em ?? null, pedidoEm: i.pedido_em ?? null, recusadaEm: i.recusada_em ?? null,
    }));
    const guardadas = (re.data ?? []).filter((x) => Number(x.lote_id) === id).map((x) => ({ grupo: String(x.grupo), fornecedor: String(x.fornecedor), naoTem: Boolean(x.nao_tem), preco: x.preco == null ? null : Number(x.preco), por: x.por as string | null }));
    const m = new Map<string, Cotacao[]>();
    for (const c of (co.data ?? []).filter((x) => Number(x.lote_id) === id)) {
      m.set(c.grupo, [...(m.get(c.grupo) ?? []), {
        fornecedor: c.fornecedor, marcado: c.marcado, escolhido: c.escolhido, qtdPedida: c.qtd_pedida == null ? null : Number(c.qtd_pedida), enviado: Boolean(c.enviado_em),
        respondido: Boolean(c.respondido_em), naoTem: c.nao_tem, preco: c.preco == null ? null : Number(c.preco), qtdTem: c.qtd_tem == null ? null : Number(c.qtd_tem), prazo: c.prazo, enviadoEm: c.enviado_em ?? null, antes: respostaAnterior(guardadas, c.grupo, c.fornecedor),
        // Resposta guardada sem pessoa = foi o sistema, pela planilha.
        daPlanilha: c.respondido_em && c.fornecedor === "Makita" && guardadas.find((x) => x.grupo === c.grupo && x.fornecedor === "Makita")?.por === null ? c.respondido_em : null,
      }]);
    }
    return { id, situacao: l.situacao as SitLote, urgente: l.urgente, motivo: l.motivo ?? null, fretes: lerFretes(l.fretes), itens, linhas: montarLinhas(itens, m) };
  });
}

export async function criarLote(admin: Admin, por: string | null, urgente = false): Promise<number> {
  const { data, error } = await admin.from("compras_lotes").insert({ urgente, criado_por: por }).select("id").single();
  if (error) throw new Error(error.message);
  return Number(data.id);
}
/** O lote normal que ainda recebe peça (o mais novo depois de `depoisDe`), ou um novo. */
export async function loteQueRecebe(admin: Admin, por: string | null, depoisDe = 0): Promise<number> {
  const { data } = await admin.from("compras_lotes").select("id").eq("situacao", "cotando").eq("urgente", false).gt("id", depoisDe).order("id").limit(1).maybeSingle();
  return data ? Number(data.id) : criarLote(admin, por);
}

export type NovoItem = { bling_id: number | null; chave: string; codigo: string; nome: string; marca: string; qtd: number; origem?: "pcp" | "ia" };
/** Põe peças no lote e já marca os fornecedores da regra. Peça que está em outro lote é pulada. */
export async function porNoLote(admin: Admin, lote: number, novos: NovoItem[]): Promise<number> {
  let n = 0;
  for (const i of novos) {
    const { error } = await admin.from("compras_itens").insert({ lote_id: lote, ...i, codigo: i.codigo || i.nome });
    if (!error) n++;
    else if (error.code !== "23505") throw new Error(error.message);
  }
  if (n) await marcarFaltantes(admin, lote);
  return n;
}
/** Linhas do lote que ainda não têm nenhum fornecedor marcado recebem a marcação da regra. */
export async function marcarFaltantes(admin: Admin, lote: number): Promise<void> {
  const [l] = await carregarLotes(lote);
  const linhas = (l?.linhas ?? []).filter((x) => !x.cotacoes.length)
    .flatMap((x) => marcarInicial(x).map((f) => ({ lote_id: lote, grupo: x.grupo, fornecedor: f, marcado: true })));
  if (linhas.length) {
    const { error } = await admin.from("compras_cotacoes").upsert(linhas, { onConflict: "lote_id,grupo,fornecedor", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
}

/**
 * Passa peças para o próximo lote aberto, levando o que os fornecedores já responderam. `sem` = quem
 * não deve ser consultado de novo (não entregou); `internet` = ninguém tem na praça; `usado` = unidades que já ficaram
 * com cada fornecedor, que ele não tem mais para vender.
 */
export async function passarParaProximo(admin: Admin, de: Lote, ids: number[], por: string | null, r: Regra, m: { sem?: string; internet?: boolean; usado?: ReadonlyMap<string, number>; recusada?: boolean } = {}): Promise<number | null> {
  const itens = de.itens.filter((i) => ids.includes(i.id));
  if (!itens.length) return null;
  const para = await loteQueRecebe(admin, por, de.id);
  const { error } = await admin.from("compras_itens")
    .update({ situacao: "cotando", lote_id: para, fornecedor: null, preco: null, prazo: null, decidido_em: null, chegou_em: null, pedido_em: null, pedido_por: null, ...(m.recusada ? { recusada_em: new Date().toISOString() } : {}) }).in("id", itens.map((i) => i.id));
  if (error) throw new Error(error.message);
  const linhas = de.linhas.filter((l) => l.itens.some((i) => ids.includes(i.id)));
  const levar = linhas.flatMap((l) => l.cotacoes.filter((c) => c.respondido || c.marcado).map((c) => {
    const tem = c.qtdTem == null ? null : Math.round((c.qtdTem - (m.usado?.get(`${l.grupo}|${c.fornecedor}`) ?? 0)) * 1000) / 1000, semNada = c.naoTem || c.fornecedor === m.sem || (tem != null && tem <= 0);
    return {
      lote_id: para, grupo: l.grupo, fornecedor: c.fornecedor,
      marcado: c.marcado && c.fornecedor !== m.sem && !(m.internet && semNada), escolhido: false,
      enviado_em: c.enviado ? new Date().toISOString() : null, respondido_em: c.respondido || c.fornecedor === m.sem ? new Date().toISOString() : null,
      nao_tem: semNada, preco: semNada ? null : c.preco, qtd_tem: semNada ? null : tem, prazo: semNada ? null : c.prazo,
    };
  }));
  if (m.internet) levar.push(...linhas.filter((l) => !levar.some((x) => x.grupo === l.grupo && x.fornecedor === "Internet")).map((l) => ({
    lote_id: para, grupo: l.grupo, fornecedor: "Internet", marcado: true, escolhido: false, enviado_em: null, respondido_em: null, nao_tem: false, preco: null, qtd_tem: null, prazo: "12 dias",
  })));
  if (m.recusada) await devolverAoFornecedor(admin, para, itens);
  if (levar.length) {
    const { error: e } = await admin.from("compras_cotacoes").upsert(levar, { onConflict: "lote_id,grupo,fornecedor", ignoreDuplicates: true });
    if (e) throw new Error(e.message);
  }
  await marcarFaltantes(admin, para);
  return para;
}

/**
 * O gestor não aprovou: o que o fornecedor venderia volta a ficar livre. Só importa quando a sobra da mesma peça já
 * tinha ido para o próximo lote, onde ele ficou como quem não tem mais. Resposta nova dele naquele lote vale mais.
 */
async function devolverAoFornecedor(admin: Admin, para: number, itens: ItemCompra[]): Promise<void> {
  const [ja, novas] = await Promise.all([
    admin.from("compras_cotacoes").select("grupo, fornecedor, nao_tem, qtd_tem").eq("lote_id", para),
    admin.from("compras_respostas").select("grupo, fornecedor").eq("lote_id", para),
  ]);
  if (ja.error || novas.error) throw new Error((ja.error ?? novas.error)!.message);
  for (const c of ja.data ?? []) {
    const dele = itens.filter((i) => !i.hunterOs && i.fornecedor === c.fornecedor && grupoDoItem(i) === c.grupo && i.preco != null);
    if (!dele.length || (!c.nao_tem && c.qtd_tem == null) || novas.data?.some((n) => n.grupo === c.grupo && n.fornecedor === c.fornecedor)) continue;
    const { error } = await admin.from("compras_cotacoes")
      .update({ nao_tem: false, marcado: true, preco: dele[0].preco, prazo: dele[0].prazo, qtd_tem: (c.nao_tem ? 0 : Number(c.qtd_tem)) + dele.reduce((s, i) => s + i.qtd, 0) })
      .eq("lote_id", para).eq("grupo", c.grupo).eq("fornecedor", c.fornecedor);
    if (error) throw new Error(error.message);
  }
}

/** Deixa `qtd` no item e devolve o número do item novo, com o resto. */
export async function dividirItem(admin: Admin, id: number, qtd: number): Promise<number> {
  const { data, error } = await admin.rpc("compras_dividir", { p_item: id, p_qtd: qtd });
  if (error) throw new Error(error.message);
  return Number(data);
}

/** Quando nada mais está a caminho, o lote termina. */
export async function fecharSeAcabou(admin: Admin, lote: number): Promise<void> {
  const { count } = await admin.from("compras_itens").select("id", { count: "exact", head: true }).eq("lote_id", lote).in("situacao", ["cotando", "marcus", "comprada"]);
  if (!count) await admin.from("compras_lotes").update({ situacao: "fim" }).eq("id", lote).neq("situacao", "cotando");
}

/** Fornecedores que já receberam pedido hoje (dia de Manaus), em qualquer lote: não levam outro "bom dia". */
export async function pediuHoje(admin: Admin): Promise<string[]> {
  const inicio = new Date(diaDe(minutoManaus(new Date())) * 86400000 + 4 * 3600000).toISOString();
  const { data, error } = await admin.from("compras_cotacoes").select("fornecedor").gte("enviado_em", inicio).limit(2000);
  if (error) throw new Error(error.message);
  return [...new Set((data ?? []).map((c) => String(c.fornecedor)))];
}

/** O que veio diferente nesta compra. Sem o SQL da entrega 4, a lista sai vazia e o recebimento continua. */
export async function carregarDivergencias(lote: Lote): Promise<Divergencia[]> {
  const { data, error } = await clienteAdmin().from("compras_divergencias").select("id, bling_id, codigo, nome, fornecedor, tipo, qtd, preco_combinado, preco_cobrado, devolvida_em").eq("lote_id", lote.id).order("id").limit(300);
  if (error) { console.error("divergencias da compra", error.message); return []; }
  const n = new Map(lote.itens.map((i) => [i.os, i.n])), num = (v: unknown) => (v == null ? null : Number(v));
  return data.map((d) => ({ id: Number(d.id), tipo: d.tipo as Divergencia["tipo"], codigo: String(d.codigo), nome: String(d.nome), fornecedor: String(d.fornecedor), n: d.bling_id == null ? null : n.get(Number(d.bling_id)) ?? null, qtd: Number(d.qtd), combinado: num(d.preco_combinado), cobrado: num(d.preco_cobrado), devolvida: d.devolvida_em != null }));
}
