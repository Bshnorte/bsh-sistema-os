"use server";

import { exigirGestor } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { consultarDePara } from "@/lib/de-para-servidor";
import { lerProdutosBling, type ParteLeitura } from "@/lib/bling-produtos-nomes";
import { ErroBling, blingConfigurado } from "@/lib/bling";
import { NOME_FONTE, chaveDePara, codigosNaPergunta, type ResultadoDePara } from "@/lib/de-para";

export type LinhaConsulta = { pedido: string; r: ResultadoDePara | null; fontes: string[] };

/** Consulta de/para de um ou mais códigos digitados (gestor). Só leitura. */
export async function consultarCodigos(texto: string, modelo: string): Promise<{ linhas?: LinhaConsulta[]; erro?: string }> {
  await exigirGestor();
  const pedidos = codigosNaPergunta(texto).length ? codigosNaPergunta(texto) : String(texto).split(/[\s,;]+/).filter((c) => c.length >= 4).slice(0, 30);
  if (!pedidos.length) return { erro: "Digite um ou mais códigos de peça." };
  try {
    const mapa = await consultarDePara(pedidos, modelo || null);
    return {
      linhas: pedidos.map((p) => {
        const r = mapa.get(chaveDePara(p)) ?? null;
        return { pedido: p, r, fontes: r ? [...new Set(r.caminho.map((c) => NOME_FONTE[c.fonte]))] : [] };
      }),
    };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : String(e) };
  }
}

/** Reconstrói a tabela de/para a partir das fontes (gestor). Não grava no Bling. */
export async function recarregarDePara(): Promise<{ ok?: string; erro?: string }> {
  await exigirGestor();
  const { data, error } = await clienteAdmin().rpc("recarregar_pecas_de_para");
  if (error) return { erro: /does not exist|não existe/i.test(error.message) ? "Aplique o SQL 20261217010000 (de/para) no Supabase." : error.message };
  const r = data as { total?: number; por_fonte?: Record<string, number> } | null;
  const partes = Object.entries(r?.por_fonte ?? {}).map(([f, n]) => `${NOME_FONTE[f as keyof typeof NOME_FONTE] ?? f}: ${n}`);
  return { ok: `Tabela atualizada: ${r?.total ?? 0} trocas (${partes.join("; ")}).` };
}

/**
 * Lê os nomes dos produtos do Bling (só leitura), uma parte por chamada: a tela chama
 * de novo com `proxima` até acabar e então recarrega a tabela de/para (gestor).
 */
export async function lerNomesProdutosBling(pagina: number, inicio: string): Promise<(ParteLeitura & { erro?: undefined }) | { erro: string }> {
  await exigirGestor();
  if (!blingConfigurado()) return { erro: "Bling não configurado." };
  if (Number.isNaN(Date.parse(inicio))) return { erro: "Início inválido." };
  try {
    return await lerProdutosBling(pagina, inicio);
  } catch (e) {
    return { erro: e instanceof ErroBling || e instanceof Error ? e.message : String(e) };
  }
}
