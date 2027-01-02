import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { contaDaRecusada, type ContaRecusada, type Destino, type FormaPagamento } from "@/lib/fechamento";
import { listaExcecao } from "@/lib/orcamento-servidor";
import { desdeQuando, diaManaus, type Estadia, type Mudanca } from "@/lib/painel";
import type { Aprovacao } from "@/lib/decisao";
import type { OsPainel } from "../painel/dados";

// Recusas registradas e a conta (taxa e estadia) das recusadas que seguem na loja. Só leitura.
/** mao = passada ao Bling à mão (função desligada). "feito" = gravada e conferida lá. */
export type Envio = "mao" | "fila" | "feito" | "divergente" | "cancelado";
export type AprovacaoFeita = Aprovacao & { id: number; envio: Envio; erro: string | null; por: string; quem: string; quando: string };
export type RecusaFeita = {
  envio: Envio; erro: string | null;
  id: number; motivo: string; detalhe: string | null; destino: Destino; dia: string | null; taxa: number; motoboy: number;
  isenta: boolean; porqueIsentou: string | null; pagamento: FormaPagamento | null; por: string; quem: string; quando: string;
};
type LinhaRecusa = {
  id: number; bling_id: number; motivo: string; detalhe: string | null; destino: string; dia: string | null; taxa: number | string; motoboy: number | string;
  isenta: boolean; porque_isentou: string | null; pagamento: string | null; feito_por: string; feito_em: string; envio?: Envio; erro?: string | null;
};

/** Recusas valendo, por OS. null = falta rodar o SQL (ou não deu para ler): a tela abre sem o botão da recusa. */
export async function lerRecusas(ids: number[]): Promise<Map<number, RecusaFeita> | null> {
  const admin = clienteAdmin();
  const linhas: LinhaRecusa[] = [];
  for (let i = 0; i === 0 || i < ids.length; i += 200) {
    // "*": antes do SQL da aprovação comercial as colunas do envio ainda não existem.
    const { data, error } = await admin.from("fechamento_recusas").select("*").is("desfeito_em", null).in("bling_id", ids.slice(i, i + 200));
    if (error) { console.error("[fechamento] recusas:", error.message); return null; }
    linhas.push(...((data ?? []) as LinhaRecusa[]));
  }
  const nomes = await nomesDe(linhas.map((l) => l.feito_por));
  return new Map(linhas.map((l) => [Number(l.bling_id), {
    id: Number(l.id), motivo: l.motivo, detalhe: l.detalhe, destino: l.destino as Destino, dia: l.dia, taxa: Number(l.taxa), motoboy: Number(l.motoboy),
    isenta: l.isenta, porqueIsentou: l.porque_isentou, pagamento: l.pagamento as FormaPagamento | null, por: l.feito_por, quem: nomes.get(l.feito_por) ?? "Usuário", quando: diaManaus(l.feito_em),
    envio: l.envio ?? "mao", erro: l.erro ?? null,
  }]));
}
async function nomesDe(ids: string[]): Promise<Map<string, string>> {
  const { data } = ids.length ? await clienteAdmin().from("usuarios").select("id, nome").in("id", [...new Set(ids)]) : { data: [] };
  return new Map((data ?? []).map((u) => [String(u.id), String(u.nome)]));
}

/** Aprovações valendo, por OS. null = falta rodar o SQL: a tela segue como antes. */
export async function lerAprovacoes(ids: number[]): Promise<Map<number, AprovacaoFeita> | null> {
  const linhas: Record<string, never>[] = [];
  for (let i = 0; i === 0 || i < ids.length; i += 200) {
    const { data, error } = await clienteAdmin().from("fechamento_aprovacoes")
      .select("id, bling_id, valor, desconto, cheio, brinde, condicao, ja_pago, recebido, a_receber, receber_em, dia, obs, envio, erro, feito_por, feito_em").is("desfeito_em", null).in("bling_id", ids.slice(i, i + 200));
    if (error) { console.error("[fechamento] aprovações:", error.message); return null; }
    linhas.push(...((data ?? []) as never[]));
  }
  const nomes = await nomesDe(linhas.map((l) => l.feito_por));
  return new Map(linhas.map((l) => [Number(l.bling_id), {
    id: Number(l.id), valor: Number(l.valor), desconto: Number(l.desconto), cheio: Number(l.cheio), brinde: l.brinde, condicao: l.condicao, jaPago: Number(l.ja_pago), recebido: Number(l.recebido), aReceber: Number(l.a_receber),
    receberEm: l.receber_em, dia: l.dia, obs: l.obs, envio: l.envio, erro: l.erro, por: l.feito_por, quem: nomes.get(l.feito_por) ?? "Usuário", quando: diaManaus(l.feito_em),
  }]));
}

/** Estadia de cada recusada na loja, desde que ficou remontada. O dia combinado é o do Bling; sem ele, o que foi registrado na recusa. */
export async function contasDasRecusadas(lista: OsPainel[], recusas: ReadonlyMap<number, RecusaFeita>, estadia: Estadia, hoje: string): Promise<Record<number, ContaRecusada>> {
  if (!lista.length) return {};
  const admin = clienteAdmin(), ids = lista.map((o) => o.bling_id), prontas = lista.filter((o) => o.chave === "remontado").map((o) => o.bling_id);
  const os = new Map<number, { contato: number; data: string | null; conclusao: string | null; situacao: string | null }>(), hist = new Map<number, Mudanca[]>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin.from("os_bling").select("bling_id, contato_bling_id, data, data_conclusao, situacao_nome").in("bling_id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const o of data ?? []) os.set(Number(o.bling_id), { contato: Number(o.contato_bling_id), data: o.data, conclusao: o.data_conclusao, situacao: o.situacao_nome });
  }
  for (let i = 0; i < prontas.length; i += 100) {
    const { data, error } = await admin.from("os_bling_situacoes").select("bling_id, situacao_nome, visto_em, origem").in("bling_id", prontas.slice(i, i + 100)).order("visto_em");
    if (error) throw new Error(error.message);
    for (const h of data ?? []) hist.set(Number(h.bling_id), [...(hist.get(Number(h.bling_id)) ?? []), h as Mudanca]);
  }
  const excecao = await listaExcecao();
  return Object.fromEntries(lista.map((o) => {
    const x = os.get(o.bling_id), r = recusas.get(o.bling_id);
    // A OS inviável ou em Montar equipamento ainda não está pronta para sair.
    const q = o.chave === "remontado" && x ? desdeQuando({ situacao_nome: x.situacao, data: x.data, data_conclusao: x.conclusao }, hist.get(o.bling_id) ?? []) : null;
    // Sem o dia exato em que ficou pronta: a conclusão do Bling ou o começo do nosso registro, nunca a data de entrada, que cobraria a mais.
    const conclusao = x?.conclusao && !x.conclusao.startsWith("0000") ? x.conclusao : null;
    const pronta = q ? (q.estimado ? conclusao ?? q.inicioRegistro : q.desde)?.slice(0, 10) ?? null : null;
    return [o.bling_id, contaDaRecusada({ destino: r?.destino ?? null, combinada: o.dataPrevista ?? r?.dia ?? null, pronta, incerta: Boolean(q?.estimado && !conclusao), semEstadia: Boolean(x && excecao.has(x.contato)) }, estadia, hoje)];
  }));
}
