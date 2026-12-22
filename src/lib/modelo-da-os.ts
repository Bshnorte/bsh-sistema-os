// Modelo gravado x modelo escrito na OS (gestor, 22/12/2026). O nome padrão em lote de 09/12 pegou o
// modelo do serviço lançado na OS, que muitas vezes é de outra máquina: a OS "MARTELETE HR2630 127V
// MAKITA" ficou gravada como GBH 2-24 D Bosch e não aparecia na busca do HR2630.
// - Certo (corrige sozinho no Hunter): o "modelo" é só uma voltagem, ou a marca escrita é outra.
// - Provável (o gestor confere em "Nome padrão"): só o modelo é diferente; pode ser só a escrita.
// Nada é gravado aqui e nada muda no Bling.

import { familiaModelo, maisComum, modeloCerto, modeloSoTensao } from "./hunter.ts";
import { funcaoProvavel, lerMarca } from "./padronizacao.ts";

export const CORRIGIDO_PELO_GESTOR = "corrigido pelo gestor";

export type NomeGravado = { funcao: string; modelo: string; marca: string | null; origem?: string | null };
export type Acerto = { funcao: string; modelo: string; marca: string; certo: boolean };

/** Um nome só (a grafia mais comum) para cada família de modelo já conhecida. */
export function nomesDasFamilias(modelos: string[]): Map<string, string> {
  const grupos = new Map<string, string[]>();
  for (const m of modelos) {
    const f = modeloSoTensao(m) ? "" : familiaModelo(m);
    if (f) grupos.set(f, [...(grupos.get(f) ?? []), m.replace(/[^\p{L}\p{N})]+$/u, "")]);
  }
  return new Map([...grupos].map(([f, l]) => [f, maisComum(l)]));
}

/** O nome pelo que está escrito na OS, quando contradiz o gravado; null se está tudo certo. */
export function acertarModelo(texto: string, gravado: NomeGravado, nomes: Map<string, string>): Acerto | null {
  if (gravado.origem === CORRIGIDO_PELO_GESTOR || !texto.trim()) return null;
  const familias = new Set(nomes.keys());
  const marca = lerMarca(texto);
  const soTensao = modeloSoTensao(gravado.modelo);
  const outraMarca = Boolean(marca && gravado.marca && marca.toLowerCase() !== gravado.marca.trim().toLowerCase());
  const escrito = modeloCerto(texto, gravado.modelo, familias);
  const mudou = familiaModelo(escrito) !== familiaModelo(gravado.modelo);
  if (!soTensao && !mudou) {
    // O texto não traz outro modelo. Marca trocada e o modelo gravado não está escrito: não dá para saber qual é.
    const estaEscrito = modeloCerto(texto, "", familias) !== "";
    if (!outraMarca || estaEscrito) return null;
    return { funcao: funcaoProvavel(texto) || gravado.funcao, modelo: "", marca, certo: true };
  }
  // "GDC 150" escrito numa GDC 150 TITAN é só o nome mais curto.
  if (!soTensao && !outraMarca && familiaModelo(gravado.modelo).startsWith(familiaModelo(escrito))) return null;
  const modelo = nomes.get(familiaModelo(escrito)) ?? escrito;
  return { funcao: funcaoProvavel(texto, modelo) || gravado.funcao, modelo, marca, certo: soTensao || outraMarca };
}
