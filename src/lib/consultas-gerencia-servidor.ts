import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { carregarPainel } from "@/app/(sistema)/painel/dados";
import { calcularOs } from "@/lib/revisao-ia-servidor";
import {
  atrasadas, consulta, dinheiroPorEstacao, filaDaPessoa, lerMetas, lucroDaOs, metaDoMes, osDoCliente, paradas, pecasDaOs,
  prontasNaoRetiradas, situacaoDaOs, type CalculoConsulta, type Resultado,
} from "@/lib/consultas-gerencia";

// Executa uma consulta pronta da Gerência (pedaço 1, sem IA). Só leitura: nada muda no Bling.
// Base: o mesmo carregarPainel() da tela Painel e o calcularOs() da revisão da IA.

export type Pedido = { chave: string; dias?: number; texto?: string; os?: string };

const horaManaus = () => new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Manaus", hour: "2-digit", minute: "2-digit" });

async function blingIdDoNumero(numero: string): Promise<{ bling_id: number; situacao: string; total: number | null } | null> {
  const n = numero.replace(/\D/g, "");
  if (!n) return null;
  const { data } = await clienteAdmin().from("os_bling").select("bling_id, situacao_nome, total").eq("numero", n).order("bling_id", { ascending: false }).limit(1);
  const o = data?.[0];
  return o ? { bling_id: Number(o.bling_id), situacao: String(o.situacao_nome ?? "—"), total: o.total == null ? null : Number(o.total) } : null;
}

export async function executarConsulta(p: Pedido): Promise<Resultado> {
  const c = consulta(p.chave);
  if (!c) throw new Error("Consulta desconhecida.");
  const ctxBase = { lidoEm: horaManaus() };

  if (c.chave === "pecas" || c.chave === "lucro") {
    const achada = await blingIdDoNumero(p.os ?? "");
    const ctx = { ...ctxBase, nomeVendedor: () => null };
    if (!achada) return { titulo: c.nome, resumo: `Não achei a OS ${p.os ?? ""}.`, colunas: [], linhas: [], vazio: "Confira o número.", fonte: `Cópia do Bling. Lido às ${ctx.lidoEm}.` };
    const calc = await calcularOs(clienteAdmin(), achada.bling_id);
    const cc: CalculoConsulta = {
      numero: calc.os.numero,
      equipamento: calc.os.equipamento,
      situacao: calc.os.situacao,
      pecas: calc.pecas.map((x) => ({
        codigo: x.codigo, nome: x.nome, quantidade: x.quantidade, saldo: x.saldo, sacolas: x.sacolas, codigoAtual: x.codigoAtual, saldoAtual: x.saldoAtual,
        makitaSaldo: x.makita?.saldo ?? null, cobrado: x.cobrado, custo: x.custo, lucro: x.lucro,
      })),
      totais: calc.totais,
    };
    return c.chave === "pecas" ? pecasDaOs(cc, ctx) : lucroDaOs(cc, ctx);
  }

  const dados = await carregarPainel();
  const ctx = { ...ctxBase, nomeVendedor: (codigo: number) => dados.vendedores.get(codigo)?.nome ?? null };
  const lista = dados.lista;
  switch (c.chave) {
    case "paradas":
      return paradas(lista, p.dias ?? 5, ctx);
    case "os": {
      const aberta = lista.some((o) => o.numero === (p.os ?? "").replace(/\D/g, ""));
      const encerrada = aberta ? null : await blingIdDoNumero(p.os ?? "");
      return situacaoDaOs(lista, p.os ?? "", ctx, encerrada);
    }
    case "meta": {
      const { data } = await clienteAdmin().from("parametros_loja").select("valor").eq("chave", "metas_gerencia").maybeSingle();
      const m = dados.mes;
      return metaDoMes({ entraram: m.metrica.entraram, projecao: m.metrica.projecao, esperadoAteHoje: m.metrica.esperadoAteHoje, aprovacao: m.aprovacao, ticket: m.ticket }, lerMetas(data?.valor), ctx);
    }
    case "dinheiro":
      return dinheiroPorEstacao(lista, ctx);
    case "atrasadas":
      return atrasadas(lista, ctx);
    case "pessoa":
      return filaDaPessoa(lista, p.texto ?? "", ctx);
    case "cliente":
      return osDoCliente(lista, p.texto ?? "", ctx);
    case "prontas":
      return prontasNaoRetiradas(lista, dados.estadia, ctx);
    default:
      throw new Error("Consulta desconhecida.");
  }
}
