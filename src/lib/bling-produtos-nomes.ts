import "server-only";
import { blingGet, clienteAdmin, ErroBling } from "@/lib/bling";

// Nomes dos produtos do Bling para o de/para (gestor, 17/12/2026). SÓ LEITURA do Bling.
// A loja anota o código antigo no nome do produto ("COD.ANTIGO 1619P14111" ou
// "(1619P14111)"). Lemos todos os produtos ativos, página a página, e guardamos só os
// que têm esse tipo de anotação em bling_produtos_nomes. Depois a tabela de/para é
// recarregada (recarregar_pecas_de_para) e passa a conhecer esses pares.

type Lista<T> = { data?: T[] };
type ProdutoApi = { id: number; codigo?: string; nome?: string };

const pausa = (ms = 350) => new Promise((r) => setTimeout(r, ms));

/** O nome traz código antigo ou um código entre parênteses (mesma regra do SQL). */
export function nomeTemCodigo(nome: string): boolean {
  return /c[oó]d\.?\s*antigo/i.test(nome) || /\(\s*[0-9A-Za-z][0-9A-Za-z \-]{4,16}\*?\s*\)/.test(nome);
}

export type ParteLeitura = { proxima: number | null; lidos: number; guardados: number };

/**
 * Lê do Bling as páginas a partir de `pagina` (100 produtos cada) por até `segundos`
 * e guarda os nomes com código. `inicio` = hora do começo da rodada (para apagar, no
 * fim, os produtos que saíram do Bling ou mudaram de nome).
 */
export async function lerProdutosBling(pagina: number, inicio: string, segundos = 40): Promise<ParteLeitura> {
  const admin = clienteAdmin();
  const ate = Date.now() + segundos * 1000;
  let lidos = 0;
  let guardados = 0;
  let p = Math.max(1, Math.floor(pagina));
  for (; Date.now() < ate && p <= 2000; p++) {
    const r = await blingGet<Lista<ProdutoApi>>("/produtos", { criterio: 2, tipo: "P", limite: 100, pagina: p });
    const parte = r.data ?? [];
    lidos += parte.length;
    const linhas = parte
      .filter((x) => x.codigo && x.nome && nomeTemCodigo(x.nome))
      .map((x) => ({ bling_id: x.id, codigo: String(x.codigo).trim(), nome: String(x.nome).trim(), lido_em: new Date().toISOString() }));
    if (linhas.length) {
      const { error } = await admin.from("bling_produtos_nomes").upsert(linhas);
      if (error) {
        throw new ErroBling(
          "BANCO",
          /does not exist|não existe/i.test(error.message) ? "Aplique o SQL 20261217030000 (nomes dos produtos do Bling) no Supabase." : "Não consegui guardar os nomes dos produtos.",
        );
      }
      guardados += linhas.length;
    }
    if (parte.length < 100) {
      // Fim: tira o que não foi visto nesta rodada.
      await admin.from("bling_produtos_nomes").delete().lt("lido_em", inicio);
      return { proxima: null, lidos, guardados };
    }
    await pausa();
  }
  return { proxima: p, lidos, guardados };
}
