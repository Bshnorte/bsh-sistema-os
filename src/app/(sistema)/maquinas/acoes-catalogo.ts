"use server";

import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { clienteAdmin } from "@/lib/supabase/admin";
import { mensagemErroBling, sincronizarServicos } from "@/lib/bling-leitura";
import { montarCatalogo, type MaquinaDoCatalogo } from "@/lib/catalogo-maquinas";

/** Intervalo mínimo entre duas cópias da tabela de serviços (protege o limite do Bling). */
const INTERVALO_MS = 15 * 1000;

/**
 * Traz de novo a tabela de serviços do Bling (modelo recém-cadastrado lá
 * aparece na hora nas opções). Só leitura no Bling.
 */
export async function atualizarCatalogo(): Promise<{ catalogo: MaquinaDoCatalogo[]; aviso?: string }> {
  await usuarioAtual();
  let aviso: string | undefined;
  const { data: linha } = await clienteAdmin()
    .from("servicos_bling")
    .select("atualizado_em")
    .order("atualizado_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  const recente = linha && Date.now() - new Date(linha.atualizado_em).getTime() < INTERVALO_MS;
  if (!recente) {
    try {
      await sincronizarServicos();
    } catch (e) {
      aviso = `Não consegui ler o Bling agora: ${mensagemErroBling(e)}`;
    }
  }
  const supabase = await clienteDaSessao();
  const { data } = await supabase.from("servicos_bling").select("bling_id, nome, preco").eq("ativo", true);
  return { catalogo: montarCatalogo(data ?? [], { genericos: true }), aviso };
}
