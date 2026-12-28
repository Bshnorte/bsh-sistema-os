import { usuarioAtual } from "@/lib/usuario";
import { blingConfigurado } from "@/lib/bling";
import { redirect } from "next/navigation";
import { lerVendas } from "@/lib/fechamento-vendas-servidor";
import Cotacao from "./Cotacao";

// Cotação rápida (balcão e telefone), modelo v7 aprovado por Marcus em 21/12/2026.
// Pedaço 1: só consulta. Não grava no Bling, não cria pedido nem manda mensagem.
export default async function PaginaCotacao({ searchParams }: { searchParams: Promise<{ venda?: string | string[] }> }) {
  const eu = await usuarioAtual();
  if (eu.perfil !== "gestor" && eu.perfil !== "vendedor") {
    return <section className="cartao"><p>A cotação rápida mostra custo e margem: só gestor e vendedor abrem esta tela.</p></section>;
  }
  const id = Number((await searchParams).venda);
  const venda = Number.isSafeInteger(id) && id > 0 ? (await lerVendas({ id }))?.[0] ?? null : null;
  if (venda && venda.situacao !== "aberta") redirect(`/fechamento?venda=${id}`);
  return <Cotacao key={venda?.id ?? 0} blingLigado={blingConfigurado()} venda={venda} />;
}
