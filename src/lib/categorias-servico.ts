// Serviço por CATEGORIA no lugar de "OUTRAS MÁQUINAS" (gestor, 22/12/2026).
// Máquina sem serviço próprio na tabela do Bling (outra marca, modelo novo) recebe o
// serviço de uma categoria com máquina de referência e preço:
//   "SERVIÇO DE MANUTENÇÃO – CATEGORIA FURADEIRA (REF. GSB 13 RE)" · R$ 40
// O Atendimento sugere até 3 categorias pelo tipo da máquina, com preço, em 1 toque.
//
// A lista abaixo saiu dos serviços ativos do Bling (preços usados) e do uso nas OS
// (referência = máquina mais atendida naquele preço). Cada categoria só vai ao Bling
// depois de cadastrada lá COM ESTE NOME (o gestor confere a lista antes): até lá a
// tela mostra "ainda não cadastrada no Bling" e a gravação da OS no Bling fica travada.
// Puro (sem banco nem rede), testado em testes/categorias-servico.mts.

export type CategoriaServico = {
  /** Família (casada com o tipo da máquina). */
  familia: string;
  /** Como aparece no nome do serviço: "FURADEIRA", "SERRA MÁRMORE". */
  rotulo: string;
  /** Máquina de referência do preço. */
  ref: string;
  preco: number;
  /** Palavras do tipo/tensão da máquina que fazem desta a sugerida na família. */
  palavras?: string[];
  /** Sugerida da família quando nenhuma palavra casa (a mais usada). */
  padrao?: boolean;
};

export const CATEGORIAS_SERVICO: CategoriaServico[] = [
  { familia: "FURADEIRA", rotulo: "FURADEIRA", ref: "GSB 13 RE", preco: 40, padrao: true },
  { familia: "FURADEIRA", rotulo: "FURADEIRA", ref: "GSB 18V-50", preco: 45, palavras: ["BATERIA"] },
  { familia: "FURADEIRA", rotulo: "FURADEIRA / PARAFUSADEIRA", ref: "GSR 7-14 E", preco: 50 },
  { familia: "PARAFUSADEIRA", rotulo: "PARAFUSADEIRA", ref: "GSR 1000", preco: 45, padrao: true },
  { familia: "PARAFUSADEIRA", rotulo: "PARAFUSADEIRA COM FIO", ref: "GSR 7-14 E", preco: 50, palavras: ["127V", "220V"] },
  { familia: "CHAVE", rotulo: "CHAVE DE IMPACTO", ref: "GDR 120-LI", preco: 45, padrao: true },
  { familia: "CHAVE", rotulo: "CHAVE DE IMPACTO", ref: "GDX 18V-200", preco: 50 },
  { familia: "ESMERILHADEIRA", rotulo: "ESMERILHADEIRA", ref: "GWS 850", preco: 45, padrao: true },
  { familia: "ESMERILHADEIRA", rotulo: "ESMERILHADEIRA", ref: "GWS 9-125 S", preco: 55 },
  { familia: "ESMERILHADEIRA", rotulo: "ESMERILHADEIRA", ref: "GWS 22-180", preco: 70, palavras: ["180", "230", "7 POL", "9 POL"] },
  { familia: "ESMERIL", rotulo: "ESMERIL RETO", ref: "GGS 28 CE", preco: 60, padrao: true },
  { familia: "ESMERIL", rotulo: "ESMERIL RETO", ref: "GGS 28 LCE", preco: 70 },
  { familia: "MARTELO", rotulo: "MARTELETE", ref: "GBH 180-LI", preco: 45, palavras: ["BATERIA"] },
  { familia: "MARTELO", rotulo: "MARTELETE", ref: "GBH 2-24 D", preco: 80, padrao: true },
  { familia: "MARTELO", rotulo: "MARTELO", ref: "GBH 5-40 DCE", preco: 100, palavras: ["5 KG", "6 KG", "SDS MAX"] },
  { familia: "MARTELO", rotulo: "MARTELO DE DEMOLIÇÃO", ref: "GSH 27", preco: 120, palavras: ["DEMOLI", "ROMPEDOR"] },
  { familia: "MARTELO", rotulo: "MARTELO DE DEMOLIÇÃO", ref: "GSH 11", preco: 140 },
  { familia: "SERRA", rotulo: "SERRA MÁRMORE", ref: "GDC 150", preco: 40, palavras: ["MARMORE"], padrao: true },
  { familia: "SERRA", rotulo: "SERRA TICO-TICO", ref: "GST 650", preco: 50, palavras: ["TICO"] },
  { familia: "SERRA", rotulo: "SERRA CIRCULAR", ref: "GKS 150", preco: 70, palavras: ["CIRCULAR"] },
  { familia: "SERRA", rotulo: "SERRA DE BANCADA", ref: "GTS 254", preco: 100, palavras: ["BANCADA"] },
  { familia: "SERRA", rotulo: "SERRA DE ESQUADRIA", ref: "LS1018L", preco: 120, palavras: ["ESQUADRIA", "MEIA ESQUADRIA"] },
  { familia: "LIXADEIRA", rotulo: "LIXADEIRA ORBITAL", ref: "GSS 140", preco: 40, palavras: ["PALMA", "ORBITAL"], padrao: true },
  { familia: "LIXADEIRA", rotulo: "LIXADEIRA DE CINTA", ref: "9403", preco: 50, palavras: ["CINTA"] },
  { familia: "LIXADEIRA", rotulo: "LIXADEIRA ANGULAR", ref: "SA7021", preco: 70, palavras: ["ANGULAR"] },
  { familia: "PLAINA", rotulo: "PLAINA", ref: "GHO 26-82 D", preco: 40, padrao: true },
  { familia: "PLAINA", rotulo: "PLAINA", ref: "GHO 18V-LI", preco: 45, palavras: ["BATERIA"] },
  { familia: "POLITRIZ", rotulo: "POLITRIZ", ref: "GPO 12 CE", preco: 40, padrao: true },
  { familia: "POLITRIZ", rotulo: "POLITRIZ", ref: "GPO 14 CE", preco: 50 },
  { familia: "POLICORTE", rotulo: "POLICORTE", ref: "GCO 2000", preco: 80, padrao: true },
  { familia: "TUPIA", rotulo: "TUPIA", ref: "GKF 550", preco: 40, padrao: true },
  { familia: "TUPIA", rotulo: "TUPIA LAMINADORA", ref: "RT0700C", preco: 50, palavras: ["LAMINADORA"] },
  { familia: "TUPIA", rotulo: "TUPIA", ref: "GOF 1250 CE", preco: 70 },
  { familia: "SOPRADOR", rotulo: "SOPRADOR DE AR", ref: "GBL 800 E", preco: 40, palavras: ["DE AR", "ASPIRADOR"] },
  { familia: "SOPRADOR", rotulo: "SOPRADOR TÉRMICO", ref: "GHG 180", preco: 50, palavras: ["TERMICO"], padrao: true },
  { familia: "ASPIRADOR", rotulo: "ASPIRADOR", ref: "DCL180", preco: 45, palavras: ["BATERIA"], padrao: true },
  { familia: "ASPIRADOR", rotulo: "ASPIRADOR", ref: "GAS 15 PS", preco: 90 },
  { familia: "MULTICORTADORA", rotulo: "MULTICORTADORA", ref: "GOP 10.8 V-LI", preco: 45, padrao: true },
  { familia: "MULTICORTADORA", rotulo: "MULTICORTADORA", ref: "GOP 30-28", preco: 70, palavras: ["127V", "220V"] },
];

// Palavra do tipo da máquina -> família. Vale a que aparece primeiro no tipo;
// na mesma posição, a mais longa ("ESMERILHA" ganha de "ESMERIL").
const CHAVES_FAMILIA: [string, string][] = [
  ["MARTEL", "MARTELO"],
  ["ROMPEDOR", "MARTELO"],
  ["ESMERILHA", "ESMERILHADEIRA"],
  ["ESMERIL", "ESMERIL"],
  ["FURADEIRA", "FURADEIRA"],
  ["PARAFUSADEIRA", "PARAFUSADEIRA"],
  ["CHAVE", "CHAVE"],
  ["SERRA", "SERRA"],
  ["LIXADEIRA", "LIXADEIRA"],
  ["PLAINA", "PLAINA"],
  ["POLITRIZ", "POLITRIZ"],
  ["POLICORTE", "POLICORTE"],
  ["TUPIA", "TUPIA"],
  ["SOPRADOR", "SOPRADOR"],
  ["ASPIRADOR", "ASPIRADOR"],
  ["MULTICORTADORA", "MULTICORTADORA"],
];

/** Maiúsculo, sem acento, espaços simples. */
export function normalizar(t: string): string {
  return (t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
}

/** Só letras e números: para casar o nome da categoria com o serviço do Bling (traço, acento e espaço não contam). */
export function compactar(t: string): string {
  return normalizar(t).replace(/[^A-Z0-9]/g, "");
}

export function nomeCategoria(c: Pick<CategoriaServico, "rotulo" | "ref">): string {
  return `SERVIÇO DE MANUTENÇÃO – CATEGORIA ${c.rotulo} (REF. ${c.ref})`;
}

/** Família da máquina pelo tipo ("Furadeira de impacto" -> FURADEIRA). null = não reconhecida. */
export function familiaDoTipo(tipo: string): string | null {
  const t = normalizar(tipo);
  let melhor: { pos: number; tam: number; familia: string } | null = null;
  for (const [chave, familia] of CHAVES_FAMILIA) {
    const pos = t.indexOf(chave);
    if (pos < 0) continue;
    if (!melhor || pos < melhor.pos || (pos === melhor.pos && chave.length > melhor.tam)) melhor = { pos, tam: chave.length, familia };
  }
  return melhor?.familia ?? null;
}

export type OpcaoCategoria = {
  categoria: CategoriaServico;
  nome: string;
  preco: number;
  /** Serviço já cadastrado no Bling com o nome da categoria (null = ainda não cadastrado). */
  servicoId: number | null;
  sugerida: boolean;
};

type ServicoDaTabela = { id: number; nome: string; preco: number };

function paraOpcao(c: CategoriaServico, servicos: ServicoDaTabela[], sugerida: boolean): OpcaoCategoria {
  const nome = nomeCategoria(c);
  const chave = compactar(nome);
  const noBling = servicos.find((s) => compactar(s.nome) === chave) ?? null;
  // Cadastrada no Bling: o preço que vale é o do Bling (o banco segue o Bling).
  return { categoria: c, nome, preco: noBling ? noBling.preco : c.preco, servicoId: noBling ? noBling.id : null, sugerida };
}

/**
 * Até 3 categorias para a máquina, por preço, com a sugerida no meio quando dá.
 * Sugerida = a que tem palavra do tipo/tensão; senão a padrão (mais usada) da família.
 */
export function sugerirCategorias(tipo: string, tensao: string, servicos: ServicoDaTabela[], max = 3): OpcaoCategoria[] {
  const familia = familiaDoTipo(tipo);
  if (!familia) return [];
  const lista = CATEGORIAS_SERVICO.filter((c) => c.familia === familia).sort((a, b) => a.preco - b.preco);
  const texto = ` ${normalizar(`${tipo} ${tensao}`)} `;
  let s = lista.findIndex((c) => (c.palavras ?? []).some((p) => texto.includes(normalizar(p))));
  if (s < 0) s = Math.max(0, lista.findIndex((c) => c.padrao));
  const inicio = Math.max(0, Math.min(s - 1, lista.length - max));
  return lista.slice(inicio, inicio + max).map((c) => paraOpcao(c, servicos, c === lista[s]));
}

/** Todas as categorias (lista "Ver todas"), na ordem da tabela. */
export function todasCategorias(servicos: ServicoDaTabela[]): OpcaoCategoria[] {
  return CATEGORIAS_SERVICO.map((c) => paraOpcao(c, servicos, false));
}

/** Categoria pelo nome gravado na OS (servico_descricao), para reabrir a OS marcada. */
export function categoriaPeloNome(nome: string, servicos: ServicoDaTabela[]): OpcaoCategoria | null {
  const chave = compactar(nome);
  if (!chave) return null;
  const c = CATEGORIAS_SERVICO.find((x) => compactar(nomeCategoria(x)) === chave);
  return c ? paraOpcao(c, servicos, false) : null;
}

/** "Outras máquinas" e vazio contam como tipo não informado (o Bling receberia "NÃO INFORMADO"). */
export function tipoNaoInformado(tipo: string | null | undefined): boolean {
  const t = normalizar(tipo ?? "");
  return t === "" || t === "NAO INFORMADO" || /^OUTRAS? MAQUINAS?$/.test(t);
}

const TENSAO_NO_MODELO = /(^|[^A-Z0-9])(110|115|127|220|230|240)\s?V($|[^A-Z0-9])/;

/** Tensão escrita dentro do modelo ("DWD502 220V"): no Bling sairia "220V 220V". */
export function tensaoNoModelo(modelo: string): string | null {
  const m = normalizar(modelo).match(TENSAO_NO_MODELO);
  return m ? `${m[2]}V` : null;
}

/**
 * Avisos de tensão (gestor, 22/12: "precisamos ficar atentos"): só avisam, não travam.
 */
export function avisosTensao(modelo: string, tensao: string): string[] {
  const a: string[] = [];
  const t = (tensao ?? "").trim().toLowerCase();
  if (!t) a.push("Tensão não marcada: confira na plaqueta da máquina.");
  else if (t === "outra") a.push('Tensão marcada como "Outra": no Bling a tensão não aparece. Confira na plaqueta.');
  const no = tensaoNoModelo(modelo);
  if (no) a.push(`A tensão (${no}) está escrita dentro do modelo: tire do modelo, ela já vai no campo Tensão.`);
  return a;
}
