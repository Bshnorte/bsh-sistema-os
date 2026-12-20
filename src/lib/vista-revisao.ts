// Vista explodida colorida na revisão da IA (gestor, 20/12/2026, pedaço 1 do documento mestre 6.2).
// Arquivo PURO: casa as peças da OS com as posições do desenho da biblioteca.
//  - vermelho = peça pedida pelo técnico (está na OS);
//  - contorno verde = Hunter possível (máquina igual parada na loja com a peça).
// Sem correspondência confiável (código fora da vista, ou na vista mas sem posição no
// desenho) = pendência na lista; nunca marca por aproximação.

import { chaveDePara } from "./de-para.ts";

export type PecaVista = {
  pagina: number;
  ordem: number;
  posicao: string;
  codigo: string;
  substitutoFormatado: string | null;
  caixa: [number, number, number, number] | null;
};
export type PecaDaOs = { codigo: string; codigoAtual?: string | null; nome: string };

export type SituacaoPeca = "marcada" | "sem_posicao" | "fora";
export type PecaCasada = {
  codigo: string;
  nome: string;
  hunter: boolean;
  situacao: SituacaoPeca;
  /** Posições no desenho (página e número), sem repetir. */
  posicoes: { pagina: number; posicao: string }[];
};
export type Marca = { pedida: boolean; hunter: boolean };

const chavesDa = (p: Pick<PecaVista, "codigo" | "substitutoFormatado">) =>
  [chaveDePara(p.codigo), chaveDePara(p.substitutoFormatado)].filter((c) => c.length >= 3);

/**
 * Casa as peças da OS com o desenho. Devolve a situação de cada peça da OS e a marca de cada
 * ponto do desenho (chave "pagina-ordem"). Código da OS = código lançado ou o atual do de/para.
 */
export function casarVista(vista: PecaVista[], os: PecaDaOs[], hunterCodigos: string[]): { pecas: PecaCasada[]; marcas: Map<string, Marca> } {
  const hunter = new Set(hunterCodigos.map(chaveDePara).filter((c) => c.length >= 3));
  const marcas = new Map<string, Marca>();
  const pecas = os.map((p): PecaCasada => {
    const cods = [chaveDePara(p.codigo), chaveDePara(p.codigoAtual)].filter((c) => c.length >= 3);
    const ehHunter = cods.some((c) => hunter.has(c));
    const naVista = cods.length ? vista.filter((v) => chavesDa(v).some((c) => cods.includes(c))) : [];
    const comPonto = naVista.filter((v) => v.caixa);
    for (const v of comPonto) {
      const k = `${v.pagina}-${v.ordem}`;
      const m = marcas.get(k) ?? { pedida: false, hunter: false };
      marcas.set(k, { pedida: true, hunter: m.hunter || ehHunter });
    }
    const vistos = new Set<string>();
    const posicoes = comPonto.map((v) => ({ pagina: v.pagina, posicao: v.posicao })).filter((x) => {
      const k = `${x.pagina}|${x.posicao}`;
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
    return {
      codigo: p.codigo, nome: p.nome, hunter: ehHunter, posicoes,
      situacao: comPonto.length ? "marcada" : naVista.length ? "sem_posicao" : "fora",
    };
  });
  return { pecas, marcas };
}

/** Quantas peças marcadas em cada página do desenho (para os botões "Desenho 1 (3)"). */
export function marcadasPorPagina(vista: PecaVista[], marcas: Map<string, Marca>): Map<number, number> {
  const r = new Map<number, number>();
  const contadas = new Set<string>();
  for (const v of vista) {
    if (!marcas.has(`${v.pagina}-${v.ordem}`)) continue;
    const k = `${v.pagina}|${v.posicao}`;
    if (contadas.has(k)) continue;
    contadas.add(k);
    r.set(v.pagina, (r.get(v.pagina) ?? 0) + 1);
  }
  return r;
}
