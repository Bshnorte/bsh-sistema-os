import "server-only";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { mensagemErroBling, servicosEmDia } from "@/lib/bling-leitura";
import { montarCatalogo, type MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";

/** Catálogo de máquinas (serviços ativos do Bling). Nunca impede o cadastro. */
export async function carregarCatalogo(): Promise<{ catalogo: MaquinaDoCatalogo[]; aviso?: string }> {
  let aviso: string | undefined;
  try {
    await servicosEmDia();
  } catch (e) {
    aviso = `Tabela de serviços do Bling não foi atualizada agora: ${mensagemErroBling(e)}`;
  }
  const supabase = await clienteDaSessao();
  const { data } = await supabase.from("servicos_bling").select("bling_id, nome, preco").eq("ativo", true);
  return { catalogo: montarCatalogo(data ?? [], { genericos: true }), aviso };
}
