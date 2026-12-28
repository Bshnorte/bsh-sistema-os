import "server-only";
import type { clienteAdmin } from "@/lib/supabase/admin";
import { chaveCodigo } from "@/lib/makita";
import { respostaDaPlanilha, type Linha } from "@/lib/compras";

type Admin = ReturnType<typeof clienteAdmin>;
export type DaPlanilha = { linha: Linha; naoTem: boolean; preco: number | null; qtd: number | null };

/**
 * O que a planilha da Makita responde para estas peças e ainda não está na cotação. Só leitura. Erro do banco é erro, nunca
 * "não tem": sem planilha de estoque ou sem tabela de preço, não responde nada.
 */
export async function respostasDaMakita(admin: Admin, linhas: Linha[]): Promise<DaPlanilha[]> {
  const alvo = linhas.filter((l) => respostaDaPlanilha(l, 0, null) || respostaDaPlanilha(l, 1, 1)), chaves = [...new Set(alvo.map((l) => chaveCodigo(l.codigo)))].filter(Boolean);
  if (!chaves.length) return [];
  const { data: lotes, error } = await admin.from("makita_lotes").select("id, tipo").eq("situacao", "ativo");
  if (error) throw new Error(error.message);
  const estoque = lotes?.find((x) => x.tipo === "estoque")?.id, tabelas = (lotes ?? []).filter((x) => x.tipo === "maquinas" || x.tipo === "pecas").sort((a, b) => a.tipo.localeCompare(b.tipo)).map((x) => x.id);
  if (!estoque || !tabelas.length) return [];
  const [s, p] = await Promise.all([
    admin.from("makita_estoque").select("chave, saldo").eq("lote_id", estoque).in("chave", chaves),
    admin.from("makita_itens").select("lote_id, chave, preco").in("lote_id", tabelas).in("chave", chaves),
  ]);
  if (s.error || p.error) throw new Error((s.error ?? p.error)!.message);
  const saldo = new Map<string, number>(), preco = new Map<string, number>();
  for (const x of s.data ?? []) saldo.set(x.chave, (saldo.get(x.chave) ?? 0) + Number(x.saldo ?? 0));
  // A tabela de peças vale mais que a de máquinas, como no resto do sistema.
  for (const t of tabelas) for (const x of p.data ?? []) if (x.lote_id === t && Number(x.preco) > 0) preco.set(x.chave, Number(x.preco));
  return alvo.flatMap((linha) => {
    const k = chaveCodigo(linha.codigo), r = k ? respostaDaPlanilha(linha, saldo.get(k) ?? 0, preco.get(k) ?? null) : null;
    return r ? [{ linha, ...r }] : [];
  });
}
