import "server-only";
import type { EstadoEtiqueta } from "@/lib/etiqueta";
import { combinadoAReceber } from "@/lib/fechamento";
import { itemDaApi, type ItemApi } from "@/lib/orcamento-servidor";
import type { Estadia } from "@/lib/painel";
import { conhecidoDe, saldoDaRetirada, type LinhaDoValor, type Saldo } from "@/lib/retirada";
import { clienteAdmin } from "@/lib/supabase/admin";
import { contasDasRecusadas, lerRecusas } from "../fechamento/dados";
import type { OsPainel } from "./dados";

// Retiradas pedidas no Painel (tabelas retiradas e retirada_papeis, sem acesso pelo navegador) e o saldo de cada OS pronta.
export type Retirada = {
  id: string; bling_id: number; numero: string; cliente: string; maquina: string; /** A OS já está encerrada no Bling: a retirada acabou. */ saiu?: boolean; saldo: number | null; /** O que se sabe quando só a taxa de armazenagem está a conferir. */ parcial: number | null; conferir: string | null; atendente: string; /** Instante do pedido. */ quando: string; lote: string | null;
  papel: { estado: EstadoEtiqueta; detalhe: string | null; em: string; /** Quantos papéis saíram. */ vezes: number } | null;
};
type LinhaPapel = { id: number; estado: string; detalhe: string | null; pedido_em: string; trabalho_id: number | null };
export type LinhaRetirada = {
  id: string; lote: string | null; bling_id: number; numero: string; cliente: string; maquina: string; saldo: number | string | null; conferir: string | null; linhas: LinhaDoValor[] | null;
  atendente: string; pedida_em: string; retirada_papeis: LinhaPapel[];
};
export const COLUNAS_RETIRADA = "id, lote, bling_id, numero, cliente, maquina, saldo, conferir, linhas, atendente, pedida_em, retirada_papeis(id, estado, detalhe, pedido_em, trabalho_id)";
export const ultimoPapel = (l: LinhaRetirada): LinhaPapel | undefined => [...l.retirada_papeis].sort((a, b) => Number(b.id) - Number(a.id))[0];

export function retiradaParaTela(l: LinhaRetirada): Retirada {
  const p = ultimoPapel(l);
  return {
    id: l.id, bling_id: Number(l.bling_id), numero: l.numero, cliente: l.cliente, maquina: l.maquina, saldo: l.saldo == null ? null : Number(l.saldo), parcial: l.saldo == null ? conhecidoDe({ valor: null, linhas: l.linhas }) : null, conferir: l.conferir, atendente: l.atendente, quando: l.pedida_em, lote: l.lote,
    papel: p ? { estado: p.estado as EstadoEtiqueta, detalhe: p.detalhe, em: p.pedido_em, vezes: l.retirada_papeis.filter((x) => x.estado === "impressa").length } : null,
  };
}

/** Retiradas valendo, só das OS pedidas. null = falta rodar o SQL (ou não deu para ler): a tela segue sem o botão. */
export async function carregarRetiradas(ids: number[]): Promise<Retirada[] | null> {
  const linhas: LinhaRetirada[] = [];
  for (let i = 0; i === 0 || i < ids.length; i += 200) {
    const { data, error } = await clienteAdmin().from("retiradas").select(COLUNAS_RETIRADA).is("cancelada_em", null).in("bling_id", ids.slice(i, i + 200));
    if (error) { console.error("[painel] retiradas:", error.message); return null; }
    linhas.push(...((data ?? []) as unknown as LinhaRetirada[]));
  }
  return linhas.map(retiradaParaTela);
}

/** Falta o SQL do aviso das 2 horas? Só para avisar o gestor na tela. */
export async function semUrgencia(): Promise<boolean> {
  return Boolean((await clienteAdmin().from("retiradas").select("urgencia_em").limit(1)).error);
}

/** Saldo de cada OS que pode sair. Leitura que falha não derruba a tela nem vira zero: a OS sai como "conferir". `comItens` separa serviço, peças e desconto para o papel. */
export async function saldosDasProntas(lista: OsPainel[], estadia: Estadia, hoje: string, comItens = false): Promise<Map<number, Saldo>> {
  const prontas = lista.filter((o) => o.retirar), remontadas = prontas.filter((o) => o.retirar!.pronta === "remontado"), ids = prontas.map((o) => o.bling_id);
  if (!ids.length) return new Map();
  const admin = clienteAdmin();
  const [excecao, combinados, recusas, itens] = await Promise.all([
    admin.from("parametros_loja").select("valor").eq("chave", "lista_excecao").maybeSingle()
      .then(({ data, error }) => (error ? null : new Set((Array.isArray(data?.valor) ? (data.valor as unknown[]) : []).map(Number)))),
    lerCombinados(ids),
    lerRecusas(remontadas.map((o) => o.bling_id)).catch(() => null),
    comItens ? lerItens(ids) : null,
  ]);
  // A remontada com a marca de manutenção inviável também já está pronta: a conta é a mesma.
  const contas = recusas ? await contasDasRecusadas(remontadas.map((o) => ({ ...o, chave: "remontado" })), recusas, estadia, hoje).catch(() => null) : null;
  return new Map(prontas.map((o) => {
    const { pronta, garantia, contato } = o.retirar!, r = recusas?.get(o.bling_id);
    return [o.bling_id, saldoDaRetirada({
      pronta, garantia, valor: o.valor, falta: o.falta, pago: o.pago, conferirPagamento: o.conferirPagamento, obs: o.textoBusca, taxa: o.taxaReceber,
      dias: o.dias, estimado: o.estimado, semEstadia: excecao && excecao.has(contato),
      recusa: contas ? { combinado: r ? combinadoAReceber(r, o.taxaReceber) : null, motoboy: r?.pagamento === "depois" ? r.motoboy : 0, estadia: contas[o.bling_id]?.estadia ?? null } : undefined,
      combinado: combinados && (combinados.get(o.bling_id) ?? null), itens: itens?.get(o.bling_id),
    }, estadia)];
  }));
}

/** Soma dos serviços e das peças de cada OS, com a mesma conta do orçamento em PDF. Sem conseguir ler, o papel sai com uma linha só. */
async function lerItens(ids: number[]): Promise<Map<number, { servicos: number; pecas: number }>> {
  const { data, error } = await clienteAdmin().from("os_bling").select("bling_id, servicos:bruto->servicos, pecas:bruto->pecas").in("bling_id", ids);
  if (error) console.error("[retirada] itens:", error.message);
  const soma = (l: unknown, servico: boolean) => (Array.isArray(l) ? (l as ItemApi[]).reduce((s, i) => s + itemDaApi(i, servico).total, 0) : 0);
  return new Map((data ?? []).map((o) => [Number(o.bling_id), { servicos: soma(o.servicos, true), pecas: soma(o.pecas, false) }]));
}

/** Valor combinado na Central de Fechamento, por OS. undefined = não deu para ler (a tabela que ainda não existe conta como nenhum). */
async function lerCombinados(ids: number[]): Promise<Map<number, number> | undefined> {
  const m = new Map<number, number>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await clienteAdmin().from("fechamento_combinados").select("bling_id, cheio, desconto").is("desfeito_em", null).in("bling_id", ids.slice(i, i + 200));
    if (error) return ["42P01", "PGRST205"].includes(error.code) ? m : undefined;
    for (const c of data ?? []) m.set(Number(c.bling_id), Math.round((Number(c.cheio) - Number(c.desconto)) * 100) / 100);
  }
  return m;
}
