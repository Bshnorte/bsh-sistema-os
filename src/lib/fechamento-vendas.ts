// Vendas em andamento na Central de Fechamento (etapa 2). Só regras, sem banco e sem tela.
// Uso nos testes: node --experimental-strip-types testes/fechamento-vendas.mts
import { precoItem, totais, type ClienteCotacao, type ItemCotacao } from "./cotacao.ts";
import { lojaAberta } from "./painel.ts";
import { somarDias } from "./painel-filtros.ts";

export const SEGURA = ["Preço", "Prazo", "Vai pensar", "Concorrente"];
export const MOTIVOS_PERDA = ["Preço", "Prazo", "Comprou em outro lugar", "Desistiu", "Outro"];
export const MAX_ITENS = 80;

export type ContatoVenda = { id: number; segura: string | null; obs: string | null; volta: string; quem: string; quando: string };
export type Venda = {
  id: number; codigo: string; versao: number; cliente: ClienteCotacao | null; vendedor: number | null; itens: ItemCotacao[]; total: number;
  situacao: "aberta" | "fechada" | "perdida"; motivoPerda: string | null; detalhePerda: string | null; pedido: { id: number; numero: string } | null;
  por: string; quem: string; criada: string; atualizada: string; contatos: ContatoVenda[];
};
export type DadosVenda = { cliente: ClienteCotacao | null; vendedor: number | null; itens: ItemCotacao[] };

const texto = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
const numero = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Só o que a venda usa, com tipo conferido: o que vem da tela não entra como está no banco. */
export function limparItens(itens: unknown): ItemCotacao[] {
  if (!Array.isArray(itens)) return [];
  const vistos = new Set<string>();
  return itens.slice(0, MAX_ITENS).flatMap((x: Partial<ItemCotacao> | null) => {
    const chave = texto(x?.chave, 60), nome = texto(x?.nome, 200), q = Number(x?.quantidade);
    if (!x || !chave || !nome || vistos.has(chave) || !Number.isInteger(q) || q < 1 || q > 999) return [];
    vistos.add(chave);
    const negociado = numero(x.negociado);
    return [{
      chave, nome, codigo: texto(x.codigo, 60), codigoAntigo: x.codigoAntigo ? texto(x.codigoAntigo, 60) : null,
      marca: x.marca === "Makita" ? "Makita" : "Bosch", tipo: x.tipo === "Máquina" || x.tipo === "Acessório" ? x.tipo : "Peça",
      origem: texto(x.origem, 80), posicao: x.posicao ? texto(x.posicao, 20) : null, quantidade: q,
      precoBling: numero(x.precoBling), saldoBling: numero(x.saldoBling), custo: numero(x.custo),
      origemCusto: x.origemCusto === "makita" || x.origemCusto === "bling" || x.origemCusto === "site" ? x.origemCusto : null,
      saldoMakita: numero(x.saldoMakita), idBling: Number.isSafeInteger(x.idBling) ? x.idBling : null,
      ...(typeof x.localizacao === "string" ? { localizacao: texto(x.localizacao, 60) } : {}), negociado: negociado != null && negociado >= 0 ? negociado : null,
    } satisfies ItemCotacao];
  });
}
export function limparCliente(c: unknown): ClienteCotacao | null {
  const x = c as Partial<ClienteCotacao> | null, nome = texto(x?.nome, 120);
  return x && Number.isSafeInteger(x.blingId) && Number(x.blingId) > 0 && nome ? { blingId: Number(x.blingId), nome, celular: String(x.celular ?? "").replace(/\D/g, "").slice(0, 13) } : null;
}
export const limparDados = (d: Partial<DadosVenda> | null | undefined): DadosVenda => ({ cliente: limparCliente(d?.cliente), vendedor: Number.isSafeInteger(d?.vendedor) ? Number(d!.vendedor) : null, itens: limparItens(d?.itens) });

/** "Esmerilhadeira GWS 7 e mais 2". O item de maior valor dá o nome. */
export function resumoDaVenda(itens: ItemCotacao[]): string {
  if (!itens.length) return "Sem produtos ainda";
  const valor = (i: ItemCotacao) => (precoItem(i).valor ?? 0) * i.quantidade;
  const maior = itens.reduce((a, b) => (valor(b) > valor(a) ? b : a));
  return `${maior.nome}${itens.length > 1 ? ` e mais ${itens.length - 1}` : ""}`;
}
export const totalDaVenda = (itens: ItemCotacao[]): number => totais(itens).total;

const DIA = /^\d{4}-\d{2}-\d{2}$/;
export type PedidoRetorno = { segura?: string | null; dia: string; obs?: string | null };
/** Toda conversa deixa o dia da próxima: venda sem data se perde. */
export function conferirRetorno(p: PedidoRetorno | null | undefined, hoje: string, feriados: ReadonlySet<string>): { ok: true; segura: string | null; dia: string; obs: string | null } | { ok: false; erro: string } {
  const dia = String(p?.dia ?? "");
  if (!DIA.test(dia) || Number.isNaN(Date.parse(`${dia}T12:00:00Z`)) || somarDias(dia, 0) !== dia) return { ok: false, erro: "Escolha o dia de voltar a falar." };
  if (dia <= hoje) return { ok: false, erro: "Escolha um dia depois de hoje." };
  if (dia > somarDias(hoje, 180)) return { ok: false, erro: "Esse dia está longe demais. Confira o ano." };
  if (!lojaAberta(dia, feriados)) return { ok: false, erro: "A loja não abre nesse dia. Escolha outro." };
  return { ok: true, dia, segura: SEGURA.includes(String(p?.segura)) ? String(p!.segura) : null, obs: texto(p?.obs, 300) || null };
}
export function conferirPerda(motivo: unknown, detalhe: unknown): { ok: true; motivo: string; detalhe: string | null } | { ok: false; erro: string } {
  const m = String(motivo ?? ""), d = texto(detalhe, 300) || null;
  if (!MOTIVOS_PERDA.includes(m)) return { ok: false, erro: "Escolha o motivo." };
  return m === "Outro" && !d ? { ok: false, erro: "Escreva o motivo." } : { ok: true, motivo: m, detalhe: d };
}

/** Falar hoje: nova, ou com o dia combinado chegado. A de retorno mais atrasado vem antes; depois, a de maior valor. */
export function filasDeVendas<T extends Pick<Venda, "contatos" | "total" | "situacao">>(vendas: T[], hoje: string): { hoje: T[]; voltam: T[] } {
  const volta = (v: T) => v.contatos[0]?.volta ?? "", abertas = vendas.filter((v) => v.situacao === "aberta");
  return {
    hoje: abertas.filter((v) => volta(v) <= hoje).sort((a, b) => (volta(a) || "9").localeCompare(volta(b) || "9") || b.total - a.total),
    voltam: abertas.filter((v) => volta(v) > hoje).sort((a, b) => volta(a).localeCompare(volta(b)) || b.total - a.total),
  };
}

/** Preço, custo e saldo de agora; quantidade, tipo e preço combinado ficam como o vendedor deixou. */
export function atualizarItens(itens: ItemCotacao[], novos: ItemCotacao[]): ItemCotacao[] {
  const porChave = new Map(novos.map((n) => [n.chave, n])), porCodigo = new Map(novos.map((n) => [n.codigo, n]));
  return itens.map((i) => {
    const n = porChave.get(i.chave) ?? porCodigo.get(i.codigo);
    return n ? { ...i, precoBling: n.precoBling, saldoBling: n.saldoBling, custo: n.custo, origemCusto: n.origemCusto, saldoMakita: n.saldoMakita, idBling: n.idBling ?? i.idBling } : i;
  });
}
/** Dia em que a cotação nasceu, pelo código: a procura do pedido no Bling começa nele. */
export const diaDoCodigo = (codigo: string): string | null => { const m = codigo.match(/^COT-(\d{2})(\d{2})(\d{2})-/); return m ? `20${m[1]}-${m[2]}-${m[3]}` : null; };
