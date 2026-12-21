import { usuarioAtual } from "@/lib/usuario";
import { blingConfigurado } from "@/lib/bling";
import Cotacao from "./Cotacao";

// Cotação rápida (balcão e telefone), modelo v7 aprovado por Marcus em 21/12/2026.
// Pedaço 1: só consulta. Não grava no Bling, não cria pedido nem manda mensagem.
export default async function PaginaCotacao() {
  const eu = await usuarioAtual();
  if (eu.perfil !== "gestor" && eu.perfil !== "vendedor") {
    return <section className="cartao"><p>A cotação rápida mostra custo e margem: só gestor e vendedor abrem esta tela.</p></section>;
  }
  return <Cotacao blingLigado={blingConfigurado()} />;
}
