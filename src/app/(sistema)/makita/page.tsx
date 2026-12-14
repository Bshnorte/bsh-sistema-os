import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { blingConfigurado } from "@/lib/bling";
import EnvioPlanilhas, { type LoteAtivo } from "./EnvioPlanilhas";
import ConsultaMakita from "./ConsultaMakita";

// Aba "Makita / Bling" (protótipo aprovado por Marcus em 14/12/2026):
// preço à vista antecipado Makita, saldo do Bling (ao vivo) e saldo da
// Makita (planilha) lado a lado. Todos consultam; só o gestor envia planilhas.
export default async function PaginaMakita() {
  const usuario = await usuarioAtual();
  const supabase = await clienteDaSessao();
  const { data } = await supabase
    .from("makita_lotes")
    .select("tipo, arquivo, vigencia, linhas, ativado_em")
    .eq("situacao", "ativo");
  const lotes: LoteAtivo[] = (data ?? []) as LoteAtivo[];
  const estoque = lotes.find((l) => l.tipo === "estoque");

  return (
    <div className="tela-makita">
      <EnvioPlanilhas lotes={lotes} gestor={usuario.perfil === "gestor"} />
      {lotes.length === 0 ? (
        <section className="cartao">
          <p>
            Ainda não há planilhas da Makita no sistema.{" "}
            {usuario.perfil === "gestor" ? "Envie as três planilhas nos quadros acima." : "Peça ao gestor para enviar as planilhas."}
          </p>
        </section>
      ) : (
        <ConsultaMakita dataEstoque={estoque?.ativado_em ?? null} blingLigado={blingConfigurado()} />
      )}
    </div>
  );
}
