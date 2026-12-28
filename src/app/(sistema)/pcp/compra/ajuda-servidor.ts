import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { chaveCodigo } from "@/lib/makita";
import { produtosPorCodigo } from "@/lib/cotacao-servidor";
import { makitaPorCodigo, planilhaEstoqueMakita } from "@/lib/revisao-ia-servidor";
import { respostasDaMakita } from "@/lib/makita-compra";
import { lerMarca, primeiraLinha } from "@/lib/padronizacao";
import { carregarLotes } from "@/lib/compras-servidor";
import { livre } from "@/lib/reservas";
import { carregarReservas } from "@/lib/reservas-servidor";
import { soHunter, sugerirEstoque, type Giro } from "@/lib/compras";
import { baseDoHunter, buscarPeca } from "../../hunter/dados";

// Leituras demoradas da Lista de compra: Hunter, Manaus, compatíveis e reposição. Saem pela rota
// /pcp/compra/ajuda e não como ação de tela: o Next faz as ações uma de cada vez, e os botões
// ficavam esperando a busca acabar (26/12/2026). Quem chama já conferiu o perfil.

export type Ajuda = {
  /** Peças em que a busca no Hunter falhou: não é o mesmo que "nenhuma máquina". */
  semBusca: string[];
  hunter: Record<string, { id: number; n: string }[]>;
  /** Máquinas que têm a peça, mas ela já está reservada para outra OS. */
  reservadas: Record<string, { n: string; para: string }[]>; manaus: Record<string, number>;
  /** De quando é a planilha do estoque Makita. */
  planilha: { data: string } | null;
  /** A planilha tem resposta nova para a coluna da Makita. */
  makitaNova: boolean;
  /** Peças cujo código não existe nas planilhas da Makita: pode ser código errado. */
  foraDaTabela: string[]; compativeis: Record<string, { id: number; codigo: string }[]>;
};
export async function ajudaDoLote(id: number): Promise<Ajuda> {
  const vazia: Ajuda = { semBusca: [], hunter: {}, reservadas: {}, manaus: {}, planilha: null, makitaNova: false, foraDaTabela: [], compativeis: {} };
  try {
    const [l] = await carregarLotes(id);
    if (!l || l.situacao !== "cotando") return vazia;
    const admin = clienteAdmin(), linhas = l.linhas.filter((x) => !x.estoque).slice(0, 40);
    const temMakita = linhas.some((x) => /makita/i.test(x.marca));
    const [mk, comp, planilha, novas] = await Promise.all([
      makitaPorCodigo(admin, linhas.filter((x) => /makita/i.test(x.marca)).map((x) => x.codigo)),
      admin.from("pecas_compativeis").select("id, original_chave, compativel").eq("situacao", "aprovada").in("original_chave", linhas.map((x) => chaveCodigo(x.original))),
      temMakita ? planilhaEstoqueMakita().catch(() => null) : null,
      respostasDaMakita(admin, l.linhas).catch(() => []),
    ]);
    const donos = new Set<number>();
    const achados: (readonly [string, number[], { os: number; para: string }[]])[] = [], semBusca: string[] = [];
    // As máquinas paradas e as vistas são lidas uma vez só; três peças por vez, para não segurar o banco.
    const base = linhas.length ? await baseDoHunter() : undefined;
    for (let i = 0; i < linhas.length; i += 3) achados.push(...await Promise.all(linhas.slice(i, i + 3).map(async (x) => {
      const r = await buscarPeca(x.codigo, base).catch(() => null);
      if (!r) semBusca.push(x.grupo);
      const boas = (r?.resultado?.boas ?? []).filter((b) => !x.itens.some((y) => y.os === b)).slice(0, 3);
      const presas = (r?.resultado?.reservadas ?? []).slice(0, 3);
      [...boas, ...presas.map((p) => p.os)].forEach((b) => donos.add(b));
      return [x.grupo, boas, presas] as const;
    })));
    const { data: nums } = donos.size ? await admin.from("os_bling").select("bling_id, numero").in("bling_id", [...donos]) : { data: [] };
    const n = new Map((nums ?? []).map((x) => [Number(x.bling_id), String(x.numero)]));
    return {
      semBusca, planilha: planilha && { data: planilha.data }, makitaNova: novas.length > 0,
      foraDaTabela: planilha ? linhas.filter((x) => /makita/i.test(x.marca) && !mk.has(chaveCodigo(x.codigo))).map((x) => x.grupo) : [],
      hunter: Object.fromEntries(achados.map(([g, b]) => [g, b.map((x) => ({ id: x, n: n.get(x) ?? "?" }))])),
      reservadas: Object.fromEntries(achados.map(([g, , p]) => [g, p.map((x) => ({ n: n.get(x.os) ?? "?", para: x.para }))])),
      manaus: Object.fromEntries(linhas.flatMap((x) => { const s = mk.get(chaveCodigo(x.codigo))?.saldo; return s == null ? [] : [[x.grupo, s]]; })),
      compativeis: Object.fromEntries(linhas.map((x) => [x.grupo, x.itens.some((i) => i.usado) || soHunter(x) ? [] : (comp.data ?? []).filter((c) => c.original_chave === chaveCodigo(x.original)).map((c) => ({ id: Number(c.id), codigo: String(c.compativel) }))])),
    };
  } catch (e) {
    console.error("compra ajuda", e instanceof Error ? e.message : e);
    throw e;
  }
}

/** Peças baratas que saíram nas OS dos últimos 30 dias e estão acabando no Bling. */
export async function sugestoesEstoque(): Promise<{ lista: (Giro & { qtd: number })[]; erro?: string }> {
  try {
    const admin = clienteAdmin(), desde = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const { data, error } = await admin.from("os_bling_itens").select("codigo, nome, quantidade, os_bling!inner(data, equipamento, situacao_nome)").eq("tipo", "peca")
      .gte("os_bling.data", desde).not("os_bling.situacao_nome", "ilike", "%aberto%").not("os_bling.situacao_nome", "ilike", "%não aprov%").order("os_bling_id").limit(1000);
    if (error) throw new Error(error.message);
    const m = new Map<string, Giro>();
    for (const x of (data ?? []) as unknown as { codigo: string | null; nome: string | null; quantidade: number | null; os_bling: { equipamento: string | null } }[]) {
      const k = chaveCodigo(x.codigo ?? "");
      if (!k) continue;
      const g = m.get(k) ?? { codigo: String(x.codigo).trim(), nome: x.nome ?? "", marca: lerMarca(primeiraLinha(x.os_bling.equipamento)), saiu: 0, saldo: null, custo: null };
      g.saiu += Number(x.quantidade ?? 1) || 1;
      m.set(k, g);
    }
    const giram = [...m.values()].filter((g) => g.saiu >= 3).sort((a, b) => b.saiu - a.saiu).slice(0, 60);
    if (!giram.length) return { lista: [] };
    const [reservas, prod, mk] = await Promise.all([carregarReservas(), produtosPorCodigo(giram.map((g) => g.codigo)), makitaPorCodigo(admin, giram.map((g) => g.codigo)).catch(() => new Map<string, { custo: number | null }>())]);
    for (const g of giram) {
      const p = prod.get(chaveCodigo(g.codigo));
      g.saldo = p ? livre(p.saldo, reservas[chaveCodigo(g.codigo)]) : null;
      g.custo = mk.get(chaveCodigo(g.codigo))?.custo ?? p?.custo ?? null;
    }
    return { lista: sugerirEstoque(giram) };
  } catch (e) {
    console.error("compra sugestoes", e instanceof Error ? e.message : e);
    return { lista: [], erro: "Não consegui ler o saldo no Bling agora." };
  }
}
