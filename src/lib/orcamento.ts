// Orçamento em PDF para empresas (pedaço 1: gerar, imprimir e baixar).
// Regras aprovadas por Marcus em 13/12/2026:
// - o PDF mostra EXATAMENTE o que está na OS do Bling (nada calculado aqui;
//   o banco do sistema sempre bate com o Bling);
// - um PDF por máquina; nome = Orcamento_OS_<nº>[_<remessa>].pdf;
// - empresa da lista de exceção: peças a R$ 0 (ou 0,01) e serviço com valor
//   = "Proposta somente de serviço" (peças descritas, sem preço); serviço a
//   R$ 0 (ou 0,01) e peças com valor = "Proposta somente de peças";
// - fora da lista: sempre o formato padrão (peças e mão de obra separadas).
// Sem "server-only": usado também pelos testes.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from "pdf-lib";

export type ItemOrc = { codigo: string; nome: string; quantidade: number; unitario: number; total: number };
export type DadosOrcamento = {
  blingId: number;
  numero: string;
  situacao: string;
  emitidoEm: string; // AAAA-MM-DD
  cliente: { nome: string; documento: string; tipo: string; celular: string; email: string };
  equipamento: string;
  serie: string;
  defeito: string;
  remessa: string;
  pecas: ItemOrc[];
  servicos: ItemOrc[];
  desconto: number; // em reais, já como o Bling mostra (0 se não há)
  total: number; // total da OS no Bling
  excecao: boolean;
};
export type Formato = "padrao" | "so_servico" | "so_pecas";

export type Loja = { nome: string; documento: string; endereco: string; contato: string; validadeDias: number; condicoes: string[] };

const zero = (v: number) => Math.abs(v) <= 0.011;

export function formatoDoPdf(d: Pick<DadosOrcamento, "pecas" | "servicos" | "excecao">): Formato {
  if (!d.excecao) return "padrao";
  const pecasZero = d.pecas.length > 0 && d.pecas.every((p) => zero(p.total) && zero(p.unitario));
  const servZero = d.servicos.every((s) => zero(s.total) && zero(s.unitario));
  if (pecasZero && d.servicos.length > 0 && !servZero) return "so_servico";
  if (d.pecas.length > 0 && !pecasZero && servZero) return "so_pecas";
  return "padrao";
}

export function nomeDoArquivo(numero: string, remessa?: string | null): string {
  const n = String(numero).replace(/[^0-9A-Za-z]/g, "");
  const r = String(remessa ?? "").normalize("NFD").replace(/[^0-9A-Za-z]/g, "").slice(0, 30);
  return `Orcamento_OS_${n}${r ? `_${r}` : ""}.pdf`;
}

/**
 * Remessa / NF de envio escrita em texto livre na OS do Bling (o Bling não tem
 * campo próprio). Aceita "REMESSA 12345", "Remessa nº 12.345", "NF DE ENVIO: 987",
 * "NF REMESSA 55". O número precisa começar com dígito.
 */
export function remessaDoTexto(...textos: (string | null | undefined)[]): string {
  const re = /(?:\bremessa|\bnf\s*(?:de\s*)?(?:envio|remessa))\b\s*(?:n[º°o]?\.?\s*)?[:#=\-]?\s*([0-9][0-9A-Za-z.\/\-]{0,29})/i;
  for (const t of textos) {
    const m = re.exec(String(t ?? "").normalize("NFC"));
    if (m) return m[1].replace(/[.\-\/]+$/, "");
  }
  return "";
}

/**
 * Número de série para o PDF: tira o "REMESSA 123" e não repete a descrição da
 * máquina (na loja o campo série às vezes leva a descrição inteira + remessa).
 */
export function serieLimpa(serie: string | null | undefined, equipamento: string | null | undefined): string {
  const tirar = (t: string) => t.replace(/(?:\bremessa|\bnf\s*(?:de\s*)?(?:envio|remessa))\b\s*(?:n[º°o]?\.?\s*)?[:#=\-]?\s*[0-9][0-9A-Za-z.\/\-]*/gi, " ");
  const norm = (t: string) => tirar(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^0-9a-z]/gi, "").toLowerCase();
  const s = tirar(String(serie ?? "")).replace(/\s+/g, " ").trim();
  if (!s) return "";
  const eq = String(equipamento ?? "").split(/\r?\n/).map(norm).filter(Boolean);
  const ns = norm(s);
  if (eq.some((l) => l === ns || (ns.length > 8 && l.includes(ns)) || (l.length > 8 && ns.includes(l)))) return "";
  return s;
}

export function reais(v: number): string {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/ /g, " ");
}
export function dataBr(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}
export function somaDias(iso: string, dias: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Texto que as fontes padrão do PDF (WinAnsi) conseguem escrever. */
export function textoPdf(t: string): string {
  return String(t ?? "")
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7e -ÿ€]/g, "")
    .trim();
}

// ---------------- desenho do PDF ----------------

const AZUL = rgb(0x01 / 255, 0x3b / 255, 0x6b / 255);
const CINZA = rgb(0.4, 0.42, 0.45);
const LINHA = rgb(0.86, 0.88, 0.91);
const PRETO = rgb(0.1, 0.1, 0.12);
const AMARELO = rgb(1, 0.957, 0.76);

type Ctx = { page: PDFPage; doc: PDFDocument; f: PDFFont; b: PDFFont; y: number; logo: PDFImage | null; loja: Loja; d: DadosOrcamento };
const A4: [number, number] = [595.28, 841.89];
const M = 40; // margem
const LARG = A4[0] - 2 * M;

function quebrar(texto: string, fonte: PDFFont, tam: number, largura: number): string[] {
  const palavras = textoPdf(texto).split(/\s+/).filter(Boolean);
  const linhas: string[] = [];
  let atual = "";
  for (const p of palavras) {
    const teste = atual ? `${atual} ${p}` : p;
    if (fonte.widthOfTextAtSize(teste, tam) <= largura) atual = teste;
    else {
      if (atual) linhas.push(atual);
      atual = p;
      while (fonte.widthOfTextAtSize(atual, tam) > largura && atual.length > 1) {
        let corte = atual.length - 1;
        while (corte > 1 && fonte.widthOfTextAtSize(atual.slice(0, corte), tam) > largura) corte--;
        linhas.push(atual.slice(0, corte));
        atual = atual.slice(corte);
      }
    }
  }
  if (atual) linhas.push(atual);
  return linhas.length ? linhas : [""];
}

function escrever(c: Ctx, t: string, x: number, y: number, tam: number, opt: { negrito?: boolean; cor?: ReturnType<typeof rgb>; direita?: number } = {}) {
  const fonte = opt.negrito ? c.b : c.f;
  const s = textoPdf(t);
  const xx = opt.direita != null ? opt.direita - fonte.widthOfTextAtSize(s, tam) : x;
  c.page.drawText(s, { x: xx, y, size: tam, font: fonte, color: opt.cor ?? PRETO });
}

function novaPagina(c: Ctx) {
  c.page = c.doc.addPage(A4);
  c.y = A4[1] - M;
  escrever(c, `Orçamento OS nº ${c.d.numero} (continuação)`, M, c.y, 9, { cor: CINZA });
  c.y -= 18;
}
function precisa(c: Ctx, altura: number) {
  if (c.y - altura < M + 20) novaPagina(c);
}

type Coluna = { titulo: string; largura: number; direita?: boolean; negrito?: boolean };
function tabela(c: Ctx, colunas: Coluna[], linhas: string[][]) {
  const tam = 9;
  const desenharCabecalho = () => {
    precisa(c, 30);
    let x = M;
    for (const col of colunas) {
      escrever(c, col.titulo.toUpperCase(), x + 3, c.y - 10, 7.5, { cor: CINZA, negrito: true, direita: col.direita ? x + col.largura - 3 : undefined });
      x += col.largura;
    }
    c.y -= 15;
    c.page.drawLine({ start: { x: M, y: c.y }, end: { x: M + LARG, y: c.y }, thickness: 0.8, color: CINZA });
  };
  desenharCabecalho();
  for (const l of linhas) {
    const quebradas = colunas.map((col, i) => (col.direita ? [textoPdf(l[i] ?? "")] : quebrar(l[i] ?? "", col.negrito ? c.b : c.f, tam, col.largura - 6)));
    const alt = Math.max(...quebradas.map((q) => q.length)) * 11 + 6;
    if (c.y - alt < M + 20) {
      novaPagina(c);
      desenharCabecalho();
    }
    let x = M;
    colunas.forEach((col, i) => {
      quebradas[i].forEach((linha, k) =>
        escrever(c, linha, x + 3, c.y - 11 - k * 11, tam, { negrito: col.negrito, direita: col.direita ? x + col.largura - 3 : undefined }),
      );
      x += col.largura;
    });
    c.y -= alt;
    c.page.drawLine({ start: { x: M, y: c.y }, end: { x: M + LARG, y: c.y }, thickness: 0.4, color: LINHA });
  }
  c.y -= 10;
}

function faixa(c: Ctx, texto: string) {
  precisa(c, 24);
  const larg = c.b.widthOfTextAtSize(textoPdf(texto).toUpperCase(), 8.5) + 14;
  c.page.drawRectangle({ x: M, y: c.y - 16, width: larg, height: 16, color: AZUL });
  escrever(c, texto.toUpperCase(), M + 7, c.y - 11.5, 8.5, { negrito: true, cor: rgb(1, 1, 1) });
  c.y -= 24;
}

function linhaTotal(c: Ctx, rotulo: string, valor: string, forte = false) {
  precisa(c, 18);
  if (forte) c.page.drawLine({ start: { x: M, y: c.y }, end: { x: M + LARG, y: c.y }, thickness: 1.4, color: AZUL });
  escrever(c, rotulo, M + 3, c.y - 13, forte ? 11 : 9.5, { negrito: forte, cor: forte ? AZUL : PRETO });
  escrever(c, valor, 0, c.y - 13, forte ? 11 : 9.5, { negrito: forte, cor: forte ? AZUL : PRETO, direita: M + LARG - 3 });
  c.y -= 18;
}

/** Gera o PDF de uma OS. `logoPng` = bytes do logo (opcional). */
export async function gerarPdfOrcamento(d: DadosOrcamento, loja: Loja, logoPng?: Uint8Array | null): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Orçamento OS ${d.numero}`);
  doc.setAuthor(loja.nome);
  doc.setCreator("Sistema de OS BSH");
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const b = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = logoPng ? await doc.embedPng(logoPng).catch(() => null) : null;
  const c: Ctx = { doc, page: doc.addPage(A4), f, b, y: A4[1], logo, loja, d };

  // Faixa azul da marca
  const altTopo = 62;
  c.page.drawRectangle({ x: 0, y: A4[1] - altTopo, width: A4[0], height: altTopo, color: AZUL });
  if (logo) {
    const h = 30;
    const w = (logo.width / logo.height) * h;
    c.page.drawImage(logo, { x: M, y: A4[1] - altTopo / 2 - h / 2, width: w, height: h });
  } else escrever(c, loja.nome, M, A4[1] - 38, 16, { negrito: true, cor: rgb(1, 1, 1) });
  const branco = rgb(0.85, 0.9, 0.96);
  [loja.nome + (loja.documento ? ` · ${loja.documento}` : ""), ...loja.endereco.split("\n"), loja.contato].filter(Boolean).slice(0, 4).forEach((t, i) =>
    escrever(c, t, 0, A4[1] - 17 - i * 11, 8.5, { cor: branco, direita: A4[0] - M }),
  );
  c.y = A4[1] - altTopo - 26;

  // Título
  escrever(c, `Orçamento · OS nº ${d.numero}`, M, c.y, 16, { negrito: true, cor: AZUL });
  const validade = somaDias(d.emitidoEm, loja.validadeDias);
  escrever(c, `Emitido em ${dataBr(d.emitidoEm)} · válido até ${dataBr(validade)}`, 0, c.y + 2, 9, { cor: CINZA, direita: M + LARG });
  c.y -= 8;
  c.page.drawLine({ start: { x: M, y: c.y }, end: { x: M + LARG, y: c.y }, thickness: 1.4, color: AZUL });
  c.y -= 12;

  // Remessa em destaque
  if (d.remessa) {
    c.page.drawRectangle({ x: M, y: c.y - 24, width: LARG, height: 24, color: AMARELO, borderColor: rgb(0.91, 0.77, 0.28), borderWidth: 1 });
    escrever(c, "Sua remessa / NF de envio:", M + 8, c.y - 16, 10);
    escrever(c, d.remessa, M + 8 + f.widthOfTextAtSize("Sua remessa / NF de envio: ", 10), c.y - 16.5, 12, { negrito: true });
    c.y -= 36;
  }

  // Cliente e máquina, em 2 colunas
  const meia = LARG / 2;
  const bloco = (rotulo: string, linhas: string[], x: number, y: number) => {
    escrever(c, rotulo.toUpperCase(), x, y, 7.5, { cor: CINZA, negrito: true });
    let yy = y - 12;
    for (const l of linhas.filter(Boolean)) for (const q of quebrar(l, f, 9.5, meia - 12)) { escrever(c, q, x, yy, 9.5); yy -= 12; }
    return yy;
  };
  const y1 = bloco("Cliente", [d.cliente.nome, d.cliente.documento ? `${d.cliente.tipo === "J" ? "CNPJ" : "CPF/CNPJ"} ${d.cliente.documento}` : ""], M, c.y);
  const y2 = bloco("Contato", [d.cliente.celular, d.cliente.email], M + meia, c.y);
  c.y = Math.min(y1, y2) - 6;
  const y3 = bloco("Equipamento", [d.equipamento, d.serie ? `Série ${d.serie}` : ""], M, c.y);
  const y4 = bloco("Defeito relatado", [d.defeito || "-"], M + meia, c.y);
  c.y = Math.min(y3, y4) - 10;

  // Corpo conforme o formato
  const fmt = formatoDoPdf(d);
  const colPecas: Coluna[] = [
    { titulo: "Item", largura: 30 }, { titulo: "Código (part number)", largura: 110, negrito: true }, { titulo: "Peça", largura: 195 },
    { titulo: "Qtd", largura: 35, direita: true }, { titulo: "Unitário", largura: 72, direita: true }, { titulo: "Total", largura: LARG - 442, direita: true },
  ];
  const linhasPecas = d.pecas.map((p, i) => [String(i + 1), p.codigo || "-", p.nome, num(p.quantidade), reais(p.unitario), reais(p.total)]);
  const colServ = (titulo: string): Coluna[] => [{ titulo, largura: LARG - 110 }, { titulo: "Valor", largura: 110, direita: true }];
  const linhasServ = d.servicos.map((s) => [s.nome + (s.quantidade !== 1 ? ` (${num(s.quantidade)})` : ""), reais(s.total)]);
  const somaPecas = d.pecas.reduce((a, p) => a + p.total, 0);
  const somaServ = d.servicos.reduce((a, s) => a + s.total, 0);

  if (fmt === "so_servico") {
    faixa(c, "Proposta somente de serviço");
    tabela(c, colServ("Serviço"), linhasServ);
    tabela(c, [
      { titulo: "Item", largura: 30 }, { titulo: "Código (part number)", largura: 120, negrito: true },
      { titulo: "Peças que serão usadas no serviço", largura: LARG - 195 }, { titulo: "Qtd", largura: 45, direita: true },
    ], d.pecas.map((p, i) => [String(i + 1), p.codigo || "-", p.nome, num(p.quantidade)]));
  } else if (fmt === "so_pecas") {
    faixa(c, "Proposta somente de peças");
    tabela(c, colPecas, linhasPecas);
  } else {
    if (d.pecas.length) tabela(c, colPecas, linhasPecas);
    if (d.servicos.length) tabela(c, colServ("Mão de obra"), linhasServ);
    if (!d.pecas.length && !d.servicos.length) { escrever(c, "Sem peças ou serviços lançados na OS.", M, c.y - 10, 10, { cor: CINZA }); c.y -= 24; }
    if (d.pecas.length) linhaTotal(c, "Peças", reais(somaPecas));
    if (d.servicos.length) linhaTotal(c, "Mão de obra", reais(somaServ));
  }
  if (d.desconto > 0.009) linhaTotal(c, "Desconto", `- ${reais(d.desconto)}`);
  linhaTotal(c, `Total (igual à OS ${d.numero} no Bling)`, reais(d.total), true);
  c.y -= 8;

  // Condições
  const cond = [`Validade: ${loja.validadeDias} dias.`, ...loja.condicoes];
  if (fmt !== "so_pecas" && somaServ > 0.011) cond.push("Se o orçamento for recusado, é cobrada taxa de análise de 70% da mão de obra.");
  const textoCond = cond.join(" ");
  const linhasCond = quebrar(textoCond, f, 8.5, LARG - 20);
  const altCond = linhasCond.length * 11 + 22;
  precisa(c, altCond + 30);
  c.page.drawRectangle({ x: M, y: c.y - altCond, width: LARG, height: altCond, color: rgb(0.96, 0.97, 0.99) });
  escrever(c, "CONDIÇÕES", M + 10, c.y - 14, 7.5, { negrito: true, cor: CINZA });
  linhasCond.forEach((l, i) => escrever(c, l, M + 10, c.y - 27 - i * 11, 8.5));
  c.y -= altCond + 14;
  const aprovar = `Para aprovar: responda ${d.excecao ? "este e-mail" : "este e-mail ou pelo WhatsApp"} informando a OS ${d.numero} e, se houver, o número do pedido de compra.`;
  for (const l of quebrar(aprovar, b, 9, LARG)) { precisa(c, 14); escrever(c, l, M, c.y, 9, { negrito: true }); c.y -= 12; }

  // Rodapé com página
  const paginas = doc.getPages();
  paginas.forEach((p, i) => {
    const s = textoPdf(`OS ${d.numero} · página ${i + 1} de ${paginas.length}`);
    p.drawText(s, { x: A4[0] - M - f.widthOfTextAtSize(s, 7.5), y: 22, size: 7.5, font: f, color: CINZA });
  });
  return doc.save();
}

function num(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}
