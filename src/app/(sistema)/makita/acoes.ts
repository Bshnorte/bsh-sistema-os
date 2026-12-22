"use server";

import { buscarNaTabelaMakita } from "@/lib/cotacao-servidor";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { ErroBling, blingConfigurado } from "@/lib/bling";
import { detalheBling, saldosBling, type DetalheBling, type SaldoBling } from "@/lib/makita-bling";

export type LinhaMakita = {
  codigo: string;
  fam: string;
  descricao: string;
  modelo: string;
  grupo: string;
  aplicacao: string[];
  status: string;
  ncm: string;
  ipi: number | null;
  st: number | null;
  preco: number | null;
  desconto_avista: number | null;
  desc_promo: number | null;
  preco_promo: number | null;
  tabela: "maquinas" | "pecas" | "estoque";
  mk_saldo: number;
  mk_local: string;
  mk_armazem: string;
  total: number;
  pontos: number;
};

export type LinhaConferida = Pick<LinhaMakita, "codigo" | "fam" | "descricao" | "aplicacao" | "status" | "preco" | "desconto_avista" | "preco_promo" | "desc_promo" | "tabela" | "mk_saldo" | "mk_local"> & { chave: string };

const numOuNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Busca única (código, modelo, descrição, part number) nas tabelas Makita. */
export async function buscarMakita(q: string, fam: string): Promise<{ linhas?: LinhaMakita[]; erro?: string }> {
  await usuarioAtual();
  const texto = String(q ?? "").slice(0, 120);
  const f = ["MAQ", "ACE", "PEC"].includes(fam) ? fam : "";
  const supabase = await clienteDaSessao();
  const { data, error } = await buscarNaTabelaMakita(supabase, texto, f, 200);
  if (error) return { erro: `Não consegui buscar: ${error.message}` };
  return {
    linhas: (data ?? []).map((r: Record<string, unknown>) => ({
      ...(r as unknown as LinhaMakita),
      ipi: numOuNull(r.ipi),
      st: numOuNull(r.st),
      preco: numOuNull(r.preco),
      desconto_avista: numOuNull(r.desconto_avista),
      desc_promo: numOuNull(r.desc_promo),
      preco_promo: numOuNull(r.preco_promo),
      mk_saldo: Number(r.mk_saldo ?? 0),
      total: Number(r.total ?? 0),
    })),
  };
}

/** Confere uma lista de códigos ("Várias peças de uma vez"). */
export async function conferirMakita(codigos: string[]): Promise<{ linhas?: LinhaConferida[]; erro?: string }> {
  await usuarioAtual();
  const lista = (codigos ?? []).map((c) => String(c).slice(0, 60)).slice(0, 500);
  const supabase = await clienteDaSessao();
  const { data, error } = await supabase.rpc("makita_conferir", { p_codigos: lista });
  if (error) return { erro: `Não consegui conferir: ${error.message}` };
  return {
    linhas: (data ?? []).map((r: Record<string, unknown>) => ({
      ...(r as unknown as LinhaConferida),
      preco: numOuNull(r.preco),
      desconto_avista: numOuNull(r.desconto_avista),
      preco_promo: numOuNull(r.preco_promo),
      desc_promo: numOuNull(r.desc_promo),
      mk_saldo: Number(r.mk_saldo ?? 0),
    })),
  };
}

function mensagemBling(e: unknown): string {
  if (e instanceof ErroBling) {
    if (e.codigo === "DESCONECTADO" || e.codigo === "RECONECTAR") return "Bling desconectado: o gestor precisa reconectar no Diagnóstico.";
    return e.message;
  }
  return "Não consegui ler o Bling agora.";
}

/** Saldo do Bling (ao vivo, só leitura) de vários códigos. */
export async function saldosNoBling(codigos: string[]): Promise<{ saldos?: Record<string, SaldoBling | null>; erro?: string }> {
  await usuarioAtual();
  if (!blingConfigurado()) return { erro: "Bling não configurado neste ambiente." };
  try {
    return { saldos: await saldosBling((codigos ?? []).map(String).slice(0, 300)) };
  } catch (e) {
    return { erro: mensagemBling(e) };
  }
}

/** Saldo, localização e depósitos do Bling de um item. */
export async function detalheNoBling(codigo: string): Promise<{ detalhe?: DetalheBling | null; erro?: string }> {
  await usuarioAtual();
  if (!blingConfigurado()) return { erro: "Bling não configurado neste ambiente." };
  try {
    return { detalhe: await detalheBling(String(codigo ?? "").slice(0, 60)) };
  } catch (e) {
    return { erro: mensagemBling(e) };
  }
}
