import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { prioridadeNaLoja } from "@/lib/padronizacao";
import { chaveUsada, diasDesde, type MaquinaNaLoja, type PecaOrcada } from "@/lib/hunter";

export type ModeloNaLoja = { modelo: string; funcao: string; marca: string; qtd: number };
export type PecaDoModelo = { codigo: string; nome: string; vezes: number; valor: number | null };

type Padrao = { os_bling_id: number; funcao: string; modelo: string; tensao: string | null; marca: string | null };
type OS = { bling_id: number; numero: string; situacao_nome: string | null; data: string | null; total: number | null };

const chave = (m: string) => m.toUpperCase().replace(/[^A-Z0-9]/g, "");

async function lerTudo<T>(ler: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const todas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await ler(de, de + 999);
    if (error) throw new Error(`Não consegui ler os dados do Hunter: ${error.message}`);
    todas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return todas;
}

async function emLotes<T>(ids: number[], ler: (lote: number[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const todas: T[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await ler(ids.slice(i, i + 200));
    if (error) throw new Error(`Não consegui ler os dados do Hunter: ${error.message}`);
    todas.push(...(data ?? []));
  }
  return todas;
}

/**
 * Máquinas com nome padrão aplicado que ainda estão na loja.
 * Devolve a lista de modelos (para escolher) e, se um modelo foi escolhido,
 * as máquinas dele com as peças orçadas. Lido após exigirGestor.
 */
export async function carregarHunter(modelo: string): Promise<{
  modelos: ModeloNaLoja[];
  maquinas: MaquinaNaLoja[];
  usadas: Set<string>;
  destino: Map<string, number | null>;
}> {
  const admin = clienteAdmin();
  const padroes = await lerTudo<Padrao>((de, ate) =>
    admin.from("os_bling_padrao").select("os_bling_id, funcao, modelo, tensao, marca").order("os_bling_id").range(de, ate),
  );
  const os = await emLotes<OS>(padroes.map((p) => p.os_bling_id), (lote) =>
    admin.from("os_bling").select("bling_id, numero, situacao_nome, data, total").in("bling_id", lote),
  );
  const porId = new Map(os.map((o) => [o.bling_id, o]));
  const naLoja = padroes
    .map((p) => ({ p, o: porId.get(p.os_bling_id), prioridade: prioridadeNaLoja(porId.get(p.os_bling_id)?.situacao_nome) }))
    .filter((x): x is { p: Padrao; o: OS; prioridade: number } => Boolean(x.o) && x.prioridade != null);

  const grupos = new Map<string, ModeloNaLoja>();
  for (const { p } of naLoja) {
    const k = chave(p.modelo);
    const g = grupos.get(k) ?? { modelo: p.modelo, funcao: p.funcao, marca: p.marca ?? "", qtd: 0 };
    g.qtd += 1;
    grupos.set(k, g);
  }
  const modelos = [...grupos.values()].sort((a, b) => b.qtd - a.qtd || a.modelo.localeCompare(b.modelo));

  const k = chave(modelo);
  const doModelo = k ? naLoja.filter((x) => chave(x.p.modelo) === k) : [];
  const ids = doModelo.map((x) => x.p.os_bling_id);
  const [itens, usadasLinhas] = await Promise.all([
    emLotes<{ os_bling_id: number; codigo: string | null; nome: string | null; quantidade: number | null; valor_unitario: number | null }>(ids, (lote) =>
      admin.from("os_bling_itens").select("os_bling_id, codigo, nome, quantidade, valor_unitario").eq("tipo", "peca").in("os_bling_id", lote),
    ),
    emLotes<{ os_bling_id: number; codigo: string; destino_os_bling_id: number | null }>(ids, (lote) =>
      admin.from("hunter_pecas_usadas").select("os_bling_id, codigo, destino_os_bling_id").in("os_bling_id", lote),
    ),
  ]);
  const pecas = new Map<number, PecaOrcada[]>();
  for (const it of itens) {
    const codigo = String(it.codigo ?? "").trim();
    if (!codigo) continue;
    const l = pecas.get(it.os_bling_id) ?? [];
    l.push({ codigo, nome: it.nome ?? "", quantidade: Number(it.quantidade) || 1, valor: Number(it.valor_unitario) || 0 });
    pecas.set(it.os_bling_id, l);
  }
  const maquinas: MaquinaNaLoja[] = doModelo.map(({ p, o, prioridade }) => ({
    os: o.bling_id,
    numero: o.numero,
    situacao: o.situacao_nome ?? "",
    prioridade,
    dias: diasDesde(o.data),
    tensao: p.tensao ?? "",
    total: o.total == null ? null : Number(o.total),
    pecas: pecas.get(o.bling_id) ?? [],
  }));
  const usadas = new Set(usadasLinhas.map((u) => chaveUsada(u.os_bling_id, u.codigo)));
  const destino = new Map(usadasLinhas.map((u) => [chaveUsada(u.os_bling_id, u.codigo), u.destino_os_bling_id]));
  return { modelos, maquinas, usadas, destino };
}

/** Peças já lançadas em OS do modelo (todo o histórico), mais usadas primeiro. */
export async function pecasDoModelo(modelo: string): Promise<PecaDoModelo[]> {
  if (chave(modelo).length < 3) return [];
  const supabase = await clienteDaSessao();
  const { data, error } = await supabase.rpc("hunter_pecas_do_modelo", { p_modelo: modelo });
  if (error) throw new Error(`Não consegui ler as peças do modelo: ${error.message}`);
  return (data ?? []).map((p: { codigo: string; nome: string | null; vezes: number; valor: number | null }) => ({
    codigo: p.codigo, nome: p.nome ?? "", vezes: Number(p.vezes), valor: p.valor == null ? null : Number(p.valor),
  }));
}
