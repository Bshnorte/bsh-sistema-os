"use server";

import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { versoesAtivas } from "@/lib/biblioteca-servidor";
import { chaveModelo, type VersaoResumo } from "@/lib/biblioteca";
import { chaveCodigo } from "@/lib/makita";
import { chaveDePara } from "@/lib/de-para";
import type { ItemCotacao } from "@/lib/cotacao";
import {
  avisoDoBling, blingConfigurado, codigosAtuais, makitaPorCodigo, makitaPorTexto, montarItem,
  locaisPorId, produtosPorCodigo, produtosPorNome, sitePorCodigo, type LinhaMakitaCot, type ProdutoBling,
} from "@/lib/cotacao-servidor";

// Cotação rápida (Marcus, 21/12/2026). SOMENTE LEITURA: nada aqui grava no
// Bling, cria pedido, OS ou manda mensagem. Só gestor e vendedor (veem custo).

const UUID = /^[0-9a-f-]{36}$/i;

async function exigirVenda() {
  const eu = await usuarioAtual();
  if (eu.perfil !== "gestor" && eu.perfil !== "vendedor") throw new Error("Sem acesso à cotação.");
  return eu;
}

const tensaoTela = (t: string) => t.replace(/V$/, " V");
export type MaquinaBiblioteca = { id: string; rotulo: string; fabricante: string; etiqueta: string | null };

const semAcento = (s: string) => s.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Máquinas da Biblioteca técnica (Bosch e Makita) pelo modelo, apelido ou código do produto. */
export async function maquinasNaBiblioteca(texto: string): Promise<MaquinaBiblioteca[]> {
  await exigirVenda();
  const q = semAcento(texto).trim();
  if (q.length < 2) return [];
  const supabase = await clienteDaSessao();
  const todas = await versoesAtivas(supabase);
  const qModelo = chaveModelo(q);
  const qCodigo = q.replace(/[^0-9A-Z]/g, "");
  const palavras = q.split(/\s+/).filter(Boolean);
  const nota = (v: VersaoResumo) => {
    const modelo = chaveModelo(v.modelo);
    const apelidos = (v.apelidos ?? []).map(chaveModelo);
    const codigo = String(v.codigo_produto ?? "").replace(/[^0-9A-Z]/gi, "").toUpperCase();
    if (qCodigo.length >= 6 && codigo.startsWith(qCodigo)) return 4;
    if (modelo === qModelo || apelidos.includes(qModelo)) return 3;
    if (qModelo && (modelo.startsWith(qModelo) || apelidos.some((a) => a.startsWith(qModelo)))) return 2;
    const texto = semAcento(`${v.fabricante} ${v.modelo} ${v.tensao} ${(v.apelidos ?? []).join(" ")} ${v.codigo_formatado}`);
    return palavras.every((p) => texto.includes(p) || chaveModelo(texto).includes(chaveModelo(p))) ? 1 : 0;
  };
  return todas
    .map((v) => ({ v, n: nota(v) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.v.modelo.localeCompare(b.v.modelo) || a.v.tensao.localeCompare(b.v.tensao))
    .slice(0, 12)
    .map(({ v }) => ({
      id: v.id,
      rotulo: `${v.fabricante} ${v.modelo} ${tensaoTela(v.tensao)} (${v.codigo_formatado || v.codigo_produto})`,
      fabricante: v.fabricante,
      etiqueta: v.etiqueta ?? null,
    }));
}

export type DadosVista = { itens: Record<string, ItemCotacao>; aviso?: string } | { erro: string };

/**
 * Preço, custo e saldo de cada peça de uma vista explodida, já como item da
 * cotação (chave = código que vale hoje, igual à da vista). Código antigo sem
 * cadastro no Bling: tenta o código novo pelo de/para.
 */
export async function dadosDaVista(versaoId: string): Promise<DadosVista> {
  await exigirVenda();
  if (!UUID.test(versaoId)) return { erro: "Versão inválida." };
  const supabase = await clienteDaSessao();
  const [{ data: v }, { data: pecas }] = await Promise.all([
    supabase.from("biblioteca_versoes").select("fabricante, modelo, tensao").eq("id", versaoId).maybeSingle(),
    supabase.from("biblioteca_pecas").select("codigo, codigo_formatado, substituto_codigo, substituto_formatado, nome, substituto_nome").eq("versao_id", versaoId),
  ]);
  if (!v) return { erro: "Versão não encontrada na biblioteca." };
  const marca = String(v.fabricante) === "Makita" ? "Makita" : "Bosch";
  const origem = `${v.modelo} ${tensaoTela(String(v.tensao))}`;

  type Linha = { chave: string; vale: string; original: string; nome: string; codigos: string[] };
  const linhas = new Map<string, Linha>();
  for (const p of (pecas ?? []) as Record<string, string | null>[]) {
    const vale = p.substituto_formatado || p.substituto_codigo || p.codigo_formatado || p.codigo || "";
    const chave = chaveCodigo(vale);
    if (!chave || linhas.has(chave)) continue;
    const codigos = [...new Set([vale, p.substituto_codigo, p.codigo_formatado, p.codigo].filter(Boolean) as string[])];
    linhas.set(chave, { chave, vale, original: p.codigo_formatado || p.codigo || "", nome: p.substituto_nome || p.nome || "", codigos });
  }
  const todos = [...linhas.values()].flatMap((l) => l.codigos);

  let aviso: string | undefined;
  let bling = new Map<string, ProdutoBling>();
  const novo = new Map<string, string>();
  if (!blingConfigurado()) aviso = "Bling não configurado: só preços estimados.";
  else {
    try {
      bling = await produtosPorCodigo(todos);
      // Sem cadastro com o código da vista: procura o código novo (de/para).
      const faltam = [...linhas.values()].filter((l) => !l.codigos.some((c) => bling.has(chaveCodigo(c))));
      if (faltam.length) {
        const atuais = await codigosAtuais(faltam.map((l) => l.vale));
        for (const l of faltam) { const a = atuais.get(chaveDePara(l.vale)); if (a) novo.set(l.chave, a); }
        if (novo.size) for (const [k, p] of await produtosPorCodigo([...novo.values()])) bling.set(k, p);
      }
    } catch (e) {
      aviso = avisoDoBling(e);
    }
  }
  const makita: Map<string, LinhaMakitaCot> = marca === "Makita"
    ? await makitaPorCodigo(supabase, [...todos, ...novo.values()])
    : new Map();
  const site = marca === "Bosch" ? await sitePorCodigo(supabase, todos) : new Map<string, number>();

  const itens: Record<string, ItemCotacao> = {};
  for (const l of linhas.values()) {
    const achar = <T,>(m: Map<string, T>) => {
      const n = novo.get(l.chave);
      return l.codigos.map((c) => m.get(chaveCodigo(c))).find((x) => x) ?? (n ? m.get(chaveCodigo(n)) : undefined) ?? null;
    };
    const b = achar(bling);
    const item = montarItem({
      codigo: b?.codigo || novo.get(l.chave) || l.vale, nome: l.nome, bling: b, makita: achar(makita),
      site: achar(site), tipo: "Peça", marca, origem,
      codigoAntigo: novo.has(l.chave) ? l.vale : null,
    });
    itens[l.chave] = { ...item, chave: l.chave };
  }
  return { itens, aviso };
}

export type ResultadoBusca = { itens: ItemCotacao[]; aviso?: string; naoAchados?: string[] };

/** Campo 2: máquinas e acessórios pelo nome, no Bling (ao vivo) e na planilha Makita. Makita primeiro. */
export async function buscarItens(texto: string): Promise<ResultadoBusca> {
  await exigirVenda();
  const q = texto.trim();
  if (q.length < 2) return { itens: [] };
  const supabase = await clienteDaSessao();
  let aviso: string | undefined;
  const [mk, bl] = await Promise.all([
    makitaPorTexto(supabase, q).catch(() => [] as LinhaMakitaCot[]),
    blingConfigurado()
      ? produtosPorNome(q).catch((e) => { aviso = avisoDoBling(e); return [] as ProdutoBling[]; })
      : Promise.resolve([] as ProdutoBling[]),
  ]);
  // Bling dos itens Makita achados (preço de venda e saldo da loja).
  let blingMk = new Map<string, ProdutoBling>();
  if (mk.length && blingConfigurado() && !aviso) {
    try { blingMk = await produtosPorCodigo(mk.map((m) => m.codigo)); } catch (e) { aviso = avisoDoBling(e); }
  }
  // Custo da planilha Makita para os itens do Bling que são Makita.
  const mkDoBling = await makitaPorCodigo(supabase, bl.map((b) => b.codigo).filter(Boolean)).catch(() => new Map<string, LinhaMakitaCot>());
  const vistos = new Set<string>();
  const itens: ItemCotacao[] = [];
  for (const m of mk) {
    const item = montarItem({ codigo: m.codigo, nome: m.descricao, makita: m, bling: blingMk.get(m.chave) ?? null, origem: "Makita" });
    if (vistos.has(item.chave)) continue;
    vistos.add(item.chave);
    itens.push(item);
  }
  for (const b of bl) {
    const k = chaveCodigo(b.codigo);
    if (k && vistos.has(k)) continue;
    const item = montarItem({ codigo: b.codigo || String(b.id), nome: b.nome, bling: b, makita: mkDoBling.get(k) ?? null, origem: "Bling" });
    vistos.add(item.chave);
    itens.push(item);
  }
  // Máquinas e acessórios primeiro (é o que este campo procura), depois peças.
  const ordem = { "Máquina": 0, "Acessório": 1, "Peça": 2 } as const;
  itens.sort((a, b) => ordem[a.tipo] - ordem[b.tipo] || (a.marca === b.marca ? 0 : a.marca === "Makita" ? -1 : 1));
  return { itens: itens.slice(0, 60), aviso };
}

/** Lê "código [quantidade]" por linha: "GBH 2-24 D 127V" é código; número sozinho no fim é quantidade. */
function lerLinhas(texto: string): { codigo: string; quantidade: number }[] {
  const saida: { codigo: string; quantidade: number }[] = [];
  for (const bruta of texto.split(/[\n;]+/)) {
    const l = bruta.trim().replace(/\s+/g, " ");
    if (!l) continue;
    const m = l.match(/^(.*\S)\s+(?:x\s*)?(\d{1,3})$/i);
    if (m && m[1].length >= 3 && !/\d{3}V$/i.test(l)) saida.push({ codigo: m[1], quantidade: Number(m[2]) || 1 });
    else saida.push({ codigo: l, quantidade: 1 });
  }
  return saida.slice(0, 60);
}

/** Campo 3: código(s) direto. Código antigo vira o atual pelo de/para. */
export async function itensPorCodigo(texto: string): Promise<ResultadoBusca> {
  await exigirVenda();
  const linhas = lerLinhas(texto);
  if (!linhas.length) return { itens: [] };
  const supabase = await clienteDaSessao();
  const atuais = await codigosAtuais(linhas.map((l) => l.codigo));
  const valem = linhas.map((l) => ({ ...l, vale: atuais.get(chaveDePara(l.codigo)) ?? l.codigo }));
  const codigos = [...new Set(valem.flatMap((l) => [l.vale, l.codigo]))];
  let aviso: string | undefined;
  let bling = new Map<string, ProdutoBling>();
  if (!blingConfigurado()) aviso = "Bling não configurado.";
  else {
    try { bling = await produtosPorCodigo(codigos); } catch (e) { aviso = avisoDoBling(e); }
  }
  const [makita, site] = await Promise.all([makitaPorCodigo(supabase, codigos), sitePorCodigo(supabase, codigos)]);
  const itens: ItemCotacao[] = [];
  const naoAchados: string[] = [];
  for (const l of valem) {
    const kv = chaveCodigo(l.vale), ko = chaveCodigo(l.codigo);
    const b = bling.get(kv) ?? bling.get(ko) ?? null;
    const m = makita.get(kv) ?? makita.get(ko) ?? null;
    const s = site.get(kv) ?? site.get(ko) ?? null;
    if (!b && !m && !s) { naoAchados.push(l.codigo); continue; }
    itens.push(montarItem({
      codigo: b?.codigo || m?.codigo || l.vale, bling: b, makita: m, site: s, origem: b ? "Bling" : m ? "Makita" : "site Bosch",
      codigoAntigo: kv !== ko ? l.codigo : null, quantidade: l.quantidade,
    }));
  }
  return { itens, aviso, naoAchados };
}

/** Localização no estoque da loja (Bling) dos itens da cotação. */
export async function locaisNoEstoque(ids: number[]): Promise<{ locais: Record<number, string>; aviso?: string }> {
  await exigirVenda();
  if (!blingConfigurado()) return { locais: {}, aviso: "Bling não configurado." };
  try { return { locais: await locaisPorId(ids.map(Number)) }; }
  catch (e) { return { locais: {}, aviso: avisoDoBling(e) }; }
}
