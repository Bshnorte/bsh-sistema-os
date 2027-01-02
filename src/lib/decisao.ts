// Aprovação comercial na Central de Fechamento (gestor, 01/01/2027): as regras do "Serviço aprovado" e o que a fila
// escreve no Bling. Só contas e texto: sem banco e sem tela. Não mexe em peça, serviço, laudo nem estoque.
// Testes: npm run teste:fechamento
import type { DiaEntrega } from "./recomendacao-entrega.ts";
import { anotacaoDoBrinde, orcamentoMudou, valorCombinado, type Combinado } from "./desconto.ts";
import { canonicoDaOs, diferencas, lerDesconto, somaConfere, type Canonico, type OsDoBling } from "./orcamento-tecnico.ts";
import { lojaAberta } from "./painel.ts";
import { somarDias } from "./painel-filtros.ts";
import { cobranca } from "./pix.ts";

const cent = (v: number) => Math.round(v * 100) / 100, num = (v: unknown) => (Number.isFinite(Number(v ?? 0)) ? Number(v ?? 0) : 0);
const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
const dataLonga = (d: string) => d.split("-").reverse().join("/");
const primeiro = (nome: string) => nome.trim().split(/\s+/)[0].toUpperCase();

/** "escolhidas" = só as OS da lista (homologação). */
export type ConfigDecisao = { modo: "desligado" | "escolhidas" | "todas"; so_os: string[] };
export function lerConfigDecisao(v: unknown): ConfigDecisao {
  const c = (v && typeof v === "object" ? v : {}) as Partial<ConfigDecisao>;
  return { modo: c.modo === "escolhidas" || c.modo === "todas" ? c.modo : "desligado", so_os: Array.isArray(c.so_os) ? c.so_os.map((x) => String(x).trim()).filter(Boolean) : [] };
}
export const decisaoLigada = (c: ConfigDecisao, numero: string | number): boolean => c.modo === "todas" || (c.modo === "escolhidas" && c.so_os.includes(String(numero)));

// ───────────── o que impede de aprovar ─────────────

/** Estado do orçamento técnico, quando a OS passou por ele. */
export type OrcDaOs = { estado: string; envio: string; pendentes: { texto: string; resolvida?: unknown }[] } | null;
/** Pendência técnica ou cadastral: com qualquer uma, a aprovação não é registrada. `os` é a OS recém-lida do Bling. */
export function pendenciasParaAprovar(os: OsDoBling, orc: OrcDaOs): string[] {
  const b: string[] = [], nome = (i: NonNullable<OsDoBling["pecas"]>[number]) => String(i.produto?.nome || i.nome || i.descricao || i.produto?.codigo || i.codigo || "peça sem nome").trim();
  if (orc) {
    if (orc.estado === "rascunho") b.push("O técnico ainda não concluiu o orçamento.");
    else if (orc.envio === "fila") b.push("O orçamento do técnico ainda não foi confirmado no Bling.");
    else if (orc.envio === "divergente") b.push("O orçamento do técnico e o Bling estão diferentes.");
    const abertas = orc.pendentes.filter((p) => !p.resolvida);
    if (abertas.length) b.push(`Falta resolver: ${abertas.map((p) => p.texto).join("; ")}.`);
  }
  if (!num((os.contato as { id?: number } | undefined)?.id)) b.push("A OS está sem cliente no Bling.");
  if (!(os.servicos ?? []).length) b.push("A OS está sem serviço.");
  const semPreco = (os.pecas ?? []).filter((p) => !(num(p.valorUnitario) > 0)).map(nome);
  if (semPreco.length) b.push(`Peça sem preço: ${semPreco.join(", ")}.`);
  const semQtd = (os.pecas ?? []).filter((p) => !(num(p.quantidade) > 0)).map(nome);
  if (semQtd.length) b.push(`Peça sem quantidade: ${semQtd.join(", ")}.`);
  if (!(num(os.total) > 0)) b.push("A OS está sem valor no Bling.");
  else if (!somaConfere(os)) b.push("A soma das peças e do serviço não bate com o total da OS no Bling.");
  return b;
}

// ───────────── o valor e o dinheiro ─────────────

/** O valor cheio (itens, sem o desconto da OS) e o desconto que está no Bling. */
export function valoresDaOs(os: OsDoBling): { cheio: number; desconto: number; total: number } {
  const d = lerDesconto(os.desconto), total = cent(num(os.total));
  const cheio = cent(d.unidade === "PERCENTUAL" ? (os.pecas ?? []).reduce((s, p) => s + cent(num(p.valorUnitario) * num(p.quantidade)), 0) + (os.servicos ?? []).reduce((s, x) => s + cent(num(x.valorUnitario) * (num(x.horas ?? x.quantidade) || 1)), 0) : total + d.valor);
  return { cheio, desconto: cent(cheio - total), total };
}
export type OpcaoValor = { id: "bling" | "combinado" | "pix" | "cheio"; valor: number; desconto: number; titulo: string; brinde: string | null };
/** Por quanto dá para fechar: o que está no Bling, o combinado que vale e o valor cheio. Repetidos somem. */
export function opcoesDeValor(v: { cheio: number; desconto: number; total: number }, c: Combinado | null): OpcaoValor[] {
  const l: OpcaoValor[] = [], vale = c && !orcamentoMudou(c, v.cheio) ? c : null;
  const por = (o: OpcaoValor) => { if (o.valor > 0 && !l.some((x) => Math.abs(x.valor - o.valor) < 0.01 && x.brinde === o.brinde)) l.push(o); };
  if (vale) por({ id: "combinado", valor: valorCombinado(vale), desconto: cent(v.cheio - valorCombinado(vale)), titulo: vale.brinde ? `Com o brinde: ${vale.brinde}` : "Com o desconto combinado", brinde: vale.brinde });
  por({ id: "bling", valor: v.total, desconto: v.desconto, titulo: v.desconto > 0 ? "Com o desconto do Bling" : "Valor do orçamento", brinde: null });
  // Sem desconto nenhum na OS, o Pix na hora tem os 5% de sempre: a mesma conta do botão Cobrar por Pix.
  const pix = vale || v.desconto > 0 ? null : cobranca({ total: v.total, desconto: 0, pago: 0, combinado: null });
  if (pix) por({ id: "pix", valor: pix.valor, desconto: cent(v.cheio - pix.valor), titulo: "Pago agora no Pix", brinde: null });
  por({ id: "cheio", valor: v.cheio, desconto: 0, titulo: "Valor cheio", brinde: null });
  return l;
}

export const CONDICOES = ["Na retirada", "Pix", "Cartão", "Dinheiro", "Faturado", "Parte agora, parte na retirada"];
export type PedidoAprovacao = {
  /** Impressão do orçamento que a pessoa viu: se mudou, para. */ impressao: string;
  opcao: string; condicao: string; /** Dinheiro que entrou agora, conferido por quem registra. */ recebido: number; receberEm?: string | null; dia: string; obs?: string | null;
  /** Como a oficina estava para este dia quando a pessoa confirmou. */ visto?: DiaEntrega["estado"] | null;
};
export type Aprovacao = { valor: number; desconto: number; cheio: number; brinde: string | null; condicao: string; jaPago: number; recebido: number; aReceber: number; receberEm: string | null; dia: string; obs: string | null };
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const diaExiste = (d: string) => DIA.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && somarDias(d, 0) === d;

/** Confere a aprovação. Vale no servidor, com os valores lidos do Bling na hora; a tela usa a mesma para avisar antes. */
export function conferirAprovacao(p: PedidoAprovacao, opcoes: OpcaoValor[], jaPago: number, hoje: string, feriados: ReadonlySet<string>): { ok: true; a: Aprovacao } | { ok: false; erro: string } {
  const erro = (t: string) => ({ ok: false as const, erro: t });
  const o = opcoes.find((x) => x.id === p.opcao);
  if (!o) return erro("O valor mudou no Bling. Feche e abra de novo.");
  if (!CONDICOES.includes(p.condicao)) return erro("Escolha como o cliente paga.");
  const recebido = cent(Number(p.recebido)), resta = cent(Math.max(0, o.valor - jaPago));
  if (!Number.isFinite(recebido) || recebido < 0) return erro("Confira o valor recebido.");
  if (recebido > resta + 0.005) return erro(`O recebido passa do que falta pagar (${reais(resta)}).`);
  if (recebido > 0 && ["Na retirada", "Faturado"].includes(p.condicao)) return erro(`Se já entrou dinheiro, a condição não é "${p.condicao}". Escolha a forma em que ele pagou.`);
  if (o.id === "pix" && (p.condicao !== "Pix" || recebido < resta - 0.005)) return erro("O valor do Pix só vale com o pagamento inteiro recebido no Pix. Sem isso, escolha o outro valor.");
  const aReceber = cent(resta - recebido), dia = String(p.dia ?? "");
  if (!diaExiste(dia)) return erro("Escolha o dia da entrega.");
  if (dia <= hoje) return erro("Escolha um dia depois de hoje.");
  if (dia > somarDias(hoje, 180)) return erro("Esse dia está longe demais. Confira o ano.");
  if (!lojaAberta(dia, feriados)) return erro("A loja não abre nesse dia. Escolha outro.");
  let receberEm: string | null = null;
  if (aReceber > 0) {
    receberEm = p.receberEm || (p.condicao === "Faturado" ? "" : dia);
    if (!diaExiste(receberEm)) return erro("Escolha o dia em que o dinheiro entra.");
    if (receberEm < hoje || receberEm > somarDias(hoje, 365)) return erro("Confira o dia em que o dinheiro entra.");
  }
  const obs = String(p.obs ?? "").trim().replace(/\s+/g, " ").slice(0, 300) || null;
  return { ok: true, a: { valor: o.valor, desconto: o.desconto, cheio: cent(o.valor + o.desconto), brinde: o.brinde, condicao: p.condicao, jaPago: cent(Math.min(jaPago, o.valor)), recebido, aReceber, receberEm, dia, obs } };
}

/** O orçamento como tem de ficar no Bling: só o desconto da OS e o total mudam. */
export function alvoDaAprovacao(base: Canonico, v: { desconto: number; total: number }, a: Pick<Aprovacao, "valor" | "desconto">): Canonico {
  return Math.abs(v.total - a.valor) < 0.01 ? base : { ...base, desconto: a.desconto > 0 ? `${a.desconto.toFixed(2)} REAL` : "0", total: a.valor.toFixed(2) };
}
/** Campos do PUT que levam o valor fechado. Vazio = o Bling já está com ele. */
export function camposDoValor(os: OsDoBling, alvo: Canonico): Record<string, unknown> {
  const agora = canonicoDaOs(os);
  if (agora.total === alvo.total && agora.desconto === alvo.desconto) return {};
  return { desconto: { valor: Number(alvo.desconto.split(" ")[0]), unidade: "REAL" }, total: Number(alvo.total) };
}

// ───────────── observações internas ─────────────

const PREFIXO = "BSHFLOW | ", LINHA_APROVADO = /^BSHFLOW \| APROVADO\b/;
/**
 * As linhas da aprovação. "PG R$" é o jeito da loja de anotar dinheiro recebido, e o sistema já abate; o que ainda vai
 * entrar nunca usa essa marca. Sem as palavras que o robô do Make lê.
 */
export function linhasDaAprovacao(a: Aprovacao, quem: string, hoje: string): string[] {
  const em = dataLonga(hoje), nome = primeiro(quem);
  return [
    `${PREFIXO}APROVADO em ${em} por ${nome}: ${reais(a.valor)}, retirada ${dataLonga(a.dia)}, ${a.condicao.toLowerCase()}${a.aReceber > 0 ? `, falta receber ${reais(a.aReceber)} em ${dataLonga(a.receberEm!)}` : ""}`,
    ...(a.recebido > 0 ? [`PG ${reais(a.recebido)} em ${em} (${a.condicao.startsWith("Parte") ? "parte" : a.condicao.toLowerCase()}), anotado por ${nome}`] : []),
    ...(a.brinde ? [anotacaoDoBrinde(a.brinde)] : []),
  ];
}
/** Acrescenta o que falta e troca só a linha "APROVADO" do sistema. O que as pessoas escreveram fica. */
export function comLinhas(obs: string, linhas: string[]): string {
  let t = obs;
  for (const nova of linhas) {
    const l = t.split(/\r?\n/);
    if (l.some((x) => x.trim() === nova)) continue;
    const i = LINHA_APROVADO.test(nova) ? l.findIndex((x) => LINHA_APROVADO.test(x.trim())) : -1;
    t = i >= 0 ? l.map((x, n) => (n === i ? nova : x)).join("\n") : t.trim() ? `${t.replace(/\s+$/, "")}\n${nova}` : nova;
  }
  return t;
}

// ───────────── passo a passo no Bling ─────────────

export type Alvo = { /** null = a decisão não muda valores (recusa). */ base: Canonico | null; canonico: Canonico | null; destino: number; /** De onde a OS pode sair. */ origens: number[]; /** Já passou do destino: PCP ou oficina andaram. */ adiante: number[] };
export type PassoDecisao = "gravar" | "situacao" | "pronto" | "divergente";
/** Decide olhando só para a OS relida: depois de uma queda, o que já entrou não é enviado de novo. */
export function passoDaDecisao(a: Alvo & { agora: Canonico; obsCertas: boolean; dataCerta: boolean; situacao: number }): PassoDecisao {
  const naOrigem = a.origens.includes(a.situacao), chegou = a.situacao === a.destino || a.adiante.includes(a.situacao);
  if (!naOrigem && !chegou) return "divergente";
  const certo = !a.canonico || !diferencas(a.canonico, a.agora).length;
  if (!certo && a.base && diferencas(a.base, a.agora).length) return "divergente";
  if (!certo || !a.obsCertas || !a.dataCerta) return "gravar";
  return chegou ? "pronto" : "situacao";
}
