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

/** Monta o catálogo com os serviços ativos que correspondem a uma máquina. */
export function montarCatalogo(
  servicos: { bling_id: number; nome: string; preco: number | string | null }[],
): MaquinaDoCatalogo[] {
  const lista: MaquinaDoCatalogo[] = [];
  for (const s of servicos) {
    const lido = lerServico(s.nome);
    if (!lido) continue;
    lista.push({ servicoId: Number(s.bling_id), nomeServico: s.nome, preco: Number(s.preco ?? 0), ...lido });
  }
  return lista.sort((a, b) => a.modelo.localeCompare(b.modelo, "pt-BR"));
}

/** Procura no catálogo por todas as palavras digitadas (sem acento). */
export function procurarNoCatalogo(catalogo: MaquinaDoCatalogo[], termo: string, limite = 8): MaquinaDoCatalogo[] {
  const palavras = semAcento(termo.toLowerCase()).split(/\s+/).filter(Boolean);
  if (palavras.length === 0) return [];
  const compacto = (t: string) => semAcento(t.toLowerCase()).replace(/[\s-]/g, "");
  return catalogo
    .filter((m) => {
      const alvo = semAcento(`${m.nomeServico} ${m.marca ?? ""} ${m.modelo} ${m.tipo}`.toLowerCase());
      const alvoCompacto = compacto(alvo);
      return palavras.every((p) => alvo.includes(p) || alvoCompacto.includes(compacto(p)));
    })
    .slice(0, limite);
}
