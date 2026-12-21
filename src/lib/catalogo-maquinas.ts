// Catálogo de máquinas a partir da tabela de SERVIÇOS do Bling.
// Cada serviço de manutenção do Bling corresponde a uma máquina e tem o
// preço de orçamento dela (pedido do gestor em 07/12/2026). Aqui o nome do
// serviço é lido para sugerir marca, tipo e modelo; a atendente confere.

export type MaquinaDoCatalogo = {
  servicoId: number;
  nomeServico: string;
  preco: number;
  marca: string | null;
  tipo: string;
  modelo: string;
  /** Serviço só por tipo, sem modelo ("LIXADEIRA ORBITAL", "OUTRAS MAQUINAS"): para máquina de outra marca. */
  generico?: boolean;
};

const MARCAS: Record<string, string> = {
  BOSCH: "Bosch",
  MAKITA: "Makita",
  DREMEL: "Dremel",
  SKIL: "Skil",
  DEWALT: "DeWalt",
  STANLEY: "Stanley",
  MAKTEC: "Maktec",
  METABO: "Metabo",
  MILWAUKEE: "Milwaukee",
};

// Palavras que não são começo de modelo, mesmo antes de um número.
const NAO_MODELO = new Set(["DE", "DA", "DO", "DAS", "DOS", "E", "COM", "SEM", "PÓ", "PO", "A", "P", "PARA", "V", "KG", "TICO"]);
// Medidas que descrevem o tipo, não o modelo ("4 KG", "2-4 KG", "3,6 V", "40V").
const UNIDADE = /^(V|KG|W|MM|L)$/i;
const NUMERO = /^\d+([.,]\d+)?(-\d+([.,]\d+)?)?$/;
const NUMERO_COM_UNIDADE = /^\d+([.,]\d+)?(V|KG|W|MM)$/i;

// Códigos de linha da Bosch: G + 2 ou 3 letras (GSB, GBH, GWS, GKS, GDC…).
const LINHA_BOSCH = /^G[A-Z]{2,3}(\d|-|$)/;
// Começos de modelo típicos da Makita (HP330D, HR2470, GA9020, M0400, ML105…).
const MODELO_MAKITA = /^(GA|HP|HR|HG|HM|DF|TD|DHP|DTD|DGA|DDF|DHR|DC|ML|UC|LS|JV|JR|KP|RT|BO|MT|M)\d/;

function semAcento(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function primeiraMaiuscula(t: string): string {
  const minusculo = t.toLocaleLowerCase("pt-BR");
  return (minusculo.charAt(0).toLocaleUpperCase("pt-BR") + minusculo.slice(1)).replace(/(\d)( ?)v\b/g, "$1$2V");
}

/** Lê o nome de um serviço do Bling. Devolve null se não for de uma máquina. */
export function lerServico(nome: string): { marca: string | null; tipo: string; modelo: string } | null {
  // Preço no fim do nome ("… / 50.00") não é parte do modelo.
  let texto = ` ${nome.replace(/[–—]/g, "-").replace(/\s+/g, " ").replace(/\s*\/\s*\d+([.,]\d+)?\s*$/, "").trim()} `;

  // Marca escrita no nome (em qualquer posição).
  let marca: string | null = null;
  for (const [chave, rotulo] of Object.entries(MARCAS)) {
    const re = new RegExp(`(^|[\\s/-])${chave}(?=$|[\\s/-])`, "i");
    if (re.test(texto)) {
      marca ??= rotulo;
      texto = texto.replace(new RegExp(`(^|[\\s/-])${chave}(?=$|[\\s/-])`, "gi"), " ");
    }
  }

  // Tira o começo "Serviço de manutenção" / "Serviço de assistência técnica".
  texto = texto
    .replace(/^[\s-]*SERVI[CÇ]OS?\b\s*(DE\s+)?(MANUTEN[CÇ][AÃ]O|ASSIST[EÊ]NCIA\s+T[EÉ]CNICA)?/i, "")
    .replace(/^[\s-]+/, "")
    .replace(/[\s-]+$/, "")
    .trim();

  const partes = texto.split(" ").filter(Boolean);
  // Pula as medidas do tipo, quando ainda vem algo com número depois.
  const temNumeroDepois = (k: number) => partes.slice(k).some((p) => /\d/.test(p));
  let k = 0;
  let comNumero = -1;
  while (k < partes.length) {
    const p = partes[k];
    if (NUMERO.test(p) && UNIDADE.test(partes[k + 1] ?? "") && temNumeroDepois(k + 2)) { k += 2; continue; }
    if (NUMERO_COM_UNIDADE.test(p) && temNumeroDepois(k + 1)) { k += 1; continue; }
    if (/\d/.test(p)) { comNumero = k; break; }
    k += 1;
  }
  if (comNumero < 0) return null; // DIAGNOSTICO, GARANTIA, nome cortado sem modelo…

  let inicio = comNumero;
  // Letras do modelo antes do número ("GSB 13 RE", "GDC 14-40").
  const anterior = partes[comNumero - 1];
  if (anterior && /^[A-ZÀ-Ú]{2,4}$/i.test(anterior) && !NAO_MODELO.has(anterior.toUpperCase())) {
    inicio -= 1;
  }
  const tipo = partes.slice(0, inicio).join(" ");
  const modelo = partes.slice(inicio).join(" ").toUpperCase();
  if (!modelo) return null;

  if (!marca) {
    const primeiro = semAcento(modelo.split(" ")[0]);
    if (LINHA_BOSCH.test(primeiro)) marca = "Bosch";
    else if (MODELO_MAKITA.test(primeiro)) marca = "Makita";
  }

  return { marca, tipo: tipo ? primeiraMaiuscula(tipo) : "", modelo };
}

/**
 * Serviço de manutenção só por tipo, sem modelo ("SERVICO DE MANUTENCAO LIXADEIRA ORBITAL",
 * "… OUTRAS MAQUINAS"). Serve de base de preço para máquina de outra marca (gestor, 21/12).
 * Devolve null para o que não é serviço de manutenção (DIAGNOSTICO, GARANTIA, PRESTACAO…).
 */
export function lerServicoGenerico(nome: string): { marca: string | null; tipo: string; modelo: string } | null {
  let texto = nome.replace(/[–—]/g, "-").replace(/\s+/g, " ").replace(/\s*\/\s*\d+([.,]\d+)?\s*$/, "").trim();
  const prefixo = /^[\s-]*SERVI[CÇ]OS?\s+(DE\s+)?(MANUTEN[CÇ][AÃ]O|ASSIST[EÊ]NCIA\s+T[EÉ]CNICA)\b[\s-]*/i;
  if (!prefixo.test(texto)) return null;
  texto = texto.replace(prefixo, "");
  let marca: string | null = null;
  for (const [chave, rotulo] of Object.entries(MARCAS)) {
    const re = new RegExp(`(^|[\\s/-])${chave}(?=$|[\\s/-])`, "gi");
    if (re.test(texto)) {
      marca ??= rotulo;
      texto = texto.replace(re, " ");
    }
  }
  texto = texto.replace(/\s+/g, " ").replace(/^[\s-]+|[\s-]+$/g, "").trim();
  // Nome cortado no Bling termina com pedaço de linha Bosch ("… PARAFUSADEIRA GSR"): não é tipo.
  texto = texto.replace(/\s+G[A-Z]{1,2}R?$/i, "").trim();
  if (texto.length < 3) return null; // "SERVICO DE MANUTENCAO" sozinho não diz o tipo
  return { marca, tipo: primeiraMaiuscula(texto), modelo: "" };
}

/**
 * Monta o catálogo com os serviços ativos que correspondem a uma máquina.
 * genericos: inclui também os serviços só por tipo (tela de entrada da máquina).
 */
export function montarCatalogo(
  servicos: { bling_id: number; nome: string; preco: number | string | null }[],
  opcoes: { genericos?: boolean } = {},
): MaquinaDoCatalogo[] {
  const lista: MaquinaDoCatalogo[] = [];
  for (const s of servicos) {
    const base = { servicoId: Number(s.bling_id), nomeServico: s.nome, preco: Number(s.preco ?? 0) };
    const lido = lerServico(s.nome);
    if (lido) { lista.push({ ...base, ...lido }); continue; }
    const generico = opcoes.genericos ? lerServicoGenerico(s.nome) : null;
    if (generico) lista.push({ ...base, ...generico, generico: true });
  }
  return lista.sort((a, b) => a.modelo.localeCompare(b.modelo, "pt-BR") || a.tipo.localeCompare(b.tipo, "pt-BR"));
}

/** Serviço que serve de base para máquina de outra marca: sem marca no nome, ou só por tipo. */
export function servirParaOutraMarca(m: MaquinaDoCatalogo): boolean {
  return m.marca === null;
}

/** Tipo sem acento e sem palavras que não mudam a máquina ("de", "manutenção"…), para juntar repetidos. */
function tipoNormalizado(m: MaquinaDoCatalogo): string {
  return semAcento((m.tipo || m.modelo || m.nomeServico).toLowerCase())
    .replace(/[^a-z0-9,]+/g, " ")
    .split(" ")
    // "gr", "gs", "gsr": sobra de nome cortado no Bling (linha Bosch), não muda o tipo.
    .filter((p) => p && !["de", "da", "do", "e", "manut", "manutencao", "reparo", "para"].includes(p) && !/^g[a-z]{1,2}r?$/.test(p))
    .join(" ");
}

/** A palavra digitada bate com o texto? Aceita parte da palavra e erro de digitação no fim ("martelte"). */
function palavraBate(alvo: string, p: string): boolean {
  if (alvo.includes(p)) return true;
  return p.length >= 5 && alvo.includes(p.slice(0, Math.max(4, p.length - 3)));
}

/**
 * Serviços base para outra marca que batem com o que foi digitado (ex.: "martelete",
 * "serra marmore", "tico"), sem acento, aceitando parte da palavra. Junta os repetidos
 * (mesmo tipo + mesmo valor). Nada digitado = nada mostrado (gestor, 21/12: sem lista enorme).
 */
export function servicosParaOutraMarca(catalogo: MaquinaDoCatalogo[], termo: string, limite = 8): MaquinaDoCatalogo[] {
  const palavras = semAcento(termo.toLowerCase()).split(/[^a-z0-9,]+/).filter((p) => p.length >= 2);
  if (palavras.length === 0) return [];
  const vistos = new Set<string>();
  return catalogo
    .filter(servirParaOutraMarca)
    .filter((m) => {
      const alvo = `${tipoNormalizado(m)} ${semAcento(m.nomeServico.toLowerCase())}`;
      return palavras.every((p) => palavraBate(alvo, p));
    })
    // Preferência: serviço só por tipo, depois o nome mais curto.
    .sort((a, b) => Number(Boolean(b.generico)) - Number(Boolean(a.generico)) || (a.tipo || a.modelo).length - (b.tipo || b.modelo).length)
    .filter((m) => {
      const chave = `${tipoNormalizado(m)}|${m.preco}`;
      if (vistos.has(chave)) return false;
      vistos.add(chave);
      return true;
    })
    .sort((a, b) => a.preco - b.preco || a.tipo.localeCompare(b.tipo, "pt-BR"))
    .slice(0, limite);
}

/**
 * Procura no catálogo por todas as palavras digitadas (sem acento). Se faltar
 * resultado, completa com os serviços base de outra marca que batem com alguma
 * palavra (ex.: "furadeira vonder" traz os genéricos de furadeira).
 */
export function procurarNoCatalogo(catalogo: MaquinaDoCatalogo[], termo: string, limite = 8): MaquinaDoCatalogo[] {
  const palavras = semAcento(termo.toLowerCase()).split(/\s+/).filter(Boolean);
  if (palavras.length === 0) return [];
  const compacto = (t: string) => semAcento(t.toLowerCase()).replace(/[\s-]/g, "");
  const alvoDe = (m: MaquinaDoCatalogo) => semAcento(`${m.nomeServico} ${m.marca ?? ""} ${m.modelo} ${m.tipo}`.toLowerCase());
  const bate = (alvo: string, p: string) => alvo.includes(p) || compacto(alvo).includes(compacto(p));
  const todas = catalogo.filter((m) => {
    const alvo = alvoDe(m);
    return palavras.every((p) => bate(alvo, p));
  });
  if (todas.length >= limite) return todas.slice(0, limite);
  const ja = new Set(todas.map((m) => m.servicoId));
  const longas = palavras.filter((p) => p.length >= 3);
  const parciais = catalogo
    .filter((m) => servirParaOutraMarca(m) && !ja.has(m.servicoId))
    .map((m) => ({ m, n: longas.filter((p) => alvoDe(m).includes(p)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || Number(Boolean(b.m.generico)) - Number(Boolean(a.m.generico)))
    .map((x) => x.m);
  return [...todas, ...parciais].slice(0, limite);
}
