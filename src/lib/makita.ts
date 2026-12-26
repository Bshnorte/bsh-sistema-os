// Aba "Makita / Bling" (aprovada por Marcus em 14/12/2026): leitura das três
// planilhas da Makita, busca e regras de exibição. Arquivo sem servidor:
// roda no navegador (envio das planilhas) e nos testes.
//
// Planilhas (cada envio troca a tabela inteira):
//  - estoque: PRODUTO, ALTERNATIVO, DESCR, LOCALIZACAO, ARMAZEM, SALDO (toda segunda)
//  - maquinas: máquinas e acessórios, cabeçalho na linha 9 (toda segunda)
//  - pecas: peças e acessórios (.xlsb), cabeçalho na linha 9 (a cada ~6 meses)
//
// Preço mostrado (decisão de Marcus, 14/12): SOMENTE o preço à vista
// antecipado, coluna "À VISTA C/ 4% DESC (COM IMPOSTOS)". A planilha de peças
// não tem coluna de 4%: usa a "À VISTA C/ 2.5% DESC (COM IMPOSTOS)", e a tela
// mostra o percentual que veio no cabeçalho.
//
// CORREÇÃO 15/12 (print de pedido real de Marcus, 15 peças conferidas): a
// planilha de peças vem SEM os descontos da BSH (DESC GRUPO/ADIC zerados), e a
// coluna de 2,5% fica ~70% acima do que a loja paga. O desconto de peças é
// FLAT (confirmado por Marcus): preço de lista − 40% − 5% − 5% − 2,5% à vista,
// mais o ST (%) quando a peça tem. As colunas de preço da planilha de peças
// não são usadas.

import type { Celula, Linhas } from "./planilha-leitor";

export type TipoPlanilha = "estoque" | "maquinas" | "pecas";

export const PLANILHAS: { tipo: TipoPlanilha; nome: string; frequencia: string; limiteDias: number }[] = [
  { tipo: "estoque", nome: "Saldo de estoque Makita", frequencia: "toda segunda", limiteDias: 7 },
  { tipo: "maquinas", nome: "Máquinas e acessórios", frequencia: "toda segunda", limiteDias: 7 },
  { tipo: "pecas", nome: "Peças", frequencia: "a cada ~6 meses", limiteDias: 200 },
];

export type ItemMakita = {
  codigo: string;
  chave: string;
  fam: string; // MAQ, ACE ou PEC
  descricao: string;
  modelo: string;
  grupo: string;
  aplicacao: string[];
  status: string;
  ncm: string;
  ipi: number;
  st: number;
  preco: number; // à vista antecipado (com impostos)
  desconto_avista: number; // 4 ou 2.5
  desc_promo: number;
  preco_promo: number | null; // à vista com desconto promocional, quando a Makita dá promoção
  alternativo: string;
  busca: string;
};

export type EstoqueMakita = {
  codigo: string;
  chave: string;
  descricao: string;
  localizacao: string;
  armazem: string;
  saldo: number;
  busca: string;
};

export type Leitura<T> = { tipo: TipoPlanilha; vigencia: string; linhas: T[]; avisos: string[] };

/** Código só com letras e números, maiúsculo: "650710-5" = "6507105". */
export function chaveCodigo(s: string): string {
  return String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Texto para busca: minúsculo, sem acento, espaços simples. */
export function normalizar(s: string): string {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const txt = (c: Celula | undefined) => (c === null || c === undefined ? "" : String(c).trim());
const num = (c: Celula | undefined) => {
  if (typeof c === "number") return Number.isFinite(c) ? c : 0;
  const n = Number(String(c ?? "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const cab = (c: Celula | undefined) => normalizar(txt(c)).toUpperCase();

function acharCabecalho(linhas: Linhas, exigidos: string[]): number {
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const nomes = (linhas[i] ?? []).map(cab);
    if (exigidos.every((e) => nomes.includes(e))) return i;
  }
  return -1;
}

function vigencia(linhas: Linhas, ate: number): string {
  for (let i = 0; i < ate; i++) for (const c of linhas[i] ?? []) {
    const t = txt(c);
    if (/^vig[eê]ncia/i.test(t)) return t.replace(/^vig[eê]ncia\s*/i, "");
  }
  return "";
}

/** Descobre qual das três planilhas é o arquivo. */
export function tipoDaPlanilha(linhas: Linhas): TipoPlanilha | null {
  if (acharCabecalho(linhas, ["PRODUTO", "SALDO"]) >= 0) return "estoque";
  if (acharCabecalho(linhas, ["CODIGO MAKITA", "APLICACAO"]) >= 0) return "pecas";
  if (acharCabecalho(linhas, ["CODIGO MAKITA", "MODELO"]) >= 0) return "maquinas";
  return null;
}

export const NOME_TIPO: Record<TipoPlanilha, string> = { estoque: "saldo de estoque", maquinas: "máquinas e acessórios", pecas: "peças" };

export function lerEstoque(linhas: Linhas): Leitura<EstoqueMakita> {
  const h = acharCabecalho(linhas, ["PRODUTO", "SALDO"]);
  if (h < 0) throw new Error("Não achei as colunas PRODUTO e SALDO. Esta é a planilha de saldo de estoque?");
  const nomes = linhas[h].map(cab);
  const col = (n: string) => nomes.indexOf(n);
  const [cP, cD, cL, cA, cS] = [col("PRODUTO"), col("DESCR"), col("LOCALIZACAO"), col("ARMAZEM"), col("SALDO")];
  const vistos = new Set<string>();
  const out: EstoqueMakita[] = [];
  const avisos: string[] = [];
  for (let i = h + 1; i < linhas.length; i++) {
    const l = linhas[i] ?? [];
    const codigo = txt(l[cP]);
    if (!codigo) continue;
    if (vistos.has(codigo)) { avisos.push(`Código repetido ignorado: ${codigo} (linha ${i + 1})`); continue; }
    vistos.add(codigo);
    const descricao = txt(l[cD]);
    out.push({
      codigo,
      chave: chaveCodigo(codigo),
      descricao,
      localizacao: cL >= 0 ? txt(l[cL]) : "",
      armazem: cA >= 0 ? txt(l[cA]) : "",
      saldo: num(l[cS]),
      busca: normalizar([codigo, chaveCodigo(codigo), descricao].join(" ")),
    });
  }
  return { tipo: "estoque", vigencia: "", linhas: out, avisos };
}

function colunaAVista(nomes: string[], promo: boolean): { i: number; pct: number } {
  for (let i = 0; i < nomes.length; i++) {
    const n = nomes[i];
    if (!n.startsWith("A VISTA") || !n.includes("COM IMPOSTOS") || n.includes("PROMO") !== promo) continue;
    const pct = /(\d+(?:[.,]\d+)?)\s*%/.exec(n);
    return { i, pct: pct ? Number(pct[1].replace(",", ".")) : 0 };
  }
  return { i: -1, pct: 0 };
}

/** Descontos flat de peças Makita (15/12/2026), aplicados em cascata. */
export const DESCONTOS_PECAS = [40, 5, 5];
export const DESCONTO_AVISTA_PECAS = 2.5;

/** Custo da peça: lista com os descontos flat, + IPI e ST (%) quando houver. */
export function precoPeca(lista: number, ipi: number, st: number): number {
  let v = lista;
  for (const d of [...DESCONTOS_PECAS, DESCONTO_AVISTA_PECAS]) v *= 1 - d / 100;
  v *= (1 + ipi / 100) * (1 + st / 100);
  return Math.round(v * 100) / 100;
}

function lerPrecos(linhas: Linhas, tipo: "maquinas" | "pecas"): Leitura<ItemMakita> {
  const exig = tipo === "pecas" ? ["CODIGO MAKITA", "APLICACAO"] : ["CODIGO MAKITA", "MODELO"];
  const h = acharCabecalho(linhas, exig);
  if (h < 0) throw new Error(`Não achei o cabeçalho da tabela de ${NOME_TIPO[tipo]} (colunas ${exig.join(" e ")}).`);
  const nomes = linhas[h].map(cab);
  const col = (...ns: string[]) => { for (const n of ns) { const i = nomes.indexOf(n); if (i >= 0) return i; } return -1; };
  const av = colunaAVista(nomes, false);
  if (av.i < 0) throw new Error("Não achei a coluna do preço à vista (COM IMPOSTOS) na planilha.");
  const avp = colunaAVista(nomes, true);
  const lista = nomes.findIndex((n) => n.startsWith("PRECO LISTA") && !n.includes("IPI"));
  if (tipo === "pecas" && lista < 0) throw new Error("Não achei a coluna PREÇO LISTA na planilha de peças.");
  const c = {
    fam: col("FAM"),
    cod: col("CODIGO MAKITA"),
    desc: col("DESCRICAO RESUMIDA"),
    modelo: col("MODELO"),
    grupo: col("GRUPO LINHA / SEGMENTO", "LINHA"),
    apl: col("APLICACAO"),
    status: col("STATUS", "RESP"),
    alt: col("ALTERNATIVO"),
    ncm: col("NCM"),
    ipi: col("IPI"),
    st: col("ST"),
    promo: col("DESC PROMO"),
  };
  const vistos = new Set<string>();
  const out: ItemMakita[] = [];
  const avisos: string[] = [];
  for (let i = h + 1; i < linhas.length; i++) {
    const l = linhas[i] ?? [];
    const codigo = txt(l[c.cod]);
    if (!codigo) continue;
    if (vistos.has(codigo)) { avisos.push(`Código repetido ignorado: ${codigo} (linha ${i + 1})`); continue; }
    vistos.add(codigo);
    const descricao = txt(l[c.desc]);
    const modelo = c.modelo >= 0 ? txt(l[c.modelo]) : "";
    const grupo = c.grupo >= 0 ? txt(l[c.grupo]) : "";
    const aplicacao = c.apl >= 0 ? txt(l[c.apl]).split("/").map((s) => s.trim().toUpperCase()).filter(Boolean) : [];
    let status = c.status >= 0 ? txt(l[c.status]) : "";
    if (/^(comercial|ambos)$/i.test(status)) status = "Em linha";
    const ipi = c.ipi >= 0 ? num(l[c.ipi]) : 0;
    const st = c.st >= 0 ? num(l[c.st]) : 0;
    const preco = tipo === "pecas" ? precoPeca(num(l[lista]), ipi, st) : Math.round(num(l[av.i]) * 100) / 100;
    const descPromo = c.promo >= 0 ? num(l[c.promo]) : 0;
    const pp = avp.i >= 0 ? Math.round(num(l[avp.i]) * 100) / 100 : 0;
    const alternativo = c.alt >= 0 ? txt(l[c.alt]) : "";
    out.push({
      codigo,
      chave: chaveCodigo(codigo),
      fam: txt(l[c.fam]).toUpperCase() || (tipo === "pecas" ? "PEC" : "ACE"),
      descricao,
      modelo,
      grupo,
      aplicacao,
      status,
      ncm: c.ncm >= 0 ? txt(l[c.ncm]) : "",
      ipi,
      st: Math.round(st * 100) / 100,
      preco,
      desconto_avista: tipo === "pecas" ? DESCONTO_AVISTA_PECAS : av.pct,
      desc_promo: descPromo,
      // Promoção só quando a Makita deu desconto promocional e o preço fica menor.
      preco_promo: descPromo > 0 && pp > 0 && pp < preco ? pp : null,
      alternativo,
      busca: normalizar([codigo, chaveCodigo(codigo), descricao, modelo, chaveCodigo(modelo), grupo, aplicacao.join(" "), alternativo].join(" ")),
    });
  }
  return { tipo, vigencia: vigencia(linhas, h), linhas: out, avisos };
}

export const lerMaquinas = (l: Linhas) => lerPrecos(l, "maquinas");
export const lerPecas = (l: Linhas) => lerPrecos(l, "pecas");

/** Lê a planilha conferindo se é do tipo esperado. */
export function lerPlanilhaMakita(linhas: Linhas, esperado: TipoPlanilha): Leitura<ItemMakita> | Leitura<EstoqueMakita> {
  const t = tipoDaPlanilha(linhas);
  if (t && t !== esperado) {
    throw new Error(`Este arquivo parece ser a planilha de ${NOME_TIPO[t]}, não a de ${NOME_TIPO[esperado]}. Envie no quadro certo.`);
  }
  if (esperado === "estoque") return lerEstoque(linhas);
  return lerPrecos(linhas, esperado);
}

// ---------- conteúdo do kit (legenda do sufixo, a confirmar) ----------

const BATERIA: Record<string, string> = { F: "3,0Ah", T: "5,0Ah", M: "4,0Ah", G: "6,0Ah" };

/**
 * O que vem na configuração da máquina. Se a descrição da Makita traz o
 * conteúdo ("+"), usa ela; senão, a legenda do sufixo do código, marcada
 * "a confirmar" (ainda não confirmada por Marcus).
 */
export function conteudoDoKit(codigo: string, descricao: string): { texto: string; aConfirmar: boolean; naoInformado?: boolean } | null {
  if (/\+/.test(descricao)) return { texto: `Conteúdo (descrição Makita): ${descricao}`, aConfirmar: false };
  const m = codigo.toUpperCase().replace(/-\d+V$/, "").match(/^[A-Z]{2,3}\d{3,4}([A-Z0-9]*?)(-.*)?$/);
  if (!m || !m[1]) return null;
  const sf = m[1];
  if (sf === "Z") return { texto: "Só a ferramenta (sem bateria e sem carregador)", aConfirmar: true };
  if (sf === "ZK") return { texto: "Só a ferramenta, com maleta", aConfirmar: true };
  if (sf === "ZJ") return { texto: "Só a ferramenta, com maleta Makpac", aConfirmar: true };
  const k = sf.match(/^R([FTMG])(1?)([EJ])$/);
  if (k) {
    return {
      texto: `Carregador rápido + ${k[2] ? "1 bateria" : "2 baterias"} ${BATERIA[k[1]]} + ${k[3] === "J" ? "maleta Makpac" : "maleta plástica"}`,
      aConfirmar: true,
    };
  }
  return { texto: `Conteúdo do kit não informado pela Makita (${sf})`, aConfirmar: false, naoInformado: true };
}

// ---------- "Várias peças de uma vez" ----------

export type LinhaLista = { codigo: string; quantidade: number };

/** Lê "código [quantidade]" por linha (espaço, tab, ; ou , separam). */
export function lerListaColada(texto: string): LinhaLista[] {
  const out: LinhaLista[] = [];
  for (const bruta of texto.split(/\r?\n/)) {
    const l = bruta.trim();
    if (!l) continue;
    const p = l.split(/[\s;\t,]+/).filter(Boolean);
    const codigo = p[0].toUpperCase();
    if (!chaveCodigo(codigo)) continue;
    const q = p.slice(1).map((x) => Number(x.replace(",", "."))).find((n) => Number.isFinite(n) && n > 0);
    out.push({ codigo, quantidade: q ? Math.round(q) : 1 });
  }
  return out;
}

/** Lista de uma planilha enviada: acha a coluna de código e a de quantidade. */
export function listaDaPlanilha(linhas: Linhas): LinhaLista[] {
  let cCod = -1;
  let cQtd = -1;
  let ini = 0;
  for (let i = 0; i < Math.min(linhas.length, 20); i++) {
    const nomes = (linhas[i] ?? []).map(cab);
    const ic = nomes.findIndex((n) => /^(CODIGO|COD|PRODUTO|PART ?NUMBER|REFERENCIA|REF|ITEM|CODIGO MAKITA)\b/.test(n));
    if (ic >= 0) {
      cCod = ic;
      cQtd = nomes.findIndex((n) => /^(QTD|QTDE|QUANT|QUANTIDADE)/.test(n));
      ini = i + 1;
      break;
    }
  }
  if (cCod < 0) {
    // Sem cabeçalho: 1ª coluna = código, 2ª (se for número) = quantidade.
    cCod = 0;
    cQtd = 1;
  }
  const out: LinhaLista[] = [];
  for (let i = ini; i < linhas.length; i++) {
    const l = linhas[i] ?? [];
    const codigo = txt(l[cCod]).toUpperCase();
    if (!codigo || !chaveCodigo(codigo)) continue;
    const q = cQtd >= 0 ? num(l[cQtd]) : 0;
    out.push({ codigo, quantidade: q > 0 ? Math.round(q) : 1 });
  }
  return out;
}

export type Situacao = "tem" | "falta" | "diferente" | "sem" | "nao";

/** Situação de uma linha da lista: Tem / Falta / Saldo diferente / Sem estoque / Não encontrado. */
export function situacaoDaLinha(encontrado: boolean, qtd: number, bling: number | null, makita: number, livre: number | null = bling): { s: Situacao; texto: string } {
  if (!encontrado) return { s: "nao", texto: "Não encontrado" };
  if (bling !== null && bling !== makita) return { s: "diferente", texto: "Saldo diferente" };
  const tem = Math.max(livre ?? 0, makita);
  if (tem >= qtd) return { s: "tem", texto: "Tem" };
  if (tem > 0) return { s: "falta", texto: `Falta ${qtd - tem}` };
  return { s: "sem", texto: "Sem estoque" };
}

export function dinheiro(v: number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Dias inteiros entre duas datas (para o aviso de planilha velha). */
export function diasDesde(iso: string, agora = new Date()): number {
  return Math.floor((agora.getTime() - new Date(iso).getTime()) / 86400000);
}
