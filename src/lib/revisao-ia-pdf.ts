// PDF da revisão da IA (gestor, 17/12/2026), no modelo aprovado da OS 95036.
// Puro (sem banco): usado pelo servidor e pelos testes. Mostra custo e margem:
// fica SÓ no armazenamento privado do sistema (nunca nos anexos do Bling).
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { reais, textoPdf } from "./orcamento.ts";
import { cenariosDaOs } from "./cenarios-revisao.ts";
import type { LinhasMaquina } from "./chance-fechar.ts";
import { radarRiscos, rotuloNivel, riscoDominante, type LimitesRisco } from "./riscos-revisao.ts";
import { coberto, fonteCusto, hunterPorPeca, lucratividadeGeral, avaliarPrecoPeca, REGRA_PRECO_PADRAO, NOME_RESULTADO, ondeComprar, oQueCorrigir, precoCerto, seloGarantia, textoFornecedores, type Calculo, type Coluna, type Cor, type Justificativa, type Parecer } from "./revisao-ia.ts";

const A4: [number, number] = [595.28, 841.89];
const M = 36;
const LARG = A4[0] - 2 * M;
const PRETO = rgb(0.1, 0.1, 0.12);
const CINZA = rgb(0.4, 0.42, 0.45);
const LINHA = rgb(0.86, 0.88, 0.91);
const AZUL = rgb(0x01 / 255, 0x3b / 255, 0x6b / 255);
const VERMELHO = rgb(0.75, 0.12, 0.12);
const VERDE_PDF = rgb(0.07, 0.45, 0.27);
const FUNDO: Record<Cor, ReturnType<typeof rgb>> = { verde: rgb(0.86, 0.95, 0.87), amarelo: rgb(1, 0.95, 0.76), vermelho: rgb(0.99, 0.87, 0.87) };
const TINTA: Record<Cor, ReturnType<typeof rgb>> = { verde: rgb(0.1, 0.45, 0.18), amarelo: rgb(0.55, 0.38, 0), vermelho: VERMELHO };
const FRASE_COR: Record<Cor, string> = {
  verde: "sem alertas: pode liberar",
  amarelo: "não enviar ao cliente sem o consultor olhar",
  vermelho: "ERRO TÉCNICO: não vai ao cliente sem corrigir ou justificar",
};

type Ctx = { doc: PDFDocument; page: PDFPage; f: PDFFont; b: PDFFont; y: number; rodape: string; paginas: PDFPage[] };

function quebrar(texto: string, fonte: PDFFont, tam: number, largura: number): string[] {
  const palavras = textoPdf(texto).split(/\s+/).filter(Boolean);
  const linhas: string[] = [];
  let atual = "";
  for (const p of palavras) {
    const t = atual ? `${atual} ${p}` : p;
    if (fonte.widthOfTextAtSize(t, tam) <= largura) atual = t;
    else {
      if (atual) linhas.push(atual);
      atual = p;
    }
  }
  if (atual) linhas.push(atual);
  return linhas.length ? linhas : [""];
}

function texto(c: Ctx, t: string, x: number, y: number, tam: number, o: { negrito?: boolean; cor?: ReturnType<typeof rgb>; direita?: number } = {}) {
  const fonte = o.negrito ? c.b : c.f;
  const s = textoPdf(t);
  c.page.drawText(s, { x: o.direita != null ? o.direita - fonte.widthOfTextAtSize(s, tam) : x, y, size: tam, font: fonte, color: o.cor ?? PRETO });
}

function novaPagina(c: Ctx) {
  c.page = c.doc.addPage(A4);
  c.paginas.push(c.page);
  c.y = A4[1] - M;
}
function precisa(c: Ctx, alt: number) {
  if (c.y - alt < M + 24) novaPagina(c);
}

function paragrafo(c: Ctx, t: string, tam = 9.5, o: { negrito?: boolean; cor?: ReturnType<typeof rgb>; recuo?: number } = {}) {
  const recuo = o.recuo ?? 0;
  for (const l of quebrar(t, o.negrito ? c.b : c.f, tam, LARG - recuo)) {
    precisa(c, tam + 4);
    texto(c, l, M + recuo, c.y - tam, tam, o);
    c.y -= tam + 3.5;
  }
}

function titulo(c: Ctx, t: string) {
  precisa(c, 40);
  c.y -= 8;
  texto(c, t, M, c.y - 12, 12, { negrito: true, cor: AZUL });
  c.y -= 18;
}

function lista(c: Ctx, itens: string[], cor?: ReturnType<typeof rgb>) {
  for (const i of itens) {
    const linhas = quebrar(i, c.f, 9.5, LARG - 14);
    linhas.forEach((l, k) => {
      precisa(c, 13);
      if (k === 0) texto(c, "-", M + 2, c.y - 9.5, 9.5, { cor });
      texto(c, l, M + 12, c.y - 9.5, 9.5, { cor });
      c.y -= 13;
    });
  }
}

type Col = { t: string; w: number; dir?: boolean };
function tabela(c: Ctx, cols: Col[], linhas: { cel: string[]; vermelho?: boolean; negrito?: boolean }[]) {
  const cab = () => {
    precisa(c, 26);
    let x = M;
    for (const col of cols) {
      texto(c, col.t, x + 3, c.y - 10, 7.5, { negrito: true, cor: CINZA, direita: col.dir ? x + col.w - 3 : undefined });
      x += col.w;
    }
    c.y -= 14;
    c.page.drawLine({ start: { x: M, y: c.y }, end: { x: M + LARG, y: c.y }, thickness: 0.8, color: CINZA });
  };
  cab();
  for (const l of linhas) {
    const fonte = l.negrito ? c.b : c.f;
    const q = cols.map((col, i) => (col.dir ? [textoPdf(l.cel[i] ?? "")] : quebrar(l.cel[i] ?? "", fonte, 8.5, col.w - 6)));
    const alt = Math.max(...q.map((x) => x.length)) * 10.5 + 5;
    if (c.y - alt < M + 24) {
      novaPagina(c);
      cab();
    }
    let x = M;
    cols.forEach((col, i) => {
      q[i].forEach((s, k) => texto(c, s, x + 3, c.y - 10.5 - k * 10.5, 8.5, { negrito: l.negrito, cor: l.vermelho ? VERMELHO : PRETO, direita: col.dir ? x + col.w - 3 : undefined }));
      x += col.w;
    });
    c.y -= alt;
    c.page.drawLine({ start: { x: M, y: c.y }, end: { x: M + LARG, y: c.y }, thickness: 0.4, color: LINHA });
  }
  c.y -= 6;
}

function linhaValor(c: Ctx, rotulo: string, valor: string, forte = false) {
  precisa(c, 15);
  texto(c, rotulo, M + 3, c.y - 10.5, 9.5, { negrito: forte });
  texto(c, valor, 0, c.y - 10.5, 9.5, { negrito: forte, direita: M + LARG - 3 });
  c.y -= 15;
  c.page.drawLine({ start: { x: M, y: c.y + 2 }, end: { x: M + LARG, y: c.y + 2 }, thickness: 0.3, color: LINHA });
}

const pctTxt = (v: number | null) => (v == null ? "—" : `${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
const dataBr = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

export type DadosPdf = {
  calculo: Calculo;
  parecer: Parecer | null;
  cor: Cor;
  versao: number;
  geradoEm: Date;
  erroIA?: string | null;
  modeloIA?: string | null;
  /** Trava do REPROVADO: justificativa do consultor e avaliação da IA (entra no PDF quando existir). */
  justificativa?: Justificativa | null;
  /** Limites do radar de riscos (ausente = padrão). */
  limites?: LimitesRisco;
  linhas?: LinhasMaquina;
};

/** Gera o PDF da revisão. */
export async function gerarPdfRevisao(d: DadosPdf): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Revisão da IA · OS ${d.calculo.os.numero} · v${d.versao}`);
  doc.setProducer("BSH Norte · Sistema de OS");
  const c: Ctx = {
    doc, page: doc.addPage(A4), f: await doc.embedFont(StandardFonts.Helvetica), b: await doc.embedFont(StandardFonts.HelveticaBold),
    y: A4[1] - M, rodape: `BSH Norte · Revisão da IA · OS ${d.calculo.os.numero} · versão ${d.versao}`, paginas: [],
  };
  c.paginas.push(c.page);
  const k = d.calculo;
  const o = k.os;
  const t = k.totais;
  const quando = d.geradoEm.toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

  texto(c, `Revisão do orçamento · OS ${o.numero}`, M, c.y - 16, 16, { negrito: true, cor: AZUL });
  c.y -= 24;
  paragrafo(c, `${o.equipamento.split(/\r?\n/)[0]} · situação ${o.situacao} · entrada ${dataBr(o.entrada)} · revisão ${d.versao} de ${quando} (Manaus) · BSH Norte`, 8.5, { cor: CINZA });
  c.y -= 6;

  // Faixa de garantia (gestor, 18/12/2026): deixar claro que é garantia
  const selo = seloGarantia(o);
  if (selo) {
    precisa(c, 26);
    c.page.drawRectangle({ x: M, y: c.y - 22, width: LARG, height: 22, color: rgb(0.114, 0.306, 0.847) });
    texto(c, `${selo} · zere no Bling as peças cobertas e a mão de obra`, M + 8, c.y - 15, 10.5, { negrito: true, cor: rgb(1, 1, 1) });
    c.y -= 30;
  }
  // Faixa da cor
  const frase = `${NOME_RESULTADO[d.cor]} · ${FRASE_COR[d.cor]}`;
  precisa(c, 26);
  c.page.drawRectangle({ x: M, y: c.y - 22, width: LARG, height: 22, color: FUNDO[d.cor] });
  texto(c, frase, M + 8, c.y - 15, 10.5, { negrito: true, cor: TINTA[d.cor] });
  c.y -= 30;
  if (d.parecer) paragrafo(c, d.parecer.resumo, 10);
  else paragrafo(c, `A IA não respondeu (${d.erroIA ?? "erro"}). Abaixo, só o cálculo fixo do sistema.`, 10, { cor: VERMELHO });
  if (d.parecer?.erroTecnico) {
    c.y -= 4;
    paragrafo(c, "A IA apontou ERRO TÉCNICO: a OS não vai ao cliente sem correção ou justificativa ponto a ponto do consultor.", 9.5, { negrito: true, cor: VERMELHO });
  }

  // Radar de riscos (BSH Flow v1.0, gestor 20/12/2026): o mesmo do topo da tela.
  const riscos = radarRiscos(k, d.parecer, d.limites, d.geradoEm, d.linhas);
  c.y -= 4;
  for (const r of riscos) {
    const forte = r.nivel === "alto" || r.nivel === "critico";
    paragrafo(c, `${r.titulo}: ${rotuloNivel(r).toUpperCase()} · ${r.principal}`, 9, { negrito: forte, cor: forte ? VERMELHO : CINZA });
  }
  const alt = cenariosDaOs(k, d.parecer?.alternativa).find((x) => x.id === "alternativa");
  if (alt) paragrafo(c, `Oportunidade (condicionada): ${alt.descricao.replace(/\.$/, "")}, por aproximadamente ${reais(alt.receita)} (atual ${reais(k.totais.total)}). ${alt.condicao}`, 9, { negrito: true });
  const dom = riscoDominante(riscos);
  if (dom) paragrafo(c, `Próxima ação: ${dom.acao} (${dom.responsavel})`, 9.5, { negrito: true });

  const secao = (nome: string, itens: string[] | undefined, cor?: ReturnType<typeof rgb>) => {
    if (!itens?.length) return;
    titulo(c, nome);
    lista(c, itens, cor);
  };
  const corrigir = oQueCorrigir(d.parecer, k);
  if (corrigir.length) {
    titulo(c, "O que corrigir");
    corrigir.forEach((x, i) => paragrafo(c, `${i + 1}. ${x}`, 9.5, { cor: d.parecer?.erroTecnico ? VERMELHO : undefined }));
  }

  if (o.garantia) {
    titulo(c, o.garantiaFabricante ? "Garantia de fabricante" : "Garantia");
    paragrafo(c, "Zere no Bling as peças que a garantia cobre e a mão de obra. Peça que a garantia não cobre continua cobrada. Em garantia não há logística, Hunter nem lucratividade.", 9.5, { negrito: true });
    tabela(c,
      [{ t: "ITEM", w: 190 }, { t: "CÓDIGO", w: 120 }, { t: "QTD", w: 30, dir: true }, { t: "LANÇADO", w: 70, dir: true }, { t: "SITUAÇÃO", w: LARG - 410 }],
      [
        ...k.pecas.map((p) => ({ cel: [p.nome, `${p.codigo}${p.codigoAtual ? ` > ${p.codigoAtual}` : ""}${p.cadastrada ? "" : " (sem cadastro)"}`, String(p.quantidade).replace(".", ","), reais(p.cobrado), coberto(p.unitario) ? "zerada (coberta)" : "zerar se a garantia cobre"] })),
        ...k.servicos.map((s) => ({ cel: [s.nome, "", "", reais(s.valor), coberto(s.valor) ? "zerada (coberta)" : "zerar a mão de obra"] })),
      ]);
  } else {
    titulo(c, "Logística de peças");
    const mk = k.pecas.some((p) => p.makita);
    const cols = mk
      ? [{ t: "CÓDIGO", w: 78 }, { t: "DESCRIÇÃO", w: 132 }, { t: "QTD", w: 26, dir: true }, { t: "LOJA", w: 34, dir: true }, { t: "MAKITA", w: 40, dir: true }, { t: "FORNECEDORES LOCAIS", w: 125 }, { t: "BUSCAR EM", w: LARG - 435 }]
      : [{ t: "CÓDIGO", w: 78 }, { t: "DESCRIÇÃO", w: 150 }, { t: "QTD", w: 26, dir: true }, { t: "LOJA", w: 40, dir: true }, { t: "FORNECEDORES LOCAIS", w: 150 }, { t: "BUSCAR EM", w: LARG - 444 }];
    tabela(c, cols, k.pecas.map((p) => {
      const on = ondeComprar(p);
      const cel = [
        `${p.codigo}${p.codigoAtual ? ` (atual ${p.codigoAtual}: ${p.saldoAtual ?? "?"})` : ""}`, p.nome, String(p.quantidade).replace(".", ","),
        p.saldo == null ? "s/ cad." : String(p.saldo),
        ...(mk ? [p.makita ? String(p.makita.saldo ?? "sem") : "—"] : []),
        on.fonte === "loja" ? "—" : textoFornecedores(p), on.texto,
      ];
      return { cel, vermelho: on.fonte === "cotar" };
    }));
    paragrafo(c, "Ordem: Loja (estoque do Bling) > Makita (saldo de segunda) > fornecedor local (preço de compra no cadastro do Bling, sem data). Bosch e Makita diretas ficam só de referência.", 7.5, { cor: CINZA });

    const hunter = hunterPorPeca(k);
    if (hunter.length) {
      titulo(c, "Hunter (máquinas iguais paradas na loja)");
      lista(c, hunter.map((h) => `${h.peca} (${h.codigo}): ${h.doadoras.slice(0, 4).map((x) => `OS ${x.numero}${x.tensao ? ` ${x.tensao}` : ""}, ${x.situacao}${x.dias != null ? `, parada há ${x.dias} dias` : ""}`).join("; ")}`));
      paragrafo(c, "Só sugestão para o consultor e o PCP: o técnico confere a peça na máquina parada.", 7.5, { cor: CINZA });
    }

    const g = lucratividadeGeral(k);
    titulo(c, "Lucratividade da OS inteira");
    const linhasG: [string, (x: Coluna) => string][] = [
      ["Total da OS", (x) => reais(x.total)],
      ["Custo das peças", (x) => reais(x.custo)],
      ["Lucro bruto", (x) => `${reais(x.lucro)} (${pctTxt(x.margem)})`],
      [t.pixPercentual ? `No Pix (${t.pixPercentual}%)` : "No Pix (desconto da OS)", (x) => `paga ${reais(x.pix)}, lucro ${reais(x.pixLucro)}`],
    ];
    tabela(c,
      g.muda ? [{ t: "", w: 180 }, { t: "COMO ESTÁ", w: (LARG - 180) / 2, dir: true }, { t: "COM O PREÇO CERTO", w: (LARG - 180) / 2, dir: true }] : [{ t: "", w: 180 }, { t: "COMO ESTÁ", w: LARG - 180, dir: true }],
      linhasG.map(([r, f], i) => ({ negrito: i === 2, cel: g.muda ? [r, f(g.comoEsta), f(g.comPrecoCerto)] : [r, f(g.comoEsta)] })));
    linhaValor(c, "Serviço (mão de obra, sem custo medido)", reais(t.servicos));
    linhaValor(c, "Máquina nova igual (Bling)", k.maquinaNova ? `${reais(k.maquinaNova.preco)}${k.maquinaNova.saldo != null ? ` (${k.maquinaNova.saldo > 0 ? `estoque ${k.maquinaNova.saldo}` : "sem estoque"})` : ""}` : "não achei no Bling");
    if (k.historico) {
      const h = k.historico;
      linhaValor(c, `Aprovação histórica ${h.modelo} (24 meses)`, `${h.aprovacao}% (${h.aprovadas} de ${h.aprovadas + h.recusadas})${h.faixaDaOs ? ` · ${h.faixaDaOs.rotulo}: ${h.faixaDaOs.aprovacao}% de ${h.faixaDaOs.n}` : ""}`);
    }

    titulo(c, "Lucratividade por item");
    tabela(c,
      [{ t: "PEÇA", w: 118 }, { t: "CÓDIGO", w: 66 }, { t: "QTD", w: 24, dir: true }, { t: "COBRADO", w: 56, dir: true }, { t: "PREÇO CERTO", w: 58, dir: true }, { t: "CUSTO", w: 52, dir: true }, { t: "CUSTO DE", w: 62 }, { t: "LUCRO", w: 50, dir: true }, { t: "%", w: LARG - 486, dir: true }],
      [
        ...k.pecas.map((p) => {
          const pc = precoCerto(p);
          return {
            vermelho: (() => { const a = avaliarPrecoPeca(p, k.totais.total); return !!a.problema && !a.pequena; })(),
            cel: [p.nome, p.codigo, String(p.quantidade).replace(".", ","), reais(p.cobrado), pc == null ? "—" : reais(pc * p.quantidade),
              p.custo == null ? "sem custo" : reais(p.custo), fonteCusto(p), p.lucro == null ? "—" : reais(p.lucro), pctTxt(p.margem)],
          };
        }),
        { negrito: true, cel: ["Total das peças", "", "", reais(t.cobradoPecas), "", reais(t.custoPecas), "", reais(t.lucroPecas), pctTxt(t.margemPecas)] },
      ]);
    paragrafo(c, `Preço certo = sugerido pela planilha Makita (custo × 2,2), senão o preço do cadastro do Bling. Custo = planilha Makita quando a peça está nela; senão, fornecedor padrão no cadastro do Bling (pode estar desatualizado). Linha em vermelho = abaixo do custo, peça Makita abaixo do preço da planilha ou compra local com margem abaixo de ${REGRA_PRECO_PADRAO.margemLocal}% (peça pequena não fica vermelha).`, 7.5, { cor: CINZA });
  }

  if (d.parecer || k.alertas.length) titulo(c, "Observações da IA");
  secao("Sugestões ao consultor", d.parecer?.sugestoes);
  secao("Confirmar com o técnico", d.parecer?.confirmar);
  secao("O que confere", d.parecer?.confere);
  secao("Alertas do cálculo fixo (sem IA)", k.alertas);

  const j = d.justificativa;
  if (j?.itens.length) {
    titulo(c, "Justificativa do consultor e avaliação da IA");
    const quando = new Date(j.em).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    const fim = j.resultado === "aceita" ? "a IA aceitou todas: o consultor pode liberar" : j.resultado === "sem_ia" ? "a IA não conseguiu avaliar: só o gestor libera" : "a IA não aceitou todas: só o gestor libera";
    paragrafo(c, `Justificado por ${j.por.nome.split(" ")[0]} em ${quando} (Manaus) · ${fim}.`, 8.5, { cor: CINZA });
    j.itens.forEach((it, i) => {
      c.y -= 3;
      paragrafo(c, `${i + 1}. ${it.ponto}`, 9.5, { negrito: true });
      paragrafo(c, `Justificativa: ${it.resposta}`, 9.5, { recuo: 12 });
      const ia = it.procede == null ? "IA não avaliou" : `IA: ${it.procede ? "procede" : "não procede"}${it.comentario ? `: ${it.comentario}` : ""}`;
      paragrafo(c, ia, 9.5, { recuo: 12, cor: it.procede === false ? VERMELHO : it.procede ? VERDE_PDF : CINZA });
    });
  }

  c.y -= 8;
  paragrafo(c, `Fontes: OS e cadastros do Bling (só leitura), vista explodida da biblioteca, tabela de/para, histórico de OS e máquinas paradas do Sistema de OS. Nenhum dado pessoal do cliente foi enviado à IA.${d.modeloIA ? ` IA: ${d.modeloIA}.` : ""} Documento interno: mostra custo e margem, não enviar ao cliente.`, 7.5, { cor: CINZA });

  c.paginas.forEach((p, i) => {
    p.drawText(textoPdf(`${c.rodape} · pág. ${i + 1} de ${c.paginas.length}`), { x: M, y: M - 14, size: 7.5, font: c.f, color: CINZA });
  });
  return doc.save();
}
