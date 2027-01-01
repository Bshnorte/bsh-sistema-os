import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { blingConfigurado, blingGet, ErroBling } from "@/lib/bling";
import { grafiasDaBusca, modelosJuntos } from "@/lib/busca-maquina";
import { chaveCodigo } from "@/lib/makita";
import { consultarDePara } from "@/lib/de-para-servidor";
import { chaveDePara } from "@/lib/de-para";
import { custoPeloSiteBosch, marcaPeloNome, tipoPeloNome, type ItemCotacao, type Marca, type Tipo } from "@/lib/cotacao";

// Leituras da cotação rápida: SOMENTE LEITURA (Bling ao vivo, planilha Makita,
// biblioteca técnica e de/para). Nada é gravado em lugar nenhum.

type Lista<T> = { data?: T[] };
type ProdutoApi = { id: number; codigo?: string; nome?: string; preco?: number; precoCusto?: number; situacao?: string; tipo?: string; estoque?: { saldoVirtualTotal?: number } };
export type ProdutoBling = { id: number; codigo: string; nome: string; preco: number; custo: number | null; saldo: number; /** Serviço não é peça. */ servico?: boolean };

export type LinhaMakitaCot = { chave: string; codigo: string; fam: string; descricao: string; preco: number | null; mk_saldo: number };

export function avisoDoBling(e: unknown): string {
  if (e instanceof ErroBling && (e.codigo === "DESCONECTADO" || e.codigo === "RECONECTAR")) return "Bling desconectado: o gestor reconecta no Diagnóstico. Mostrando só o que não depende do Bling.";
  return "Não consegui ler o Bling agora. Mostrando só o que não depende do Bling.";
}

function lerProduto(p: ProdutoApi): ProdutoBling {
  return {
    id: p.id,
    codigo: p.codigo ?? "",
    nome: p.nome ?? "",
    preco: Number(p.preco ?? 0) || 0,
    custo: Number(p.precoCusto ?? 0) > 0 ? Number(p.precoCusto) : null,
    saldo: Number(p.estoque?.saldoVirtualTotal ?? 0),
    ...(p.tipo === "S" ? { servico: true } : {}),
  };
}

/** Variantes do código como o Bling pode ter cadastrado (com/sem traço; máquina "GA4630-220V" = "GA4630 220V"). */
function variantes(c: string): string[] {
  const t = c.trim();
  return [...new Set([t, t.replace(/[^0-9A-Za-z]/g, ""), t.replace(/-(\d{3}V)\b/i, " $1")])].filter(Boolean);
}

/** Produtos do Bling por código (chave sem traços). Dois cadastros iguais: soma saldo. */
export async function produtosPorCodigo(codigos: string[]): Promise<Map<string, ProdutoBling>> {
  const saida = new Map<string, ProdutoBling>();
  const unicos = [...new Set(codigos.map((c) => c.trim()).filter(Boolean))].slice(0, 600);
  for (let i = 0; i < unicos.length; i += 30) {
    const vs = [...new Set(unicos.slice(i, i + 30).flatMap(variantes))];
    const r = await blingGet<Lista<ProdutoApi>>("/produtos", { "codigos[]": vs, limite: 100, pagina: 1 });
    for (const p of r.data ?? []) {
      const prod = lerProduto(p);
      const k = chaveCodigo(prod.codigo);
      if (!k) continue;
      const ja = saida.get(k);
      if (ja) {
        ja.saldo += prod.saldo;
        if (!ja.preco && prod.preco) ja.preco = prod.preco;
        if (!ja.custo && prod.custo) ja.custo = prod.custo;
      } else saida.set(k, prod);
    }
  }
  return saida;
}

/**
 * Produtos do Bling pelo nome (ativos), até 50 por grafia. O Bling só acha o nome como está
 * escrito: procura o modelo com e sem espaço e hífen, uma grafia por vez (limite de 3 pedidos por segundo).
 */
export async function produtosPorNome(texto: string, modelos: string[] = []): Promise<ProdutoBling[]> {
  const achados = new Map<number, ProdutoBling>();
  for (const nome of grafiasDaBusca(texto.slice(0, 80), modelos)) {
    const r = await blingGet<Lista<ProdutoApi>>("/produtos", { nome, criterio: 2, limite: 50, pagina: 1 });
    for (const p of (r.data ?? []).map(lerProduto)) if (p.codigo || p.nome) achados.set(p.id, p);
  }
  return [...achados.values()];
}

export async function makitaPorCodigo(supabase: SupabaseClient, codigos: string[]): Promise<Map<string, LinhaMakitaCot>> {
  const saida = new Map<string, LinhaMakitaCot>();
  if (!codigos.length) return saida;
  const { data } = await supabase.rpc("makita_conferir", { p_codigos: codigos.slice(0, 1000) });
  for (const r of (data ?? []) as Record<string, unknown>[]) {
    if (!r.codigo) continue;
    saida.set(String(r.chave), { chave: String(r.chave), codigo: String(r.codigo), fam: String(r.fam ?? ""), descricao: String(r.descricao ?? ""), preco: r.preco == null ? null : Number(r.preco), mk_saldo: Number(r.mk_saldo ?? 0) });
  }
  return saida;
}

/** Busca na planilha Makita: primeiro com o modelo junto ("HW 101" = "HW101"); sem nada, como foi digitado. */
export async function buscarNaTabelaMakita(supabase: SupabaseClient, texto: string, fam: string, limite: number) {
  const ler = (q: string) => supabase.rpc("makita_buscar", { p_q: q, p_fam: fam, p_so_estoque: false, p_limite: limite });
  const digitado = texto.trim().slice(0, 120);
  const junto = modelosJuntos(digitado);
  const r = await ler(junto);
  return r.error || (r.data ?? []).length || junto === digitado ? r : ler(digitado);
}

export async function makitaPorTexto(supabase: SupabaseClient, texto: string): Promise<LinhaMakitaCot[]> {
  const { data } = await buscarNaTabelaMakita(supabase, texto, "", 40);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    chave: chaveCodigo(String(r.codigo ?? "")), codigo: String(r.codigo ?? ""), fam: String(r.fam ?? ""), descricao: String(r.descricao ?? ""),
    preco: r.preco == null ? null : Number(r.preco), mk_saldo: Number(r.mk_saldo ?? 0),
  }));
}

/** Preço do site Bosch (biblioteca) por código, de qualquer versão. */
export async function sitePorCodigo(supabase: SupabaseClient, codigos: string[]): Promise<Map<string, number>> {
  const saida = new Map<string, number>();
  const lista = [...new Set(codigos.map((c) => c.replace(/[^0-9A-Za-z]/g, "").toUpperCase()).filter((c) => c.length >= 6))].slice(0, 500);
  if (!lista.length) return saida;
  const { data } = await supabase.from("biblioteca_precos_referencia").select("codigo, preco").in("codigo", lista);
  for (const r of data ?? []) saida.set(chaveCodigo(String(r.codigo)), Number(r.preco));
  return saida;
}

const tipoDaFam = (fam: string): Tipo | null => (fam === "MAQ" ? "Máquina" : fam === "ACE" ? "Acessório" : fam === "PEC" ? "Peça" : null);
const titulo = (s: string) => s.trim().replace(/\s+/g, " ");

/**
 * Monta o item juntando o que se sabe do código: Bling (preço, custo, saldo),
 * planilha Makita (compra e saldo Makita Manaus) e preço do site Bosch.
 * Custo: Makita = compra da planilha; senão custo do Bling; senão site Bosch × 0,47 × 1,16.
 */
export function montarItem(a: {
  codigo: string; nome?: string; bling?: ProdutoBling | null; makita?: LinhaMakitaCot | null; site?: number | null;
  tipo?: Tipo | null; marca?: Marca | null; origem: string; posicao?: string | null; codigoAntigo?: string | null; quantidade?: number;
}): ItemCotacao {
  const b = a.bling ?? null, m = a.makita ?? null;
  const nome = titulo(a.nome || b?.nome || m?.descricao || a.codigo);
  const marca: Marca = a.marca ?? (m ? "Makita" : marcaPeloNome(nome, a.codigo));
  const precoBling = b && b.preco > 0 ? b.preco : null;
  const tipo: Tipo = a.tipo ?? tipoDaFam(m?.fam ?? "") ?? tipoPeloNome(nome, precoBling ?? m?.preco ?? null);
  let custo: number | null = null, origemCusto: ItemCotacao["origemCusto"] = null;
  if (m?.preco) { custo = m.preco; origemCusto = "makita"; }
  else if (b?.custo) { custo = b.custo; origemCusto = "bling"; }
  else if (a.site && marca !== "Makita") { custo = custoPeloSiteBosch(a.site); origemCusto = "site"; }
  return {
    chave: chaveCodigo(b?.codigo || a.codigo),
    codigo: b?.codigo || m?.codigo || a.codigo,
    codigoAntigo: a.codigoAntigo ?? null,
    nome, marca, tipo, origem: a.origem, posicao: a.posicao ?? null,
    quantidade: Math.max(1, Math.min(999, a.quantidade ?? 1)),
    precoBling, saldoBling: b ? b.saldo : null,
    custo, origemCusto,
    saldoMakita: m ? m.mk_saldo : null,
    idBling: b ? b.id : null,
  };
}

/**
 * Localização no estoque (campo "Localização" do cadastro do Bling). A lista do
 * Bling não traz: um pedido por produto, só para os itens que estão na cotação.
 */
export async function locaisPorId(ids: number[]): Promise<Record<number, string>> {
  const saida: Record<number, string> = {};
  const unicos = [...new Set(ids.filter((i) => Number.isInteger(i) && i > 0))].slice(0, 30);
  for (let i = 0; i < unicos.length; i += 2) {
    await Promise.all(unicos.slice(i, i + 2).map(async (id) => {
      const r = await blingGet<{ data?: { estoque?: { localizacao?: string } } }>(`/produtos/${id}`);
      saida[id] = (r.data?.estoque?.localizacao ?? "").trim();
    }));
  }
  return saida;
}

/** Código atual pelo de/para (cadeia seguida até o fim). */
export async function codigosAtuais(codigos: string[]): Promise<Map<string, string>> {
  const saida = new Map<string, string>();
  try {
    const r = await consultarDePara(codigos);
    for (const c of codigos) {
      const x = r.get(chaveDePara(c));
      if (x && x.atual && chaveDePara(x.atual) !== chaveDePara(c)) saida.set(chaveDePara(c), x.atualTexto || x.atual);
    }
  } catch {
    // sem de/para: segue com o código digitado
  }
  return saida;
}

export { blingConfigurado };
