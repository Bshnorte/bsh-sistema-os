import "server-only";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import type { OsAnterior, ServicoBling } from "./OsAnteriores";

type Supa = Awaited<ReturnType<typeof clienteDaSessao>>;

/** Serviços ativos da tabela do Bling (já atualizada por quem chama). */
export async function listarServicos(supabase: Supa, incluirId: number | null = null): Promise<ServicoBling[]> {
  const { data } = await supabase.from("servicos_bling").select("bling_id, codigo, nome, preco, ativo").order("nome");
  return ((data ?? []) as { bling_id: number; codigo: string | null; nome: string; preco: number; ativo: boolean }[])
    .filter((x) => x.ativo || Number(x.bling_id) === incluirId)
    .map((x) => ({ id: Number(x.bling_id), codigo: x.codigo ?? "", nome: x.nome, preco: Number(x.preco) }));
}

/** OS anteriores do cliente no Bling (já lidas por quem chama), com a marca "mesma máquina". */
export async function listarOsAnteriores(
  supabase: Supa,
  contatoBling: number | null,
  maquina: { numero_serie: string | null; modelo: string | null } | null,
): Promise<OsAnterior[]> {
  if (!contatoBling) return [];
  const { data } = await supabase.from("os_bling").select("*").eq("contato_bling_id", contatoBling).order("data", { ascending: false }).limit(10);
  // Mesma máquina: série ou modelo, sem espaço/traço ("HR 2470" = "HR2470").
  const compacto = (t: string) => t.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const serie = compacto(maquina?.numero_serie ?? "");
  const modeloCompacto = compacto(maquina?.modelo ?? "");
  return ((data ?? []) as Record<string, unknown>[]).map((o) => ({
    id: Number(o.bling_id),
    numero: String(o.numero),
    data: (o.data as string | null) ?? null,
    conclusao: (o.data_conclusao as string | null) ?? null,
    situacao: (o.situacao_nome as string | null) ?? "",
    equipamento: (o.equipamento as string | null) ?? "",
    serie: (o.numero_serie as string | null) ?? "",
    problema: (o.problema as string | null) ?? "",
    obsServico: (o.observacoes_servico as string | null) ?? "",
    servicos: (o.servicos as OsAnterior["servicos"]) ?? [],
    pecas: (o.pecas as OsAnterior["pecas"]) ?? [],
    total: o.total === null ? null : Number(o.total),
    mesmaMaquina:
      (serie.length >= 4 && compacto(String(o.numero_serie ?? "")).includes(serie)) ||
      (modeloCompacto.length >= 3 && compacto(`${o.equipamento ?? ""} ${((o.servicos as { nome?: string }[] | null) ?? []).map((x) => x.nome ?? "").join(" ")}`).includes(modeloCompacto)),
  }));
}
