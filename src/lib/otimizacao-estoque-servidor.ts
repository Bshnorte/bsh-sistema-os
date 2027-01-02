import "server-only";
import { blingGet, clienteAdmin, ErroBling } from "@/lib/bling";
import { gravarPecas, type PecaLida } from "@/lib/pecas-base";
import { esperarQuemSalva, pausaDaRotina } from "@/lib/bling-prioridade";
import { locaisPorId } from "@/lib/cotacao-servidor";
import type { Giro } from "@/lib/otimizacao-estoque";

// Leituras do Bling para o mapa de calor do estoque. SOMENTE LEITURA no Bling: saldo de todos os produtos
// ativos uma vez por dia e a localização de alguns a cada rodada (a API só a envia no detalhe do produto).

const MAX_PAGINAS = 300, LOCAIS_POR_RODADA = 24, HORA_DA_FOTO = 19;
/** O SQL 20261226030000 ainda não foi rodado. */
export class SemSql extends Error {}
const checar = (e: { code?: string; message: string } | null) => {
  if (!e) return;
  if (["42P01", "42883", "PGRST202", "PGRST205"].includes(e.code ?? "")) throw new SemSql(e.message);
  throw new Error(e.message);
};

export function manaus(em = new Date()): { dia: string; hora: number } {
  const t = new Date(em.getTime() - 4 * 3600000).toISOString();
  return { dia: t.slice(0, 10), hora: Number(t.slice(11, 13)) };
}

export async function lerGiro(): Promise<Giro> {
  const { data, error } = await clienteAdmin().rpc("giro_estoque");
  checar(error);
  return data as Giro;
}

/** Foto do saldo de hoje. O que baixou desde a foto anterior vira a saída do dia. */
export async function fotografarEstoque(): Promise<"ok" | "ja"> {
  type P = { id: number; codigo?: string; nome?: string; tipo?: string; preco?: number; estoque?: { saldoVirtualTotal?: number } };
  const admin = clienteAdmin(), { dia } = manaus();
  const { data: ultima, error } = await admin.from("estoque_fotos").select("dia, produtos").order("dia", { ascending: false }).limit(1).maybeSingle();
  checar(error);
  if (ultima && ultima.dia >= dia) return "ja";
  const m = new Map<number, { id: number; codigo: string; nome: string; saldo: number }>(), inicio = new Date(), pecas: PecaLida[] = [];
  let pagina = 1;
  for (; pagina <= MAX_PAGINAS; pagina++) {
    await esperarQuemSalva();
    const l = (await blingGet<{ data?: P[] }>("/produtos", { criterio: 2, pagina, limite: 100 })).data ?? [];
    if (!l.length) break;
    // Sem o saldo na resposta não é zero: contaria o estoque inteiro como saída.
    for (const p of l) if (p.tipo !== "S") pecas.push({ id: p.id, codigo: p.codigo ?? "", nome: p.nome ?? "", preco: p.preco, virtual: p.estoque?.saldoVirtualTotal });
    for (const p of l) { const s = p.estoque?.saldoVirtualTotal; if (typeof s === "number" && Number.isFinite(s)) m.set(p.id, { id: p.id, codigo: p.codigo ?? "", nome: p.nome ?? "", saldo: s }); }
  }
  if (pagina > MAX_PAGINAS) throw new Error("produtos demais para uma foto");
  if (!m.size || (ultima && m.size < ultima.produtos * 0.8)) throw new Error(`leitura incompleta: ${m.size} produtos`);
  // A mesma passada confere a base de peças do orçamento técnico, sem pedido a mais ao Bling.
  await gravarPecas(pecas, inicio, true).catch((e) => console.error("base de peças", e instanceof Error ? e.message : e));
  const r = await admin.rpc("gravar_foto_estoque", { p_dia: dia, p_itens: [...m.values()] });
  checar(r.error);
  return r.data as "ok" | "ja";
}

/** Relê a localização destes produtos e guarda. */
export async function relerLocais(ids: number[]): Promise<number> {
  const locais = await locaisPorId(ids), itens = Object.entries(locais).map(([id, local]) => ({ id: Number(id), local }));
  if (!itens.length) return 0;
  const { data, error } = await clienteAdmin().rpc("gravar_locais_estoque", { p_itens: itens });
  checar(error);
  return Number(data);
}

/** Vai junto da leitura das OS: alguns locais por vez, os mais antigos primeiro, e a foto depois das 19h. */
export async function rodadaDoEstoque(): Promise<void> {
  try {
    if (manaus().hora >= HORA_DA_FOTO) await fotografarEstoque();
    const { data, error } = await clienteAdmin().from("estoque_pecas").select("produto_id").order("local_lido_em", { ascending: true, nullsFirst: true }).limit(LOCAIS_POR_RODADA);
    checar(error);
    const ids = (data ?? []).map((x) => Number(x.produto_id));
    // Um por vez, ~1 por segundo (gestor, 01/01/2027): sem pausa, os 24 pedidos saíam juntos e podiam estourar
    // o limite do Bling de quem salva. Um produto apagado no Bling não perde a rodada inteira.
    for (const id of ids) {
      await pausaDaRotina();
      await relerLocais([id]).catch(async (e: unknown) => {
        if (!(e instanceof ErroBling && e.codigo === "NAO_ENCONTRADO")) throw e;
        await clienteAdmin().from("estoque_pecas").update({ local_lido_em: new Date().toISOString() }).eq("produto_id", id);
      });
    }
  } catch (e) {
    if (!(e instanceof SemSql)) console.error("otimizacao estoque", e instanceof Error ? e.message : e);
  }
}
