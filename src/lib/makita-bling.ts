import "server-only";
import { blingGet, ErroBling } from "@/lib/bling";
import { chaveCodigo } from "@/lib/makita";

// Saldo do Bling para a aba Makita / Bling: SOMENTE LEITURA, na hora.
// Para respeitar o limite de 3 pedidos/s dividido com o Make:
//  - a lista pede o saldo de até 33 códigos por pedido (3 formas de cada) (/produtos?codigos[]);
//  - localização e saldo por depósito só no item escolhido (2 pedidos);
//  - respostas ficam guardadas 60 s (nomes dos depósitos, 1 h).

type Lista<T> = { data?: T[] };
type ProdutoLista = { id: number; codigo?: string; nome?: string; situacao?: string; preco?: number; estoque?: { saldoVirtualTotal?: number } };
type ProdutoDetalhe = { id: number; codigo?: string; nome?: string; estoque?: { localizacao?: string; saldoVirtualTotal?: number } };
type SaldoApi = { produto?: { id: number }; saldoFisicoTotal?: number; saldoVirtualTotal?: number; depositos?: { id: number; saldoFisico?: number; saldoVirtual?: number }[] };
type DepositoApi = { id: number; descricao?: string; situacao?: number };

/** preco = preço de venda do cadastro (usado na lista rápida da vista explodida). */
export type SaldoBling = { id: number; codigo: string; nome: string; saldo: number; preco: number };
export type DetalheBling = SaldoBling & {
  localizacao: string;
  saldoFisico: number | null;
  depositos: { nome: string; fisico: number; virtual: number }[];
};

const TTL = 60_000;
const guardados = new Map<string, { em: number; v: SaldoBling | null }>();
let depositos: { em: number; nomes: Map<number, string> } | null = null;

/** Saldo do Bling por código (chave sem traços). Código ausente no Bling = null. */
export async function saldosBling(codigos: string[]): Promise<Record<string, SaldoBling | null>> {
  const agora = Date.now();
  const out: Record<string, SaldoBling | null> = {};
  const faltam: string[] = [];
  for (const c of new Set(codigos.map((x) => x.trim()).filter(Boolean))) {
    const k = chaveCodigo(c);
    const g = guardados.get(k);
    if (g && agora - g.em < TTL) out[k] = g.v;
    else faltam.push(c);
  }
  for (let i = 0; i < faltam.length; i += 33) {
    const parte = faltam.slice(i, i + 33);
    // Pede o código como está, sem traço e com espaço antes da tensão: o Bling
    // da loja tem "636408-6" (igual à Makita), mas máquina como "GA4630 220V".
    const variantes = [...new Set(parte.flatMap((c) => [c, c.replace(/[^0-9A-Za-z]/g, ""), c.replace(/-(\d{3}V)$/i, " $1")]))];
    const r = await blingGet<Lista<ProdutoLista>>("/produtos", { "codigos[]": variantes, limite: 100, pagina: 1 });
    const achou = new Map<string, SaldoBling>();
    for (const p of r.data ?? []) {
      const k = chaveCodigo(p.codigo ?? "");
      if (!k) continue;
      const atual = achou.get(k);
      const saldo = Number(p.estoque?.saldoVirtualTotal ?? 0);
      // Dois cadastros com o mesmo código: soma os saldos (fica o 1º id).
      const preco = Number(p.preco ?? 0) || 0;
      if (atual) {
        atual.saldo += saldo;
        if (!atual.preco && preco) atual.preco = preco;
      } else achou.set(k, { id: p.id, codigo: p.codigo ?? "", nome: p.nome ?? "", saldo, preco });
    }
    for (const c of parte) {
      const k = chaveCodigo(c);
      const v = achou.get(k) ?? null;
      guardados.set(k, { em: Date.now(), v });
      out[k] = v;
    }
  }
  if (guardados.size > 5000) guardados.clear();
  return out;
}

async function nomesDepositos(): Promise<Map<number, string>> {
  if (depositos && Date.now() - depositos.em < 3600_000) return depositos.nomes;
  const r = await blingGet<Lista<DepositoApi>>("/depositos", { limite: 100, pagina: 1 });
  const nomes = new Map<number, string>();
  for (const d of r.data ?? []) nomes.set(d.id, d.descricao ?? `Depósito ${d.id}`);
  depositos = { em: Date.now(), nomes };
  return nomes;
}

/** Um item: saldo, localização e saldo por depósito. null = não cadastrado no Bling. */
export async function detalheBling(codigo: string): Promise<DetalheBling | null> {
  const base = (await saldosBling([codigo]))[chaveCodigo(codigo)];
  if (!base) return null;
  const [prod, saldos] = await Promise.all([
    blingGet<{ data?: ProdutoDetalhe }>(`/produtos/${base.id}`),
    blingGet<Lista<SaldoApi>>("/estoques/saldos", { "idsProdutos[]": [String(base.id)] }).catch((e) => {
      if (e instanceof ErroBling && e.codigo === "NAO_ENCONTRADO") return { data: [] } as Lista<SaldoApi>;
      throw e;
    }),
  ]);
  const s = (saldos.data ?? [])[0];
  let lista: DetalheBling["depositos"] = [];
  if (s?.depositos?.length) {
    const nomes = await nomesDepositos().catch(() => new Map<number, string>());
    lista = s.depositos
      .filter((d) => (d.saldoFisico ?? 0) !== 0 || (d.saldoVirtual ?? 0) !== 0)
      .map((d) => ({ nome: nomes.get(d.id) ?? `Depósito ${d.id}`, fisico: Number(d.saldoFisico ?? 0), virtual: Number(d.saldoVirtual ?? 0) }));
  }
  return {
    ...base,
    saldo: Number(prod.data?.estoque?.saldoVirtualTotal ?? s?.saldoVirtualTotal ?? base.saldo),
    localizacao: (prod.data?.estoque?.localizacao ?? "").trim(),
    saldoFisico: s?.saldoFisicoTotal ?? null,
    depositos: lista,
  };
}
