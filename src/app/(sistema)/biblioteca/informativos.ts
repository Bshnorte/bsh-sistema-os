"use server";

import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import {
  ligacaoMaisForte,
  ordenarInformativos,
  trechoDaPagina,
  type Informativo,
  type Ligacao,
  type TrechoAchado,
} from "@/lib/informativos";

const ehId = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

/** Manuais, boletins e vídeos ligados a esta versão da Biblioteca (todos os usuários ativos). */
export async function informativosDaVersao(versaoId: string): Promise<{ itens: Informativo[] } | { erro: string }> {
  await usuarioAtual();
  if (!ehId(versaoId)) return { erro: "Versão inválida." };
  const supabase = await clienteDaSessao();
  const { data: ligs, error } = await supabase
    .from("biblioteca_documentos_por_versao")
    .select("documento_id, ligacao")
    .eq("versao_id", versaoId);
  if (error) return { erro: "Não consegui ler os informativos agora." };
  const porDoc = new Map<string, Ligacao[]>();
  for (const l of ligs ?? []) {
    const id = String(l.documento_id);
    porDoc.set(id, [...(porDoc.get(id) ?? []), l.ligacao as Ligacao]);
  }
  if (!porDoc.size) return { itens: [] };
  const { data: docs, error: e2 } = await supabase
    .from("biblioteca_documentos")
    .select("id, fabricante, tipo, titulo, numero, ano, url, paginas, uso, observacao")
    .in("id", [...porDoc.keys()]);
  if (e2) return { erro: "Não consegui ler os informativos agora." };
  const itens = (docs ?? []).map((d) => ({
    id: String(d.id),
    fabricante: String(d.fabricante),
    tipo: d.tipo as Informativo["tipo"],
    titulo: String(d.titulo),
    numero: String(d.numero ?? ""),
    ano: d.ano === null ? null : Number(d.ano),
    url: String(d.url),
    paginas: d.paginas === null ? null : Number(d.paginas),
    uso: d.uso as Informativo["uso"],
    observacao: String(d.observacao ?? ""),
    ligacao: ligacaoMaisForte(porDoc.get(String(d.id)) ?? []),
  }));
  return { itens: ordenarInformativos(itens) };
}

/** Procura palavras no texto dos manuais desta versão; devolve até 30 páginas com um trecho. */
export async function buscarNosInformativos(documentos: string[], termo: string): Promise<{ achados: TrechoAchado[] } | { erro: string }> {
  await usuarioAtual();
  const t = termo.trim().slice(0, 100);
  const ids = documentos.filter((d) => /^[a-z]+-[A-Za-z0-9]+$/.test(d)).slice(0, 50);
  if (t.length < 3 || !ids.length) return { achados: [] };
  const supabase = await clienteDaSessao();
  const { data, error } = await supabase
    .from("biblioteca_documento_paginas")
    .select("documento_id, pagina, texto")
    .in("documento_id", ids)
    .textSearch("busca", t, { config: "portuguese", type: "websearch" })
    .order("documento_id")
    .order("pagina")
    .limit(30);
  if (error) return { erro: "Não consegui procurar agora." };
  return {
    achados: (data ?? []).map((p) => ({
      documentoId: String(p.documento_id),
      pagina: Number(p.pagina),
      trecho: trechoDaPagina(String(p.texto ?? ""), t),
    })),
  };
}
