import "server-only";
import { buscasDe, ligar, mesmoFornecedor, type Compra, type CompraConta, type Conta, type Vinculo } from "@/lib/compras-contas";
import { contasDoFornecedor, fornecedorNoBling, lerDetalhes } from "@/lib/financeiro-bling";
import { diaManaus } from "@/lib/painel";
import { clienteAdmin } from "@/lib/supabase/admin";

// Compras aprovadas e a conta a pagar de cada uma. O Bling é SOMENTE LEITURA: a Patricia paga e dá baixa lá.
// Quem chama já conferiu a permissão.

/** Até onde a lista olha para trás. */
export const DIAS_CONTAS = 30;
const DIA = 86400000;
export type ContasDasCompras = { compras: CompraConta[]; /** Fornecedores cujas contas o Bling não devolveu agora. */ falhou: string[] };

const checar = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
const um = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

async function compras(desde: string): Promise<Compra[]> {
  type L = { lote_id: number; fornecedor: string; qtd: number; preco: number | null; situacao: string; os_bling: unknown; compras_lotes: unknown };
  const { data, error } = await clienteAdmin().from("compras_itens").select("lote_id, fornecedor, qtd, preco, situacao, os_bling(numero), compras_lotes!inner(decidido_em)")
    .in("situacao", ["comprada", "chegou"]).is("hunter_os", null).not("fornecedor", "is", null).gte("compras_lotes.decidido_em", desde).order("id").limit(1000);
  checar(error);
  const grupos = new Map<string, L[]>();
  for (const i of (data ?? []) as L[]) { const k = `${i.lote_id}|${i.fornecedor}`; grupos.set(k, [...(grupos.get(k) ?? []), i]); }
  const soma = (l: L[]) => (l.some((i) => i.preco == null) ? null : Math.round(l.reduce((s, i) => s + Number(i.preco) * Number(i.qtd), 0) * 100) / 100);
  return [...grupos.values()].map((l) => {
    const veio = l.filter((i) => i.situacao === "chegou");
    return {
      lote: Number(l[0].lote_id), fornecedor: l[0].fornecedor, dia: diaManaus(um(l[0].compras_lotes as { decidido_em: string })!.decidido_em), total: soma(l), chegou: veio.length ? soma(veio) : null,
      pecas: l.length, recebidas: veio.length, os: [...new Set(l.map((i) => um(i.os_bling as { numero: string } | null)?.numero).filter(Boolean).map(String))],
    };
  }).sort((a, b) => b.dia.localeCompare(a.dia) || b.lote - a.lote || a.fornecedor.localeCompare(b.fornecedor));
}

async function vinculos(lotes: number[]): Promise<Vinculo[]> {
  const { data, error } = await clienteAdmin().from("compras_contas").select("lote_id, fornecedor, conta_id").in("lote_id", lotes);
  checar(error);
  return (data ?? []).map((v) => ({ lote: Number(v.lote_id), fornecedor: String(v.fornecedor), conta: Number(v.conta_id) }));
}

export async function contasDasCompras(): Promise<ContasDasCompras> {
  const l = await compras(new Date(Date.now() - DIAS_CONTAS * DIA).toISOString());
  if (!l.length) return { compras: [], falhou: [] };
  const v = await vinculos([...new Set(l.map((c) => c.lote))]);
  const contas = new Map<string, Conta[]>(), falhou: string[] = [], hoje = diaManaus(new Date());
  // Um fornecedor por vez, para respeitar o limite do Bling; o que falha não derruba os outros.
  for (const f of [...new Set(l.map((c) => c.fornecedor))]) {
    try {
      const primeira = l.filter((c) => c.fornecedor === f).map((c) => c.dia).sort()[0], de = new Date(Date.parse(primeira) - DIA).toISOString().slice(0, 10);
      const ids = (await fornecedorNoBling(buscasDe(f))).filter((c) => mesmoFornecedor(f, c.nome)).map((c) => c.id);
      const dele: Conta[] = [];
      for (const id of ids) dele.push(...await contasDoFornecedor(id, { de, ate: hoje }));
      contas.set(f, dele);
    } catch (e) {
      console.error("contas das compras", e instanceof Error ? e.message : e);
      falhou.push(f);
    }
  }
  const r = ligar(l, contas, v);
  // O número da nota só vem no detalhe da conta. Sem ele a tela ainda serve: mostra o valor e a data.
  const vistas = [...new Map(r.flatMap((c) => [...c.contas, ...c.outras]).map((k) => [k.id, k])).values()];
  const d = await lerDetalhes("pagar", vistas.slice(0, 30).map((k) => k.id)).catch(() => new Map());
  for (const k of vistas) k.numero = String(d.get(k.id)?.numeroDocumento ?? "").trim() || undefined;
  return { compras: r, falhou };
}

/** Guarda (ou desfaz) a escolha da pessoa. Só para compra que existe. */
export async function escolherContas(lote: number, fornecedor: string, contas: number[], sim: boolean, por: string): Promise<{ erro?: string }> {
  const admin = clienteAdmin();
  if (!sim) { checar((await admin.from("compras_contas").delete().match({ lote_id: lote, fornecedor }).in("conta_id", contas)).error); return {}; }
  const { count, error } = await admin.from("compras_itens").select("id", { count: "exact", head: true }).eq("lote_id", lote).eq("fornecedor", fornecedor).in("situacao", ["comprada", "chegou"]);
  checar(error);
  if (!count) return { erro: "Esta compra mudou. Atualize a lista." };
  checar((await admin.from("compras_contas").upsert(contas.map((conta_id) => ({ lote_id: lote, fornecedor, conta_id, por })), { onConflict: "lote_id,fornecedor,conta_id", ignoreDuplicates: true })).error);
  return {};
}
