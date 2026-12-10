import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { prioridadeNaLoja } from "@/lib/padronizacao";
import { chaveModelo, chaveUsada, diasDesde, tipoDaMaquina, type MaquinaNaLoja, type PecaOrcada } from "@/lib/hunter";

export type ModeloNaLoja = { modelo: string; funcao: string; marca: string; qtd: number };
export type TipoNaLoja = { chave: string; nome: string; qtd: number };
export type PecaDoModelo = { codigo: string; nome: string; vezes: number; valor: number | null };
/** Máquina parada na loja com nome padrão, ainda sem as peças. */
export type Parada = Omit<MaquinaNaLoja, "pecas"> & { funcao: string; modelo: string; marca: string; tipo: { chave: string; nome: string } };

type Padrao = { os_bling_id: number; funcao: string; modelo: string; tensao: string | null; marca: string | null };
type OS = { bling_id: number; numero: string; situacao_nome: string | null; data: string | null; total: number | null };
type Resposta<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

async function lerTudo<T>(ler: (de: number, ate: number) => Resposta<T>): Promise<T[]> {
  const todas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await ler(de, de + 999);
    if (error) throw new Error(`Não consegui ler os dados do Hunter: ${error.message}`);
    todas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return todas;
}

async function emLotes<T>(ids: number[], ler: (lote: number[]) => Resposta<T>): Promise<T[]> {
  const todas: T[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await ler(ids.slice(i, i + 200));
    if (error) throw new Error(`Não consegui ler os dados do Hunter: ${error.message}`);
    todas.push(...(data ?? []));
  }
  return todas;
}

/** Todas as máquinas com nome padrão paradas na loja, mais as listas de tipos e modelos. Lido após exigirGestor. */
export async function carregarParadas(): Promise<{ paradas: Parada[]; tipos: TipoNaLoja[]; modelos: ModeloNaLoja[] }> {
  const admin = clienteAdmin();
  const padroes = await lerTudo<Padrao>((de, ate) =>
    admin.from("os_bling_padrao").select("os_bling_id, funcao, modelo, tensao, marca").order("os_bling_id").range(de, ate),
  );
  const os = await emLotes<OS>(padroes.map((p) => p.os_bling_id), (lote) =>
    admin.from("os_bling").select("bling_id, numero, situacao_nome, data, total").in("bling_id", lote),
  );
  const porId = new Map(os.map((o) => [o.bling_id, o]));
  const paradas: Parada[] = [];
  for (const p of padroes) {
    const o = porId.get(p.os_bling_id);
    const prioridade = prioridadeNaLoja(o?.situacao_nome);
    if (!o || prioridade == null) continue;
    paradas.push({
      os: o.bling_id, numero: o.numero, situacao: o.situacao_nome ?? "", prioridade, dias: diasDesde(o.data),
      tensao: p.tensao ?? "", total: o.total == null ? null : Number(o.total),
      funcao: p.funcao, modelo: p.modelo, marca: p.marca ?? "", tipo: tipoDaMaquina(p.funcao, p.modelo),
    });
  }
  const tipos = new Map<string, TipoNaLoja>();
  const modelos = new Map<string, ModeloNaLoja>();
  for (const m of paradas) {
    const t = tipos.get(m.tipo.chave) ?? { ...m.tipo, qtd: 0 };
    t.qtd += 1;
    tipos.set(m.tipo.chave, t);
    const k = chaveModelo(m.modelo);
    const g = modelos.get(k) ?? { modelo: m.modelo, funcao: m.funcao, marca: m.marca, qtd: 0 };
    g.qtd += 1;
    modelos.set(k, g);
  }
  return {
    paradas,
    tipos: [...tipos.values()].sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome)),
    modelos: [...modelos.values()].sort((a, b) => b.qtd - a.qtd || a.modelo.localeCompare(b.modelo)),
  };
}

/** Junta as peças orçadas e as peças já usadas às máquinas escolhidas. */
export async function comPecas(lista: Parada[]): Promise<{ maquinas: MaquinaNaLoja[]; usadas: Set<string>; destino: Map<string, number | null> }> {
  const admin = clienteAdmin();
  const ids = lista.map((m) => m.os);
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
  const maquinas: MaquinaNaLoja[] = lista.map((m) => ({
    os: m.os, numero: m.numero, situacao: m.situacao, prioridade: m.prioridade, dias: m.dias,
    tensao: m.tensao, total: m.total, pecas: pecas.get(m.os) ?? [],
  }));
  return {
    maquinas,
    usadas: new Set(usadasLinhas.map((u) => chaveUsada(u.os_bling_id, u.codigo))),
    destino: new Map(usadasLinhas.map((u) => [chaveUsada(u.os_bling_id, u.codigo), u.destino_os_bling_id])),
  };
}

/** Peças já lançadas em OS do modelo (todo o histórico), mais usadas primeiro. */
export async function pecasDoModelo(modelo: string): Promise<PecaDoModelo[]> {
  if (chaveModelo(modelo).length < 3) return [];
  const supabase = await clienteDaSessao();
  const { data, error } = await supabase.rpc("hunter_pecas_do_modelo", { p_modelo: modelo });
  if (error) throw new Error(`Não consegui ler as peças do modelo: ${error.message}`);
  return (data ?? []).map((p: { codigo: string; nome: string | null; vezes: number; valor: number | null }) => ({
    codigo: p.codigo, nome: p.nome ?? "", vezes: Number(p.vezes), valor: p.valor == null ? null : Number(p.valor),
  }));
}
