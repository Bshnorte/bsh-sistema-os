import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { carregarCatalogo } from "@/lib/catalogo-servidor";
import { prioridadeNaLoja, primeiraLinha, sugerirPadrao, SITUACOES_NA_LOJA, type Sugestao } from "@/lib/padronizacao";

export type LinhaPadrao = {
  os: number;
  numero: string;
  situacao: string;
  prioridade: number;
  texto: string;
  sugestao: Sugestao;
  aplicado: { funcao: string; modelo: string; tensao: string; marca: string; em: string } | null;
};

// Filtro largo no banco (o fino é prioridadeNaLoja): só nomes que podem ser "na loja".
const FILTRO_SITUACAO = [
  "situacao_nome.ilike.*equipamento*",
  "situacao_nome.ilike.or*ad*",
  "situacao_nome.ilike.*remontad*",
  "situacao_nome.ilike.*aprova*",
  "situacao_nome.ilike.sucata",
  "situacao_nome.ilike.teste",
].join(",");

/** Máquinas antigas (OS do Bling) que estão na loja, com a sugestão de nome padrão. Lido após exigirGestor. */
export async function carregarLinhas(): Promise<{ linhas: LinhaPadrao[]; aviso?: string }> {
  const admin = clienteAdmin();
  const os: { bling_id: number; numero: string; situacao_nome: string | null; equipamento: string | null }[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await admin
      .from("os_bling")
      .select("bling_id, numero, situacao_nome, equipamento")
      .or(FILTRO_SITUACAO)
      .order("bling_id")
      .range(de, de + 999);
    if (error) throw new Error(`Não consegui ler as OS: ${error.message}`);
    os.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const naLoja = os
    .map((o) => ({ ...o, prioridade: prioridadeNaLoja(o.situacao_nome) }))
    .filter((o): o is typeof o & { prioridade: number } => o.prioridade != null);
  const ids = naLoja.map((o) => o.bling_id);

  const servicos = new Map<number, { id: number | null; nome: string | null }[]>();
  const aplicados = new Map<number, LinhaPadrao["aplicado"]>();
  for (let i = 0; i < ids.length; i += 200) {
    const lote = ids.slice(i, i + 200);
    const [{ data: itens }, { data: padroes }] = await Promise.all([
      admin.from("os_bling_itens").select("os_bling_id, produto_bling_id, nome").eq("tipo", "servico").in("os_bling_id", lote),
      admin.from("os_bling_padrao").select("os_bling_id, funcao, modelo, tensao, marca, aplicado_em").in("os_bling_id", lote),
    ]);
    for (const it of itens ?? []) {
      const l = servicos.get(it.os_bling_id) ?? [];
      l.push({ id: it.produto_bling_id, nome: it.nome });
      servicos.set(it.os_bling_id, l);
    }
    for (const p of padroes ?? []) {
      aplicados.set(p.os_bling_id, { funcao: p.funcao, modelo: p.modelo, tensao: p.tensao ?? "", marca: p.marca ?? "", em: p.aplicado_em });
    }
  }

  const { catalogo, aviso } = await carregarCatalogo();
  const linhas = naLoja.map((o) => ({
    os: o.bling_id,
    numero: o.numero,
    situacao: o.situacao_nome ?? "",
    prioridade: o.prioridade,
    texto: primeiraLinha(o.equipamento),
    sugestao: sugerirPadrao({ equipamento: o.equipamento, servicos: servicos.get(o.bling_id) ?? [] }, catalogo),
    aplicado: aplicados.get(o.bling_id) ?? null,
  }));
  linhas.sort((a, b) => a.prioridade - b.prioridade || Number(b.numero) - Number(a.numero));
  return { linhas, aviso };
}

export { SITUACOES_NA_LOJA };
