import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { diaManaus } from "@/lib/painel";
import { somarDias } from "@/lib/painel-filtros";
import type { Contato } from "@/lib/painel-contatos";

// Contatos registrados no Painel. Tabela própria (painel_contatos), sem acesso pelo navegador.
export type LinhaContato = {
  id: number; bling_id: number; numero: string; fila: string; resultado: string; dia: string | null; motivo: string | null; obs: string | null;
  volta_em: string | null; feito_por: string; feito_em: string;
};
export const COLUNAS_CONTATO = "id, bling_id, numero, fila, resultado, dia, motivo, obs, volta_em, feito_por, feito_em";

export const paraTela = (l: LinhaContato, nomes: ReadonlyMap<string, string>): Contato => ({
  id: Number(l.id), bling_id: Number(l.bling_id), numero: l.numero, fila: l.fila, resultado: l.resultado, dia: l.dia, motivo: l.motivo, obs: l.obs, volta: l.volta_em,
  por: l.feito_por, quem: nomes.get(l.feito_por) ?? "Usuário", quando: diaManaus(l.feito_em),
  hora: new Date(l.feito_em).toLocaleTimeString("pt-BR", { timeZone: "America/Manaus", hour: "2-digit", minute: "2-digit" }),
});

/**
 * Contatos que valem, do mais novo para o mais antigo: todos das OS abertas, mais os últimos 30 dias
 * das que já saíram (histórico). null = a tabela ainda não existe ou não deu para ler: a tela segue sem o Registrar.
 */
export async function carregarContatos(osAbertas: ReadonlySet<number> | PromiseLike<ReadonlySet<number>>, hoje: string): Promise<Contato[] | null> {
  const admin = clienteAdmin();
  const linhas: LinhaContato[] = [];
  const desde = somarDias(hoje, -365);
  for (let de = 0; ; de += 1000) {
    const { data, error } = await admin.from("painel_contatos").select(COLUNAS_CONTATO).is("desfeito_em", null).gte("feito_em", `${desde}T00:00:00Z`).order("id", { ascending: false }).range(de, de + 999);
    if (error) { console.error("[painel] contatos:", error.message); return null; }
    linhas.push(...((data ?? []) as LinhaContato[]));
    if (!data || data.length < 1000) break;
  }
  const abertas = await osAbertas;
  const recente = somarDias(hoje, -30);
  const usadas = linhas.filter((l) => abertas.has(Number(l.bling_id)) || diaManaus(l.feito_em) >= recente);
  if (!usadas.length) return [];
  const { data: pessoas } = await admin.from("usuarios").select("id, nome").in("id", [...new Set(usadas.map((l) => l.feito_por))]);
  const nomes = new Map((pessoas ?? []).map((u) => [String(u.id), String(u.nome)]));
  return usadas.map((l) => paraTela(l, nomes));
}
