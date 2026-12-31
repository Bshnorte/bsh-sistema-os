// Central de Fechamento Comercial, etapa 1 (gestor, 27/12/2026: "este é um desenvolvimento P0, temos que
// programar tudo"). Só regras, sem banco e sem tela: em que pé a OS está para o vendedor, a recusa
// definitiva com a responsabilidade pela máquina, a estadia e os textos para copiar.
// Uso nos testes: node --experimental-strip-types testes/fechamento.mts
import { diaBr, liberadaParaNegociar, somarDias } from "./painel-filtros.ts";
import { linhaLiberado, linhaTaxaPaga, lojaAberta, valorEstadia, type Estadia } from "./painel.ts";
import { MOTIVOS } from "./painel-contatos.ts";

// ───────────────────────── Em que pé a OS está ─────────────────────────
export type Momento = "negociar" | "aguarda" | "producao" | "pronta" | "recusada" | "outra";
type Situada = { chave: string; situacao: string };

/**
 * Negociar = Liberado para negociação ou Aguardando aprovação (o robô muda para esta depois de mandar o orçamento).
 * Aguarda = a oficina ou o consultor ainda não liberou: não se aprova nem se fala valor ao cliente.
 */
export function momentoDa(o: Situada): Momento {
  switch (o.chave) {
    case "aguardando_aprovacao": return "negociar";
    case "orcada": return liberadaParaNegociar(o.situacao) ? "negociar" : "aguarda";
    case "em_aberto": return "aguarda";
    case "aprovada": case "em_andamento": case "aguardando_peca": case "aguardando_componentes": return "producao";
    case "servico_concluido": return "pronta";
    case "nao_aprovada": case "montar": case "remontado": case "inviavel": return "recusada";
  }
  return "outra";
}
/** O que o vendedor precisa saber da outra máquina do cliente, em poucas palavras. */
export function resumoDaOutra(o: Situada): string {
  const m = momentoDa(o);
  if (m === "negociar") return "Pode negociar";
  if (m === "aguarda") return o.chave === "em_aberto" ? "Ainda sem orçamento" : /consultor/i.test(o.situacao) ? "Com o consultor" : "Em orçamento";
  if (m === "producao") return "Em conserto";
  if (m === "pronta") return "Pronta, falta retirar";
  if (m === "recusada") return "Recusada, ainda na loja";
  return o.situacao;
}
const ORDEM: Momento[] = ["negociar", "pronta", "aguarda", "producao", "recusada", "outra"];
/** Outras máquinas do mesmo cliente que estão na loja, primeiro as que pedem ação. Cliente não ligado: nenhuma. */
export function outrasDoCliente<T extends Situada & { bling_id: number; cliente_id: string | null }>(lista: T[], o: T): T[] {
  if (!o.cliente_id) return [];
  return lista.filter((x) => x.cliente_id === o.cliente_id && x.bling_id !== o.bling_id)
    .sort((a, b) => ORDEM.indexOf(momentoDa(a)) - ORDEM.indexOf(momentoDa(b)) || a.bling_id - b.bling_id);
}

// ───────────────────────── Aprovação ─────────────────────────
export const PAGAMENTOS_APROVACAO = ["Na retirada", "Pix agora", "Cartão", "Dinheiro agora", "Faturado"];
/** A forma de pagamento vai na observação do contato: um registro só, o mesmo do Painel. */
export const obsDaAprovacao = (pagamento: string, obs: string): string => [`Paga: ${pagamento}`, obs.trim()].filter(Boolean).join(". ");
export const passosDaAprovacao = (dia: string): string[] => ["Mudar a situação para Aprovada", `Colocar a Data prevista: ${dataLonga(dia)}`];
export const mensagemAprovacao = (o: { numero: string; maquina: string; dia: string; hoje: string }): string =>
  `Conserto aprovado! OS ${o.numero}, ${o.maquina}. Previsão de retirada: ${diaBr(o.dia, o.hoje)}. Avisamos assim que estiver pronta.`;

// ───────────────────────── Recusa definitiva ─────────────────────────
/** Entrega de moto da máquina recusada, somada à taxa de análise (gestor, 27/12/2026: "manter os 30"). */
export const VALOR_MOTOBOY = 30;
export const DESTINOS = {
  busca: { titulo: "Cliente busca", explica: "Remontar e combinar o dia" },
  motoboy: { titulo: "Motoboy leva", explica: `Mais R$ ${VALOR_MOTOBOY},00 e o dia da entrega` },
  fica: { titulo: "Deixa com a BSH", explica: "Não remonta; você decide se isenta a taxa" },
} as const;
export type Destino = keyof typeof DESTINOS;
export type FormaPagamento = "pix" | "dinheiro" | "depois";
export const MAX_DETALHE = 300;

export type PedidoRecusa = { motivo: string; detalhe?: string | null; destino: string; dia?: string | null; isentar?: boolean; porqueIsentou?: string | null; pagamento?: string | null };
export type Recusa = {
  motivo: string; detalhe: string | null; destino: Destino; dia: string | null; isenta: boolean; porqueIsentou: string | null;
  /** Taxa que o cliente paga (0 quando isenta ou já paga). */ taxa: number; motoboy: number; pagamento: FormaPagamento | null;
};
const limpo = (t: unknown) => String(t ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_DETALHE) || null;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Confere a recusa. `taxa`: o que ainda se deve da taxa de análise. Vale no servidor; a tela usa a mesma. */
export function conferirRecusa(p: PedidoRecusa, taxa: number, hoje: string, feriados: ReadonlySet<string>): { ok: true; recusa: Recusa } | { ok: false; erro: string } {
  const erro = (t: string) => ({ ok: false as const, erro: t });
  if (!MOTIVOS.includes(p.motivo)) return erro("Escolha o motivo.");
  const detalhe = limpo(p.detalhe);
  if (p.motivo === "Outro" && !detalhe) return erro("Escreva o motivo.");
  if (!Object.hasOwn(DESTINOS, p.destino)) return erro("Escolha o que acontece com a máquina.");
  const destino = p.destino as Destino;
  let dia: string | null = null;
  if (destino !== "fica") {
    dia = String(p.dia ?? "");
    if (!DIA.test(dia) || Number.isNaN(Date.parse(`${dia}T12:00:00Z`)) || somarDias(dia, 0) !== dia) return erro("Escolha o dia. Sem data a máquina não é remontada.");
    if (dia <= hoje) return erro("Escolha um dia depois de hoje.");
    if (dia > somarDias(hoje, 180)) return erro("Esse dia está longe demais. Confira o ano.");
    if (!lojaAberta(dia, feriados)) return erro("A loja não abre nesse dia. Escolha outro.");
  }
  const devida = Math.max(0, taxa), isenta = Boolean(p.isentar) && devida > 0;
  const porqueIsentou = isenta ? limpo(p.porqueIsentou) : null;
  if (isenta && !porqueIsentou) return erro("Escreva por que a taxa foi isenta.");
  const cobrada = isenta ? 0 : devida, motoboy = destino === "motoboy" ? VALOR_MOTOBOY : 0;
  let pagamento: FormaPagamento | null = null;
  if (cobrada + motoboy > 0) {
    if (!["pix", "dinheiro", "depois"].includes(String(p.pagamento))) return erro("Escolha como o cliente paga.");
    pagamento = p.pagamento as FormaPagamento;
  }
  return { ok: true, recusa: { motivo: p.motivo, detalhe, destino, dia, isenta, porqueIsentou, taxa: cobrada, motoboy, pagamento } };
}

/** Nome do "paga depois" em cada destino: tem de ficar escrito quando se recebe só na entrega. */
export const rotuloDepois = (d: string): string => (d === "motoboy" ? "Na entrega" : d === "fica" ? "Fica a receber" : "Na retirada");

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
const dataLonga = (d: string) => d.split("-").reverse().join("/");

/**
 * O que ainda se faz à mão no Bling: situação, data prevista e a linha das observações internas.
 * As linhas da taxa são as mesmas da agenda da oficina, que o sistema já sabe ler. Texto livre não vai:
 * um "sem taxa" escrito no motivo confundiria essa leitura.
 */
export function passosDaRecusa(r: Recusa, quem: string, hoje: string): { situacao: string; data: string | null; linhas: string[] } {
  const em = dataLonga(hoje), nome = quem.trim().split(/\s+/)[0].toUpperCase();
  const linhas = [`RECUSA DEFINITIVA em ${em} por ${nome}. ${r.destino === "fica" ? "CLIENTE DEIXOU A MAQUINA NA BSH" : r.destino === "motoboy" ? "MOTOBOY DEVOLVE A MAQUINA" : "CLIENTE BUSCA A MAQUINA"}`];
  if (r.isenta) linhas.push(`TAXA DISPENSADA por ${nome} em ${em}`);
  else if (r.taxa > 0 && r.pagamento !== "depois") linhas.push(linhaTaxaPaga(r.pagamento as "pix" | "dinheiro", quem, em));
  else if (r.taxa > 0 && r.destino === "busca") linhas.push(linhaLiberado(quem, em, true));
  else if (r.taxa > 0 && r.destino === "motoboy") linhas.push(`${linhaLiberado(quem, em, false)}, RECEBER NA ENTREGA`);
  if (r.motoboy) linhas.push(`MOTOBOY ${reais(r.motoboy)}: ${r.pagamento === "depois" ? "RECEBER NA ENTREGA" : r.pagamento === "pix" ? "RECEBIDO NO PIX" : "RECEBIDO EM DINHEIRO"}`);
  return { situacao: r.destino === "fica" ? "Não aprovada" : "Montar equipamento", data: r.dia ? dataLonga(r.dia) : null, linhas };
}

/** Mensagem ao cliente, para o vendedor copiar. Nada é enviado pelo sistema nesta etapa. */
export function mensagemRecusa(r: Recusa, o: { numero: string; maquina: string; hoje: string; estadia: Estadia; semEstadia: boolean }): string {
  const l = [`Olá! Registramos que o conserto não foi aprovado. OS ${o.numero}, ${o.maquina}.`];
  const depois = r.pagamento === "depois";
  if (r.destino === "fica") {
    l.push("Conforme combinado, a máquina fica com a BSH Norte.");
    if (r.isenta) l.push("A taxa de análise foi dispensada.");
    else if (r.taxa > 0) l.push(depois ? `Taxa de análise a pagar: ${reais(r.taxa)}.` : `Taxa de análise de ${reais(r.taxa)} recebida.`);
    l.push("Responda OK para confirmar que deixa a máquina conosco.");
    return l.join("\n");
  }
  const dia = diaBr(r.dia!, o.hoje);
  l.push(r.destino === "motoboy" ? `Vamos remontar a máquina e entregar ${dia}, por motoboy.` : `Vamos remontar a máquina, e ela pode ser retirada ${dia}.`);
  const partes = [r.taxa > 0 ? `taxa de análise ${reais(r.taxa)}` : "", r.motoboy ? `motoboy ${reais(r.motoboy)}` : ""].filter(Boolean);
  if (r.isenta) l.push("A taxa de análise foi dispensada.");
  if (partes.length) {
    const total = partes.length > 1 ? `, total ${reais(r.taxa + r.motoboy)}` : "", texto = partes.join(" e ");
    l.push(`${texto[0].toUpperCase()}${texto.slice(1)}${total}. ${depois ? `Pagamento ${r.destino === "motoboy" ? "na entrega" : "na retirada"}.` : "Pagamento recebido."}`);
  }
  if (r.destino === "busca" && !o.semEstadia) l.push(`O prazo para retirar é de ${o.estadia.a_partir_do_dia - 1} dias depois dessa data. Passado o prazo, há estadia de ${reais(o.estadia.valor_dia)} por dia${r.taxa > 0 ? ", além da taxa" : ""}.`);
  return l.join("\n");
}

// ───────────────────────── Conta da máquina recusada ─────────────────────────
/** Taxa e motoboy que ainda se recebem. O combinado na recusa vale mais que o Bling, que pode não ter sido mudado ainda. */
export function combinadoAReceber(r: Pick<Recusa, "taxa" | "motoboy" | "pagamento"> | null, taxaNoBling: number | null): number {
  if (!r) return taxaNoBling ?? 0;
  return r.pagamento === "depois" ? Math.min(r.taxa, taxaNoBling ?? r.taxa) + r.motoboy : 0;
}
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000);
export type ContaRecusada = {
  /** Estadia de hoje; null = não dá para contar (falta a data ou a máquina não está pronta). */
  estadia: number | null; dias: number; /** 1º dia que paga estadia. */ comeca: string | null; aviso: string;
};
/**
 * Estadia da recusada: 7 dias livres desde que ficou remontada, a mesma regra do serviço concluído (gestor, 31/12/2026).
 * Com dia combinado depois disso, conta dele, que é o prazo escrito na mensagem da recusa. Sem dia combinado e sem a
 * data certa da remontagem (`incerta`), não conta. Empresa da lista de exceção e máquina que fica com a BSH não pagam.
 */
export function contaDaRecusada(o: { destino: Destino | null; combinada: string | null; pronta: string | null; incerta?: boolean; semEstadia: boolean }, estadia: Estadia, hoje: string): ContaRecusada {
  const nada = (aviso: string, valor: number | null = null): ContaRecusada => ({ estadia: valor, dias: 0, comeca: null, aviso });
  if (o.destino === "fica") return nada("Fica com a BSH", 0);
  if (o.semEstadia) return nada("Empresa sem estadia", 0);
  if (!o.pronta) return nada(!o.combinada ? "Sem data combinada" : o.combinada < hoje ? "A data passou e falta remontar" : "Falta remontar");
  if (!o.combinada && o.incerta) return nada("Falta a data em que foi remontada");
  const base = !o.combinada || o.pronta > o.combinada ? o.pronta : o.combinada, comeca = somarDias(base, estadia.a_partir_do_dia);
  const dias = Math.max(0, diasEntre(base, hoje)), valor = valorEstadia(dias, estadia);
  return { estadia: valor, dias, comeca, aviso: valor > 0 ? `${dias} dias depois ${o.combinada ? "da data" : "de remontada"}` : `Estadia só a partir de ${diaBr(comeca, hoje)}` };
}
