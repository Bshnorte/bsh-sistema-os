import "server-only";
import { timingSafeEqual } from "node:crypto";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { montarCatalogo } from "@/lib/catalogo-maquinas";
import { sugerirPadrao } from "@/lib/padronizacao";
import { hojeManaus } from "@/lib/atendimento";
import {
  acharChave, decisaoEstimativa, montarEstimativas, MESES_HISTORICO, MINIMO_APROVADAS, type Estimativa, type OsParaEstimativa, type PecaDaOs,
} from "@/lib/estimativa-modelo";

// Estimativa de gasto por modelo, pré-calculada 1x por dia (gestor, 16/12/2026).
// Lê só o nosso banco (cópia das OS do Bling): nada é lido nem gravado no Bling.
// Quem recalcula: a rotina do banco (pg_cron, de madrugada) ou o botão do gestor no Diagnóstico.

type Item = { tipo: string; produto_bling_id: number | null; nome: string | null; quantidade: number | null; valor_unitario: number | null; desconto: number | null };
type LinhaOs = { bling_id: number; data: string | null; situacao_nome: string | null; total: number | string | null; equipamento: string | null; os_bling_itens: Item[] | null };

export type ResultadoRecalculo = { modelos: number; comEstimativa: number; os: number; ms: number };

function inicioDoHistorico(): string {
  const d = new Date(hojeManaus() + "T12:00:00Z");
  d.setUTCMonth(d.getUTCMonth() - MESES_HISTORICO);
  return d.toISOString().slice(0, 10);
}

/** Recalcula todas as estimativas e troca o conteúdo da tabela. */
export async function recalcularEstimativas(): Promise<ResultadoRecalculo> {
  const inicio = Date.now();
  const calculadoEm = new Date().toISOString();
  const admin = clienteAdmin();

  const [servicos, padroes] = await Promise.all([
    admin.from("servicos_bling").select("bling_id, nome, preco"),
    admin.from("os_bling_padrao").select("os_bling_id, modelo"),
  ]);
  if (servicos.error) throw new Error(`Não consegui ler o catálogo: ${servicos.error.message}`);
  const catalogo = montarCatalogo((servicos.data ?? []) as { bling_id: number; nome: string; preco: number | null }[]);
  const padrao = new Map<number, string>();
  for (const p of (padroes.data ?? []) as { os_bling_id: number; modelo: string }[]) padrao.set(Number(p.os_bling_id), p.modelo);

  const desde = inicioDoHistorico();
  const oss: OsParaEstimativa[] = [];
  let lidas = 0;
  for (let de = 0; ; de += 500) {
    const { data, error } = await admin
      .from("os_bling")
      .select("bling_id, data, situacao_nome, total, equipamento, os_bling_itens(tipo, produto_bling_id, nome, quantidade, valor_unitario, desconto)")
      .gte("data", desde)
      .order("bling_id")
      .range(de, de + 499);
    if (error) throw new Error(`Não consegui ler as OS: ${error.message}`);
    const linhas = (data ?? []) as unknown as LinhaOs[];
    lidas += linhas.length;
    for (const o of linhas) {
      if (!decisaoEstimativa(o.situacao_nome)) continue;
      const itens = o.os_bling_itens ?? [];
      let modelo = padrao.get(Number(o.bling_id)) ?? "";
      if (!modelo) {
        const s = sugerirPadrao(
          { equipamento: o.equipamento, servicos: itens.filter((i) => i.tipo === "servico").map((i) => ({ id: i.produto_bling_id, nome: i.nome })) },
          catalogo,
        );
        // Só modelo reconhecido com segurança (serviço da OS ou código do catálogo no texto).
        if (s.confianca === "alta" || s.confianca === "media") modelo = s.modelo;
      }
      if (!modelo) continue;
      const pecas: PecaDaOs[] = itens.filter((i) => i.tipo === "peca");
      oss.push({ modelo, situacao: o.situacao_nome, total: o.total, data: o.data, pecas });
    }
    if (linhas.length < 500) break;
  }

  const lista = montarEstimativas(oss);
  for (let i = 0; i < lista.length; i += 200) {
    const lote = lista.slice(i, i + 200).map((e) => ({
      chave: e.chave, modelo: e.modelo, aprovadas: e.aprovadas, recusadas: e.recusadas, dados: e, calculado_em: calculadoEm,
    }));
    const { error } = await admin.from("estimativas_modelo").upsert(lote, { onConflict: "chave" });
    if (error) throw new Error(`Não consegui gravar as estimativas: ${error.message}`);
  }
  await admin.from("estimativas_modelo").delete().lt("calculado_em", calculadoEm);

  return { modelos: lista.length, comEstimativa: lista.filter((e) => e.aprovadas >= MINIMO_APROVADAS).length, os: lidas, ms: Date.now() - inicio };
}

/** Confere o segredo da rotina do banco (o mesmo da atualização das OS). */
export async function segredoDaRotinaConfere(segredo: string): Promise<boolean> {
  if (!segredo) return false;
  const { data } = await clienteAdmin().from("atualizacao_os_bling").select("segredo").eq("id", 1).maybeSingle();
  const certo = (data as { segredo?: string } | null)?.segredo;
  if (!certo) return false;
  const a = Buffer.from(segredo);
  const b = Buffer.from(certo);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type RespostaEstimativa =
  | { tipo: "estimativa"; estimativa: Estimativa; calculadoEm: string }
  | { tipo: "pouco"; modelo: string; aprovadas: number }
  | { tipo: "nada" }
  | { tipo: "sem-tabela" };

/** Estimativa do modelo escrito na tela (leitura pela sessão: qualquer usuário ativo). */
export async function lerEstimativa(texto: string): Promise<RespostaEstimativa> {
  const supabase = await clienteDaSessao();
  const chaves = await supabase.from("estimativas_modelo").select("chave");
  if (chaves.error) return { tipo: "sem-tabela" };
  const chave = acharChave((chaves.data ?? []).map((c) => String(c.chave)), texto);
  if (!chave) return { tipo: "nada" };
  const { data } = await supabase.from("estimativas_modelo").select("dados, aprovadas, modelo, calculado_em").eq("chave", chave).maybeSingle();
  if (!data) return { tipo: "nada" };
  const e = data.dados as Estimativa;
  if (Number(data.aprovadas) < MINIMO_APROVADAS) return { tipo: "pouco", modelo: String(data.modelo), aprovadas: Number(data.aprovadas) };
  return { tipo: "estimativa", estimativa: e, calculadoEm: String(data.calculado_em) };
}

/** Situação da tabela para o Diagnóstico. */
export async function situacaoEstimativas(): Promise<{ existe: boolean; modelos: number; comEstimativa: number; calculadoEm: string | null }> {
  const admin = clienteAdmin();
  const todos = await admin.from("estimativas_modelo").select("chave", { count: "exact", head: true });
  if (todos.error) return { existe: false, modelos: 0, comEstimativa: 0, calculadoEm: null };
  const [com, ultimo] = await Promise.all([
    admin.from("estimativas_modelo").select("chave", { count: "exact", head: true }).gte("aprovadas", MINIMO_APROVADAS),
    admin.from("estimativas_modelo").select("calculado_em").order("calculado_em", { ascending: false }).limit(1).maybeSingle(),
  ]);
  return { existe: true, modelos: todos.count ?? 0, comEstimativa: com.count ?? 0, calculadoEm: (ultimo.data?.calculado_em as string | undefined) ?? null };
}
