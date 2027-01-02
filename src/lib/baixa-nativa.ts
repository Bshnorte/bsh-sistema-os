// Regras puras de "Entregar à oficina" com a baixa nativa da OS no Bling (gestor, 01/01/2027). O robô da loja
// clica em "Lançar estoque"; aqui se decide se pode pedir e se a baixa aconteceu. A situação da OS não prova nada.

import type { PecaEstoque } from "./estoque-os.ts";
import { chaveCodigo } from "./makita.ts";
import { numero, type Peca, type RegrasOficina } from "./oficina.ts";

/** Desligado até o gestor ligar. "teste" só vale para os números escritos em `bling_so_os`: lista vazia = nenhuma. */
export const baixaNativa = (r: RegrasOficina, n: string): boolean =>
  r.bling_baixa_nativa === "todas" || (r.bling_baixa_nativa === "teste" && r.bling_so_os.includes(n));

export type Estado = "autorizar" | "pendente" | "pegou" | "clicando" | "conferir" | "ver" | "confirmada" | "recusada" | "incerta" | "divergente" | "cancelada";
export type Tipo = "baixa" | "estorno";
export type Item = PecaEstoque & { antes?: number | null; depois?: number | null };
/** Alguém ou o robô ainda precisa fazer alguma coisa. */
export const ABERTOS: Estado[] = ["autorizar", "pendente", "pegou", "clicando", "conferir", "ver", "incerta", "divergente"];
/** O robô está trabalhando nisto agora: a tela se atualiza sozinha. */
export const ANDANDO: Estado[] = ["pendente", "pegou", "clicando", "conferir", "ver"];

/** Uma peça da sacola, com o que interessa para saber se ela pode sair pelo lançamento nativo. */
export type NaSacola = Pick<Peca, "codigo" | "nome" | "qtd" | "tem" | "usado" | "origem"> & {
  /** Comprada: alguma parte ainda sem entrada no Bling. */
  semEntrada?: boolean;
};
const nomeDe = (p: { codigo: string; nome: string }) => p.codigo || p.nome || "peça sem nome";

/**
 * O "Lançar estoque" do Bling baixa a lista INTEIRA da OS, ou nada. Devolve o que impede, peça por peça; vazio = pode.
 * Entrega parcial, Hunter e peça sem entrada ficam de fora daqui até o gestor decidir o tratamento delas.
 */
export function impedimentos(sacola: NaSacola[], semCadastro: string[], pecas: PecaEstoque[], saldo: ReadonlyMap<number, number>): string[] {
  const l: string[] = [];
  for (const p of sacola) {
    if (p.tem < p.qtd) l.push(`${nomeDe(p)}: ${p.tem > 0 ? `só ${numero(p.tem)} de ${numero(p.qtd)} na sacola` : "não está na sacola"}`);
    if (p.origem?.startsWith("Hunter")) l.push(`${nomeDe(p)}: veio do Hunter e nunca entrou no estoque`);
    else if (p.semEntrada) l.push(`${nomeDe(p)}: comprada, ainda sem entrada no Bling`);
    if (p.usado && chaveCodigo(p.usado) !== chaveCodigo(p.codigo)) l.push(`${nomeDe(p)}: na sacola está a ${p.usado}, e o Bling baixaria a outra`);
  }
  for (const c of semCadastro) l.push(`${c}: está na OS sem o cadastro do produto`);
  for (const p of pecas) if ((saldo.get(p.produto) ?? 0) < p.qtd) l.push(textoSaldo(p, saldo.get(p.produto) ?? 0));
  return l;
}
export const textoSaldo = (p: PecaEstoque, saldo: number): string => `${nomeDe(p)}: a OS pede ${numero(p.qtd)} e o saldo no Bling é ${numero(saldo)}`;

const igual = (a: number, b: number) => Math.abs(a - b) < 0.0005;
export type Veredito = { estado: "confirmada" | "recusada" | "divergente"; motivo: string };
/**
 * A baixa (ou o estorno) aconteceu? Só vale com as duas provas: o marcador "Estoque lançado" da OS e o saldo de
 * cada peça. Nenhuma das duas mudou = não aconteceu. Qualquer mistura = uma pessoa confere, e nada se repete.
 */
export function julgar(tipo: Tipo, itens: Item[], marcador: boolean | null, recado = ""): Veredito {
  const sinal = tipo === "baixa" ? -1 : 1, aconteceu = tipo === "baixa";
  const bate = itens.filter((i) => i.antes != null && i.depois != null && igual(i.depois, i.antes + sinal * i.qtd));
  const parado = itens.filter((i) => i.antes != null && i.depois != null && igual(i.depois, i.antes));
  if (marcador === aconteceu && bate.length === itens.length) return { estado: "confirmada", motivo: "" };
  if (marcador === !aconteceu && parado.length === itens.length) return { estado: "recusada", motivo: recado || (aconteceu ? "O Bling não lançou o estoque." : "O Bling não estornou o estoque.") };
  const marca = marcador == null ? "não consegui ver o marcador de estoque da OS" : marcador ? "a OS está marcada como \"Estoque lançado\"" : "a OS não está marcada como \"Estoque lançado\"";
  const fora = itens.filter((i) => !bate.includes(i)).map((i) => `${nomeDe(i)}: era ${i.antes == null ? "?" : numero(i.antes)}, está ${i.depois == null ? "?" : numero(i.depois)}, devia estar ${i.antes == null ? "?" : numero(i.antes + sinal * i.qtd)}`);
  return { estado: "divergente", motivo: `No Bling, ${marca}. ${fora.length ? `Saldo que não bate: ${fora.join("; ")}.` : "Os saldos batem."}${recado ? ` O Bling disse: ${recado}` : ""}`.slice(0, 900) };
}

/** O que a tela diz de cada pedido. */
export function textoEstado(tipo: Tipo, e: Estado): string {
  const o = tipo === "baixa" ? "baixa" : "devolução";
  return {
    autorizar: "Esperando o gestor autorizar a devolução", pendente: `Na fila do robô para a ${o}`, pegou: "O robô está abrindo a OS no Bling", clicando: `O robô está pedindo a ${o} no Bling`,
    conferir: "Conferindo os saldos no Bling", ver: "O robô está olhando a OS no Bling", confirmada: `${tipo === "baixa" ? "Baixa" : "Devolução"} conferida`,
    recusada: `O Bling não fez a ${o}`, incerta: `Não sei se a ${o} aconteceu`, divergente: `A ${o} não bate`, cancelada: "Pedido cancelado",
  }[e];
}

/** De quanto em quanto tempo o robô pergunta: 10 s com a loja aberta, 1 min fora dela. `m` = minuto de Manaus. */
export const ritmo = (dia: number, m: number): number => (dia >= 1 && dia <= 6 && m >= 7 * 60 + 30 && m <= 18 * 60 + 30 ? 10 : 60);
/** Sem sinal há mais tempo que isto, o robô está fora do ar. */
export const SINAL_MS = 180_000;
