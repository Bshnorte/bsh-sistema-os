// Regras da Lista de compra do PCP (gestor, 24 e 25/12/2026, tela aprovada 00:40): para quem pedir
// preço, texto do pedido, leitura da resposta, melhor preço e o que passa para o próximo lote.
// Só contas: sem banco e sem tela. Uso nos testes: node --experimental-strip-types testes/compras.mts

import { diaDe, limite, quando, tempoMontar, type Calendario, type Os, type RegrasOficina } from "./oficina.ts";

/** Ordem de consulta por marca, em níveis: o próximo nível só entra se o anterior não tiver. */
export const ORDEM_FORNECEDORES: Record<string, string[][]> = {
  Bosch: [["TV Lar", "Xavier"], ["ABA", "Gama"]],
  Makita: [["Makita"], ["Gama"], ["ATD"], ["Santos"]],
  DeWalt: [["Xavier", "Gama"]],
};
export const niveis = (marca: string): string[][] =>
  ORDEM_FORNECEDORES[Object.keys(ORDEM_FORNECEDORES).find((m) => m.toLowerCase() === marca.trim().toLowerCase()) ?? ""] ?? [["Gama"]];
export const PRAZOS = ["2 horas", "24 horas", "3 dias", "12 dias"];
/** Reposição de estoque (IA + PCP) até 10% do valor das peças das OS. */
export const LIMITE_ESTOQUE = 0.1;

export type Cotacao = {
  fornecedor: string; marcado: boolean; escolhido: boolean; qtdPedida: number | null; enviado: boolean; respondido: boolean;
  naoTem: boolean; preco: number | null; qtdTem: number | null; prazo: string | null; enviadoEm?: string | null;
  /** A resposta anterior deste fornecedor neste lote, quando ele mudou de preço ou de ideia. */
  antes?: { naoTem: boolean; preco: number | null } | null;
};
export type ItemCompra = {
  id: number; os: number | null; n: string | null; chave: string; codigo: string; nome: string; marca: string; qtd: number; usado: string | null;
  situacao: "cotando" | "marcus" | "comprada" | "chegou" | "passou" | "tirada";
  fornecedor: string | null; preco: number | null; prazo: string | null; hunterOs: number | null; hunterN: string | null; clienteAceitou: boolean; origem: "pcp" | "ia"; decididoEm?: string | null;
};
/** Uma linha da lista: a mesma peça de várias OS é comprada junta. */
export type Linha = { grupo: string; codigo: string; original: string; nome: string; marca: string; estoque: boolean; qtd: number; itens: ItemCompra[]; cotacoes: Cotacao[] };

const chaveDe = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const grupoDoItem = (i: Pick<ItemCompra, "os" | "codigo" | "usado">) => `${i.os == null ? "E:" : ""}${chaveDe(i.usado || i.codigo)}`;
export function montarLinhas(itens: ItemCompra[], cotacoes: ReadonlyMap<string, Cotacao[]>): Linha[] {
  const m = new Map<string, Linha>();
  for (const i of itens) {
    const g = grupoDoItem(i);
    const l = m.get(g) ?? { grupo: g, codigo: i.usado || i.codigo, original: i.codigo, nome: i.nome, marca: i.marca, estoque: i.os == null, qtd: 0, itens: [], cotacoes: cotacoes.get(g) ?? [] };
    l.qtd += i.qtd;
    l.itens.push(i);
    m.set(g, l);
  }
  return [...m.values()].sort((a, b) => Number(a.estoque) - Number(b.estoque));
}

export type Regra = { os: ReadonlyMap<number, Pick<Os, "n" | "saida" | "porte">>; cal: Calendario; agora: number; regras: RegrasOficina };

/** Minutos até chegar. Sem prazo escrito = não se sabe. */
export function minutosDoPrazo(prazo: string | null | undefined): number | null {
  const m = String(prazo ?? "").match(/(\d+)\s*(h|d)/i);
  return m ? Number(m[1]) * (m[2].toLowerCase() === "h" ? 60 : 1440) : /hoje|na hora|imediat/i.test(String(prazo ?? "")) ? 60 : null;
}
/** Números das OS que não ficam prontas no prazo com esta entrega. */
export function chegaTarde(l: Pick<Linha, "itens">, prazo: string | null, r: Regra): string[] {
  const min = minutosDoPrazo(prazo);
  if (min == null) return [];
  return l.itens.flatMap((i) => {
    const o = i.os == null ? null : r.os.get(i.os);
    const lim = o ? limite(o, r.cal) : null;
    return o && lim != null && r.agora + min + tempoMontar(o.porte, r.regras) > lim ? [o.n] : [];
  });
}

export const respostas = (l: Linha) => l.cotacoes.filter((c) => c.marcado && c.respondido && !c.naoTem && c.preco != null);
/** Só tem parte da quantidade pedida. */
export const soTem = (l: Linha, c: Cotacao) => (c.qtdTem != null && c.qtdTem < l.qtd ? c.qtdTem : null);
/** Menor preço que chega a tempo e tem tudo; o toque do Henrique vale mais. Internet só se escolhida. */
export function melhor(l: Linha, r: Regra): Cotacao | null {
  const v = respostas(l);
  return v.find((c) => c.escolhido) ?? [...v].sort((a, b) =>
    chegaTarde(l, a.prazo, r).length - chegaTarde(l, b.prazo, r).length
    || Number(soTem(l, a) != null) - Number(soTem(l, b) != null) || a.preco! - b.preco!)[0] ?? null;
}
/** Pode ir para a aprovação? Internet espera o cliente aceitar o novo prazo. */
export function pronta(l: Linha, r: Regra): boolean {
  if (l.itens.every((i) => i.hunterOs)) return true;
  const c = melhor(l, r);
  return Boolean(c) && (c!.fornecedor !== "Internet" || l.itens.every((i) => i.os == null || i.clienteAceitou));
}
/** Todos os fornecedores da marca já disseram que não têm. */
export const ninguemTem = (l: Linha) =>
  niveis(l.marca).flat().every((f) => l.cotacoes.some((c) => c.fornecedor === f && c.naoTem)) && !respostas(l).length;
/** Ninguém do nível atual tem: os próximos a consultar. */
export function proximoNivel(l: Linha): string[] {
  const marcados = l.cotacoes.filter((c) => c.marcado);
  if (!marcados.length || marcados.some((c) => !c.naoTem)) return [];
  return niveis(l.marca).find((g) => g.some((f) => !l.cotacoes.some((c) => c.fornecedor === f && (c.marcado || c.respondido))))
    ?.filter((f) => !l.cotacoes.some((c) => c.fornecedor === f && c.respondido)) ?? [];
}
/** Marcação inicial: 1º nível; Makita que precisa ficar pronta hoje ou amanhã já pede na Gama também. */
export function marcarInicial(l: Pick<Linha, "marca" | "itens">, r: Regra): string[] {
  const n = niveis(l.marca);
  const apertada = l.itens.some((i) => {
    const o = i.os == null ? null : r.os.get(i.os), lim = o ? limite(o, r.cal) : null;
    return lim != null && diaDe(lim) <= diaDe(r.agora) + 1;
  });
  return apertada && n[0].length === 1 && n[1] ? [...n[0], ...n[1]] : n[0];
}

export const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const valorDaLinha = (l: Linha, r: Regra): number => l.itens.reduce((s, i) => s + (i.hunterOs ? 0 : (melhor(l, r)?.preco ?? 0) * i.qtd), 0);

/** Pedido de preço para mandar: simples, só código e quantidade, chamando pelo nome. A saudação vai só no
 *  primeiro pedido do dia a cada fornecedor (gestor, 26/12/2026). No portal da Makita: só código e quantidade. */
export function textoPedido(fornecedor: string, itens: { codigo: string; qtd: number }[], { contato, primeiro, hora = new Date(Date.now() - 4 * 3600000).getUTCHours() }: { contato?: string | null; primeiro: boolean; hora?: number }): string {
  if (fornecedor === "Makita") return itens.map((i) => `${i.codigo}\t${i.qtd}`).join("\n");
  const nome = (contato ?? "").trim().split(" ")[0], oi = primeiro ? `${hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite"}! ` : "";
  return [`${oi}${nome ? `${nome}, preciso` : "Preciso"} das peças abaixo:`, ...itens.map((i) => `${i.codigo}, ${String(i.qtd).replace(".", ",")} un.`)].join("\n");
}

export type Retorno = { naoTem: boolean; preco: number | null; qtd: number | null; prazo: string | null };
const numero = (t: string): number | null => {
  const n = parseFloat(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return n > 0 ? n : null;
};
/** Lê a resposta colada do fornecedor, sem IA. O Henrique confere antes de salvar. */
export function lerRetorno(texto: string, codigos: string[]): Map<string, Retorno> {
  const saida = new Map<string, Retorno>();
  // Acha o código mesmo escrito com ou sem traço, ponto ou espaço.
  const achados = codigos.flatMap((c) => {
    const m = new RegExp(`(?<![A-Z0-9])${[...chaveDe(c)].join("[\\s.\\-/]*")}(?![A-Z0-9])`, "i").exec(texto);
    return m && chaveDe(c) ? [{ c, de: m.index, ate: m.index + m[0].length }] : [];
  }).sort((a, b) => a.de - b.de);
  achados.forEach(({ c, ate }, i) => {
    const t = texto.slice(ate, achados[i + 1]?.de);
    const prazo = t.match(/(\d+)\s*(horas?|hs?\b|dias?)/i);
    const semPrazo = t.replace(/(\d+)\s*(horas?|hs?\b|dias?)/gi, " ");
    if (/n[ãa]o\s+(t[eê]|h[áa]|possu|trabalh)|sem estoque|em falta|esgotad|zerad/i.test(t)) { saida.set(c, { naoTem: true, preco: null, qtd: null, prazo: null }); return; }
    const preco = semPrazo.match(/R\$\s*([\d.]+(?:,\d{1,2})?)/i) ?? semPrazo.match(/(\d[\d.]*,\d{2})/);
    const qtd = semPrazo.match(/(?:tenho|temos|tem|s[óo])\s+(\d+)(?![\d,.]*\d)/i);
    saida.set(c, {
      naoTem: false, preco: preco ? numero(preco[1].replace(/\.$/, "")) : null, qtd: qtd ? Number(qtd[1]) : null,
      prazo: prazo ? `${prazo[1]} ${/^d/i.test(prazo[2]) ? "dias" : "horas"}` : /hoje|pronta entrega|na hora/i.test(t) ? "2 horas" : null,
    });
  });
  return saida;
}

/** Peças a repor: baratas e que saem bastante. */
export type Giro = { codigo: string; nome: string; marca: string; saiu: number; saldo: number | null; custo: number | null };
export function sugerirEstoque(giro: Giro[], max = 6): (Giro & { qtd: number })[] {
  return giro
    .filter((g) => g.saldo != null && g.custo != null && g.custo > 0 && g.custo <= 60 && g.saiu >= 3 && g.saldo < g.saiu / 2)
    .sort((a, b) => Math.max(0, a.saldo!) / a.saiu - Math.max(0, b.saldo!) / b.saiu || b.saiu - a.saiu)
    .slice(0, max)
    .map((g) => ({ ...g, qtd: Math.max(1, Math.ceil(g.saiu / 2 - Math.max(0, g.saldo!))) }));
}
export const passaDoLimite = (valorOs: number, valorEstoque: number) => valorEstoque > valorOs * LIMITE_ESTOQUE + 0.005;

export type Atende = { tudo: boolean; falta: string[]; vai: number; total: number };
/** Cada OS: esta compra resolve tudo o que falta? `falta` = o que continua faltando; `vai` de `total` = peças que ela passa a ter. */
export function atende(o: Pick<Os, "pecas">, naCompra: ReadonlySet<string>): Atende {
  const faltavam = o.pecas.filter((p) => p.sit !== "ok"), falta = faltavam.filter((p) => p.sit !== "comprada" && !naCompra.has(p.chave)).map((p) => p.codigo || p.nome);
  return { tudo: !falta.length, falta, vai: faltavam.length - falta.length, total: faltavam.length };
}
/** Fornecedor de cada linha: o escolhido na cotação ou, depois de liberada, o que ficou gravado. */
export const fornecedorDaLinha = (l: Linha, r: Regra, cotando: boolean): string | null =>
  l.itens.every((i) => i.hunterOs) ? "Hunter" : cotando ? (pronta(l, r) ? melhor(l, r)!.fornecedor : null) : l.itens[0].fornecedor;
/** O fornecedor tem menos do que o pedido. */
export function faltaQuantidade(l: Linha, fornecedor: string | null): number | null {
  const c = l.cotacoes.find((x) => x.fornecedor === fornecedor);
  return c ? soTem(l, c) : null;
}
/** Peças que esta compra resolve por completo, por OS. Se o fornecedor só tem parte, a peça não conta como resolvida. */
export function resolvidas(linhas: Linha[], r: Regra, cotando: boolean): Map<number, Set<string>> {
  const m = new Map<number, Set<string>>();
  for (const l of linhas) {
    const f = fornecedorDaLinha(l, r, cotando);
    if (!f || faltaQuantidade(l, f) != null) continue;
    for (const i of l.itens) if (i.os != null) m.set(i.os, (m.get(i.os) ?? new Set()).add(i.chave));
  }
  return m;
}
export type RespostaGuardada = { grupo: string; fornecedor: string; naoTem: boolean; preco: number | null };
/** De todas as respostas (da mais nova para a mais velha), a última diferente da que vale agora. */
export function respostaAnterior(l: RespostaGuardada[], grupo: string, fornecedor: string): { naoTem: boolean; preco: number | null } | null {
  const dele = l.filter((x) => x.grupo === grupo && x.fornecedor === fornecedor), agora = dele[0];
  const a = agora && dele.find((x) => x.naoTem !== agora.naoTem || x.preco !== agora.preco);
  return a ? { naoTem: a.naoTem, preco: a.preco } : null;
}
export type PecaVendida = { chave: string; qtd: number; venda: number; custo: number | null };
/**
 * Margem SÓ das peças (gestor, 26/12/2026): venda das peças na OS, já com os descontos, contra o custo do Bling (antes)
 * e contra o preço desta compra (depois; o que não é desta compra segue no custo do Bling). A mão de obra fica de fora.
 * null = falta a venda ou o custo de alguma peça.
 */
export function margemDasPecas(pecas: PecaVendida[], compra: { chave: string; qtd: number; preco: number }[]): { antes: number; depois: number } | null {
  let venda = 0, antes = 0, depois = 0;
  const m = new Map<string, PecaVendida>();
  for (const p of pecas) { const ja = m.get(p.chave); m.set(p.chave, ja ? { ...ja, qtd: ja.qtd + p.qtd, venda: (ja.venda * ja.qtd + p.venda * p.qtd) / (ja.qtd + p.qtd) } : p); }
  for (const p of m.values()) {
    const minhas = compra.filter((c) => c.chave === p.chave), qtd = minhas.reduce((s, c) => s + c.qtd, 0), pago = minhas.reduce((s, c) => s + c.qtd * c.preco, 0), resto = Math.max(0, p.qtd - qtd);
    if (p.custo == null && (!qtd || resto > 0)) return null;
    venda += p.venda * p.qtd;
    antes += (p.custo ?? pago / qtd) * p.qtd;
    depois += pago + resto * (p.custo ?? 0);
  }
  const pct = (custo: number) => Math.round((1 - custo / venda) * 100);
  return venda > 0 ? { antes: pct(antes), depois: pct(depois) } : null;
}
export type PecaComprada = { fornecedor: string; codigo: string; nome: string; qtd: number; valor: number; os: string; soTem: number | null };
/** Junta a compra por fornecedor, a mesma peça numa linha só; o de maior valor primeiro e o Hunter no fim. */
export function porFornecedor(pecas: PecaComprada[]): { fornecedor: string; total: number; pecas: PecaComprada[] }[] {
  const m = new Map<string, Map<string, PecaComprada>>();
  for (const p of pecas) {
    const f = m.get(p.fornecedor) ?? new Map<string, PecaComprada>(), ja = f.get(p.codigo);
    f.set(p.codigo, ja ? { ...ja, qtd: ja.qtd + p.qtd, valor: ja.valor + p.valor, os: [...new Set([...ja.os.split(", "), ...p.os.split(", ")])].join(", ") } : p);
    m.set(p.fornecedor, f);
  }
  return [...m].map(([fornecedor, f]) => ({ fornecedor, pecas: [...f.values()], total: [...f.values()].reduce((s, p) => s + p.valor, 0) }))
    .sort((a, b) => Number(a.fornecedor === "Hunter") - Number(b.fornecedor === "Hunter") || b.total - a.total);
}
export const chegadaPrevista = (prazo: string | null, agora: number): string => {
  const m = minutosDoPrazo(prazo);
  return m == null ? "sem hora prevista" : `chega ${quando(agora + m, agora)}`;
};
