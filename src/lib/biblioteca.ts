// Biblioteca técnica (vistas explodidas). Funções puras: valem no navegador,
// no servidor e nos testes (testes/biblioteca.mts).

import { chaveBusca } from "./busca-maquina.ts";

/** Origem aceita para receber dados da Bosch na tela de importação. */
export const ORIGEM_BOSCH = "https://www.boschtoolservice.com";
/** Marcas aceitas na biblioteca (a tabela biblioteca_versoes confere a mesma lista). */
export type FabricanteBiblioteca = "Bosch" | "Makita" | "Skil" | "DeWalt";
/** O site de peças da Bosch também serve a Skil, na seção /skil/: a marca sai do endereço de onde a vista foi copiada. */
export function marcaDoSiteBosch(origemUrl: string): "Bosch" | "Skil" {
  return /^\/[a-z]{2}\/[a-z]{2}\/skil\//i.test(origemUrl.slice(ORIGEM_BOSCH.length)) ? "Skil" : "Bosch";
}
/** Tipo da mensagem que o coletor (scripts/coletor-bosch.js) manda à tela de importação. */
export const TIPO_MENSAGEM_BOSCH = "bsh-biblioteca-bosch";

/** Modelo só com letras e números, em maiúsculas, sem a marca: "GWS 850 BT" → "GWS850BT". */
export function chaveModelo(texto: string | null | undefined): string {
  return chaveBusca(String(texto ?? "").replace(/\b(BOSCH|MAKITA|SKIL|DEWALT)\b/gi, " "));
}

/** Código da plaqueta só com letras e números: "3 601 C77 5D0" → "3601C775D0". */
export function chaveCodigo(texto: string | null | undefined): string {
  return String(texto ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** "127 V" → "127V". Outras tensões ficam como vieram, sem espaços. */
export function tensaoDaBosch(texto: string | null | undefined): string {
  return String(texto ?? "").toUpperCase().replace(/\s+/g, "").slice(0, 20);
}

/** Preço no formato do site (" 5,43", "1.234,56") → número. Vazio → null. */
export function lerPreco(texto: unknown): number | null {
  const t = String(texto ?? "").replace(/[^\d,.-]/g, "");
  if (!t) return null;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export type PecaLida = {
  pagina: number;
  ordem: number;
  posicao: string;
  codigo: string;
  codigoFormatado: string;
  nome: string;
  quantidade: number | null;
  xMin: number | null;
  xMax: number | null;
  yMin: number | null;
  yMax: number | null;
  substitutoCodigo: string | null;
  substitutoFormatado: string | null;
  substitutoNome: string | null;
  observacao: string;
  precoReferencia: number | null;
};

export type VersaoLida = {
  origemId: string;
  modelo: string;
  codigo: string;
  codigoFormatado: string;
  tensao: string;
  pais: string;
  descricao: string;
  paginas: { pagina: number; imagemUrl: string; pecas: PecaLida[] }[];
};

const txt = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const inteiro = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
};

/**
 * Lê o JSON da vista explodida do site da Bosch
 * (/spareparts/api/product/explosionDiagram/{id} → campo "data").
 * Lança erro com mensagem simples se o formato não for o esperado.
 */
export function lerDiagramaBosch(dados: unknown): VersaoLida {
  if (!dados || typeof dados !== "object") throw new Error("Dados da Bosch vazios.");
  const d = dados as Record<string, unknown>;
  const det = (d.productDetails ?? {}) as Record<string, unknown>;
  const codigo = chaveCodigo(String(det.productNumber ?? ""));
  if (!/^[A-Z0-9]{4,20}$/.test(codigo)) throw new Error("Código da máquina não veio nos dados da Bosch.");
  const paginasBrutas = Array.isArray(d.spareParts) ? (d.spareParts as Record<string, unknown>[]) : [];
  if (paginasBrutas.length === 0 || paginasBrutas.length > 50) throw new Error(`Vista explodida sem páginas (${codigo}).`);

  const paginas = paginasBrutas.map((p, i) => {
    const pagina = inteiro(p.page) ?? i + 1;
    const imagemUrl = String(p.imagePath ?? "");
    if (!imagemUrl.startsWith(`${ORIGEM_BOSCH}/`)) throw new Error(`Endereço do desenho fora do site da Bosch (${codigo}, página ${pagina}).`);
    const lista = Array.isArray(p.list) ? (p.list as Record<string, unknown>[]) : [];
    if (lista.length > 2000) throw new Error("Lista de peças grande demais.");
    const pecas: PecaLida[] = lista.map((it, j) => {
      const sub = (it.substitutePart ?? null) as Record<string, unknown> | null;
      const subCodigo = sub ? chaveCodigo(String(sub.partNumber ?? "")) : chaveCodigo(String(it.sparePartSubstitutionNumber ?? ""));
      const qtd = Number(it.quantity);
      return {
        pagina,
        ordem: j + 1,
        // "position" é o número escrito no desenho (ex.: 3/13, 670/602); "illustrationNumber" é só o nº da figura.
        posicao: txt(String(it.position ?? it.illustrationNumber ?? "").replace(/\.0+$/, ""), 20),
        codigo: chaveCodigo(String(it.partNumber ?? "")).slice(0, 40),
        codigoFormatado: txt(it.partNumberFormatted, 40),
        nome: txt(it.partName, 200),
        quantidade: Number.isFinite(qtd) && qtd > 0 ? qtd : null,
        xMin: inteiro(it.posxmin),
        xMax: inteiro(it.posxmax),
        yMin: inteiro(it.posymin),
        yMax: inteiro(it.posymax),
        substitutoCodigo: subCodigo ? subCodigo.slice(0, 40) : null,
        substitutoFormatado: sub ? txt(sub.partNumberFormatted, 40) || null : null,
        substitutoNome: sub ? txt(sub.partName, 200) || null : null,
        observacao: txt([it.textExt, it.dinText].filter(Boolean).join(" · "), 300),
        precoReferencia: lerPreco(it.price),
      };
    }).filter((x) => x.codigo.length > 0);
    return { pagina, imagemUrl, pecas };
  });

  // Às vezes a Bosch põe a tensão no país ("BR 220V") e deixa voltage_1 errado (127 V): vale a do país.
  const paisBruto = txt(det.countryId, 20);
  const tensaoDoPais = paisBruto.match(/(\d{2,3})\s*V\b/i);
  return {
    origemId: txt(d.productId, 40),
    // "Bare" na Bosch = máquina sem bateria/acessório; não faz parte do modelo; a marca Skil já fica no fabricante.
    modelo: txt(String(det.tradingDescription ?? d.productName ?? "").replace(/\s+bare\b/i, "").replace(/^\s*skil\s+/i, ""), 120) || codigo,
    codigo,
    codigoFormatado: txt(det.productNumber, 40),
    tensao: tensaoDoPais ? `${tensaoDoPais[1]}V` : tensaoDaBosch(String(det.voltage_1 ?? "")),
    pais: paisBruto.replace(/\s*\d{2,3}\s*V\b/i, "").trim().slice(0, 10),
    descricao: txt(det.description ?? d.category, 200),
    paginas,
  };
}

/** Apelidos digitados (separados por vírgula) → chaves sem repetição, sempre com o próprio modelo. */
export function lerApelidos(texto: string, modelo: string): string[] {
  const todos = [modelo, ...texto.split(/[,;\n]/)].map(chaveModelo).filter((c) => c.length >= 3);
  return [...new Set(todos)].slice(0, 20);
}

/** Ordem da lista na tela: pelo número do desenho (3, 3/13, 3/14, 4, 16…). */
export function compararPosicao(a: string, b: string): number {
  const partes = (t: string) => t.split("/").map((x) => Number.parseFloat(x));
  const [pa, pb] = [partes(a), partes(b)];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? -1, y = pb[i] ?? -1;
    if (Number.isNaN(x) || Number.isNaN(y)) return a.localeCompare(b);
    if (x !== y) return x - y;
  }
  return 0;
}

/** Assinatura da lista (para saber se mudou entre coletas). */
export function assinaturaLista(pecas: PecaLida[]): string {
  return pecas
    .map((p) => `${p.pagina}|${p.posicao}|${p.codigo}|${p.quantidade ?? ""}|${p.substitutoCodigo ?? ""}`)
    .sort()
    .join("\n");
}

/** O que mudou entre a lista anterior e a nova (códigos por posição). */
export function compararListas(
  antes: { posicao: string; codigo: string; substituto_codigo: string | null }[],
  depois: PecaLida[],
): { novas: string[]; sairam: string[]; substituidas: string[] } {
  const a = new Set(antes.map((p) => p.codigo));
  const d = new Set(depois.map((p) => p.codigo));
  const subAntes = new Set(antes.filter((p) => p.substituto_codigo).map((p) => p.codigo));
  return {
    novas: [...d].filter((c) => !a.has(c)).slice(0, 200),
    sairam: [...a].filter((c) => !d.has(c)).slice(0, 200),
    substituidas: depois.filter((p) => p.substitutoCodigo && !subAntes.has(p.codigo)).map((p) => `${p.codigo}>${p.substitutoCodigo}`).slice(0, 200),
  };
}

export type VersaoResumo = {
  id: string;
  fabricante: string;
  modelo: string;
  codigo_produto: string;
  codigo_formatado: string;
  tensao: string;
  pais: string;
  apelidos: string[];
  /** 'mais_recente' / 'mais_antiga' (definida pelo gestor) ou vazio. */
  etiqueta?: string | null;
  /** Foto de referência no armazenamento privado (vazio = sem foto). */
  foto_caminho?: string | null;
};

export const ETIQUETAS: Record<string, string> = { mais_recente: "Mais recente", mais_antiga: "Mais antiga" };

/** Mais recente primeiro, depois sem etiqueta, depois a mais antiga (ordem estável). */
export function ordenarPorEtiqueta<T extends { etiqueta?: string | null }>(lista: T[]): T[] {
  const peso = (v: T) => (v.etiqueta === "mais_recente" ? 0 : v.etiqueta === "mais_antiga" ? 2 : 1);
  return lista.map((v, i) => [v, i] as const).sort((a, b) => peso(a[0]) - peso(b[0]) || a[1] - b[1]).map(([v]) => v);
}

/** Versão que já vem marcada: a escolhida antes para a máquina, senão a mais recente (só se houver etiqueta). */
export function versaoPadrao(opcoes: VersaoResumo[], escolhida?: string | null): string | null {
  if (escolhida && opcoes.some((o) => o.id === escolhida)) return escolhida;
  if (opcoes.length === 1) return opcoes[0].id;
  return opcoes.find((o) => o.etiqueta === "mais_recente")?.id ?? null;
}

const palavras = (texto: string | null | undefined) =>
  String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);

/**
 * Apelido da biblioteca escrito dentro de um texto maior, por palavras inteiras
 * ("SERRA MARMORE GDC-150 110V BOSCH" → "GDC150"). Fica com o mais comprido
 * ("GWS 22-180" acha GWS22180, não GWS22). Se logo depois vem um sufixo curto
 * de letras ("GWS 850 CE"), é outro modelo: devolve junto com o sufixo
 * ("GWS850CE"), que só dá "confira a plaqueta". Nada encontrado → null.
 */
export function apelidoNoTexto(texto: string | null | undefined, versoes: VersaoResumo[]): string | null {
  const p = palavras(texto);
  const apelidos = new Set(versoes.flatMap((v) => v.apelidos));
  let melhor: { chave: string; fim: number } | null = null;
  for (let i = 0; i < p.length; i++) {
    let junto = "";
    for (let j = i; j < Math.min(p.length, i + 5); j++) {
      junto += p[j];
      if (apelidos.has(junto) && (!melhor || junto.length > melhor.chave.length)) melhor = { chave: junto, fim: j };
    }
  }
  if (!melhor) return null;
  const depois = p[melhor.fim + 1] ?? "";
  const sufixo = /^[A-Z]{1,3}$/.test(depois) && !["V", "DE", "DA", "DO", "COM", "SEM", "C", "S", "BIV"].includes(depois);
  return sufixo ? melhor.chave + depois : melhor.chave;
}

/** Faixa da tensão para ligar a máquina: 230 V da Bosch conta como 220 V; 110/120 V como 127 V. */
export function classeTensao(t: string | null | undefined): string {
  const v = tensaoDaBosch(t);
  if (v === "230V") return "220V";
  if (v === "110V" || v === "120V") return "127V";
  return v;
}

/**
 * Tensão escrita no texto do modelo: 110/127 (com ou sem V) → "127V", 220 (com ou sem V) → "220V".
 * Número sem V (gestor, 21/12/2026: "GBH 2-24 D 127 BOSCH") só vale do 3º pedaço em diante, para não
 * confundir com modelo ("GKS 220"); com V escrito, vale em qualquer lugar e tem preferência.
 */
export function tensaoNoTexto(texto: string | null | undefined): string | null {
  const p = palavras(texto);
  const classe = (n: string) => (n === "220" ? "220V" : "127V");
  for (let i = 0; i < p.length; i++) {
    const m = /^(110|127|220)V?$/.exec(p[i]);
    if (!m) continue;
    if (!p[i].endsWith("V") && p[i + 1] !== "V") continue;
    return classe(m[1]);
  }
  for (let i = p.length - 1; i >= 2; i--) {
    if (/^(110|127|220)$/.test(p[i]) && !/^\d+$/.test(p[i + 1] ?? "")) return classe(p[i]);
  }
  return null;
}

/**
 * Acha a versão da biblioteca para a máquina da tela.
 * - Código da plaqueta digitado e conhecido: só aquela versão (certeza).
 * - Senão, modelo igual a um apelido e mesma tensão: "certas".
 * - Modelo parecido (um começa com o outro) ou tensão não escolhida: "parecidas" (conferir a plaqueta).
 */
export function acharVersoes(
  versoes: VersaoResumo[],
  maquina: { modelo?: string | null; tensao?: string | null; codigo?: string | null },
): { certas: VersaoResumo[]; parecidas: VersaoResumo[]; porCodigo: boolean } {
  const codigo = chaveCodigo(maquina.codigo);
  if (codigo.length >= 4) {
    const v = versoes.filter((x) => x.codigo_produto === codigo);
    if (v.length) return { certas: ordenarPorEtiqueta(v), parecidas: [], porCodigo: true };
  }
  let chave = chaveModelo(maquina.modelo);
  if (chave.length < 3) return { certas: [], parecidas: [], porCodigo: false };
  // Modelo escrito por extenso (OS antigas do Bling: "SERRA MARMORE GDC-150 110V BOSCH"):
  // procura o apelido dentro do texto.
  if (!versoes.some((v) => v.apelidos.includes(chave))) chave = apelidoNoTexto(maquina.modelo, versoes) ?? chave;
  let tensao = tensaoDaBosch(maquina.tensao);
  if (tensao !== "127V" && tensao !== "220V") tensao = tensaoNoTexto(maquina.modelo) ?? tensao;
  const tensaoConhecida = tensao === "127V" || tensao === "220V";
  const mesmoModelo = versoes.filter((v) => v.apelidos.includes(chave));
  // Máquina de bateria (ou sem tensão) com uma versão só daquele modelo: é ela.
  const certas = tensaoConhecida
    ? mesmoModelo.filter((v) => classeTensao(v.tensao) === tensao)
    : mesmoModelo.length === 1 && (tensao === "BATERIA" || !/^(127|220)V$/.test(classeTensao(mesmoModelo[0].tensao))) ? mesmoModelo : [];
  const parecidasModelo = versoes.filter(
    (v) => !v.apelidos.includes(chave) && chave.length >= 4 && v.apelidos.some((a) => a.length >= 4 && (a.startsWith(chave) || chave.startsWith(a))),
  );
  // Modelo da OS existe na biblioteca: nunca mistura outro modelo (gestor, 21/12/2026, OS 95036);
  // sem a tensão certa, mostra o mesmo modelo na outra tensão (a tela avisa para conferir).
  const parecidas = mesmoModelo.length
    ? mesmoModelo.filter((v) => !certas.includes(v))
    : parecidasModelo.filter((v) => !tensaoConhecida || classeTensao(v.tensao) === tensao);
  return { certas: ordenarPorEtiqueta(certas), parecidas: certas.length ? [] : ordenarPorEtiqueta(parecidas.slice(0, 6)), porCodigo: false };
}

// ---------------------------------------------------------------------------
// Comparação entre duas versões (gestor, 15/12/2026): o sistema cruza os
// códigos, sem IA. Vale o código novo quando a Bosch indica substituto.
// ---------------------------------------------------------------------------

export type PecaComparada = {
  codigo: string;
  codigoFormatado: string;
  nome: string;
  posicoes: string[];
  quantidade: number | null;
};

export type LinhaQueMuda = { nome: string; a: PecaComparada; b: PecaComparada };

export type Comparacao = {
  iguais: { a: PecaComparada; b: PecaComparada }[];
  mudam: LinhaQueMuda[];
  soA: PecaComparada[];
  soB: PecaComparada[];
};

type PecaEntrada = {
  posicao: string;
  codigo: string;
  codigoFormatado: string;
  nome: string;
  quantidade: number | null;
  substitutoCodigo?: string | null;
  substitutoFormatado?: string | null;
};

const nomeChave = (n: string) =>
  n.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();

/** Uma linha por código (a Bosch repete a mesma peça em vários pontos do desenho). */
function porCodigo(lista: PecaEntrada[]): Map<string, PecaComparada> {
  const m = new Map<string, PecaComparada>();
  for (const p of lista) {
    const codigo = p.substitutoCodigo || p.codigo;
    if (!codigo) continue;
    const atual = m.get(codigo);
    if (atual) {
      if (p.posicao && !atual.posicoes.includes(p.posicao)) atual.posicoes.push(p.posicao);
      continue;
    }
    m.set(codigo, {
      codigo,
      codigoFormatado: (p.substitutoCodigo ? p.substitutoFormatado : p.codigoFormatado) || codigo,
      nome: p.nome,
      posicoes: p.posicao ? [p.posicao] : [],
      quantidade: p.quantidade,
    });
  }
  for (const p of m.values()) p.posicoes.sort(compararPosicao);
  return m;
}

const primeiraPosicao = (p: PecaComparada) => p.posicoes[0] ?? "";
const ordenar = <T>(lista: T[], pos: (x: T) => string) => lista.sort((x, y) => compararPosicao(pos(x), pos(y)));

/**
 * Compara as peças de duas versões: iguais (mesmo código), que mudam (mesmo
 * nome de peça com código diferente, ex. induzido 127 V x 220 V) e as que
 * existem só numa delas.
 */
export function compararVersoesPecas(listaA: PecaEntrada[], listaB: PecaEntrada[]): Comparacao {
  const a = porCodigo(listaA);
  const b = porCodigo(listaB);
  const iguais: Comparacao["iguais"] = [];
  const restoA: PecaComparada[] = [];
  for (const [codigo, pa] of a) {
    const pb = b.get(codigo);
    if (pb) iguais.push({ a: pa, b: pb });
    else restoA.push(pa);
  }
  const restoB = [...b.values()].filter((p) => !a.has(p.codigo));

  // Mesmo nome de peça dos dois lados = a peça muda de código.
  // Preferência pela mesma posição no desenho quando há várias com o mesmo nome.
  const mudam: LinhaQueMuda[] = [];
  const usadosB = new Set<string>();
  const soA: PecaComparada[] = [];
  for (const pa of restoA) {
    const candidatas = restoB.filter((pb) => !usadosB.has(pb.codigo) && nomeChave(pb.nome) === nomeChave(pa.nome) && nomeChave(pa.nome));
    const pb = candidatas.find((x) => x.posicoes.some((p) => pa.posicoes.includes(p))) ?? (candidatas.length === 1 ? candidatas[0] : undefined);
    if (pb) {
      usadosB.add(pb.codigo);
      mudam.push({ nome: pa.nome, a: pa, b: pb });
    } else soA.push(pa);
  }
  const soB = restoB.filter((p) => !usadosB.has(p.codigo));
  return {
    iguais: ordenar(iguais, (x) => primeiraPosicao(x.a)),
    mudam: ordenar(mudam, (x) => primeiraPosicao(x.a)),
    soA: ordenar(soA, primeiraPosicao),
    soB: ordenar(soB, primeiraPosicao),
  };
}

const FAMILIAS_BOSCH = new Set("GSB GSR GWS GDC GBH GKS GST GPO GDR GDX GDS GSH GHO GOF GCO GTS GKT GCM GHG GAS GVC GWX GSA GBM GNF GHE GKF GMF GTR GCB GOP GSC GNA GFF GPB GCL GEX GSS GSG GKE GUS GRO GTM GWB GSE GLL GLM GPL GCL GHP GKP GTA GBG GMB GLI".split(" "));
const SUFIXOS_BOSCH = new Set(["RE", "RLE", "E", "S", "D", "DE", "DRE", "CE", "LI", "SMART", "BT", "L", "PL", "C", "VC", "VE", "F", "SE", "SDS", "TE", "PE", "B"]);

/**
 * Modelos Bosch escritos no texto (1ª linha do equipamento da OS):
 * "FURADEIRA GSB 13 RE 127V" → "GSB 13 RE"; "GWS 9-125S" → "GWS 9-125 S";
 * "GSR 180-LI" → "GSR 180-LI". Só leitura, para contar os mais frequentes.
 */
export function modelosBoschNoTexto(texto: string | null | undefined): string[] {
  const linha = String(texto ?? "").split("\n")[0].normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const achados = new Set<string>();
  const re = /\b(G[A-Z]{1,3})[\s.-]*(\d{1,2}V-\d{1,3}|\d{1,4}(?:\s*[-/]\s*\d{1,4})?)(?:\s*-?\s*(LI)\b)?([A-Z]{0,5})?\b(?:[\s-]+([A-Z]{1,5})\b)?/g;
  if (/\bMAKITA\b/.test(linha)) return [];
  for (const m of linha.matchAll(re)) {
    if (!FAMILIAS_BOSCH.has(m[1])) continue;
    const numero = m[2].replace(/\s+/g, "").replace("/", "-");
    if (/^\d+V$/.test(numero) || Number(numero.split("-")[0]) === 0) continue;
    let sufixo = "";
    if (m[3]) sufixo = "-LI";
    else {
      const colado = m[4] ?? "";
      const solto = m[5] ?? "";
      if (colado && SUFIXOS_BOSCH.has(colado)) sufixo = ` ${colado}`;
      else if (!colado && solto && SUFIXOS_BOSCH.has(solto)) sufixo = ` ${solto}`;
    }
    achados.add(`${m[1]} ${numero}${sufixo}`);
  }
  return [...achados];
}

/** Conta os modelos Bosch nas OS (total e por tensão escrita), do mais frequente ao menos. */
export function contarModelosBosch(textos: (string | null)[]): { modelo: string; total: number; v127: number; v220: number }[] {
  const m = new Map<string, { modelo: string; total: number; v127: number; v220: number }>();
  for (const t of textos) {
    for (const modelo of modelosBoschNoTexto(t)) {
      const c = m.get(modelo) ?? { modelo, total: 0, v127: 0, v220: 0 };
      c.total++;
      const v = tensaoNoTexto(String(t ?? "").split("\n")[0]);
      if (v === "127V") c.v127++;
      if (v === "220V") c.v220++;
      m.set(modelo, c);
    }
  }
  return [...m.values()].sort((a, b) => b.total - a.total || a.modelo.localeCompare(b.modelo));
}
