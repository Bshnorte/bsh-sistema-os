// Retirada de máquinas no Painel de OS (especificação "Retirada e entrega" v1.0 do gestor, fase 2, 31/12/2026).
// Regras puras: quem pode sair, quanto está em aberto. O papel está em retirada-papel.ts. Testes: testes/retirada.mts
import { minutosComerciais } from "./horario-comercial.ts";
import { lerPagamento, situacaoDoPainel, taxaNoBling, valorEstadia, type Estadia } from "./painel.ts";

export type ProntaParaSair = "servico_concluido" | "remontado";
/** Só as duas situações do Bling em que a máquina pode sair, pelo nome de lá: a marca de manutenção inviável não muda isso. */
export function prontaParaSair(situacao: string | null | undefined): ProntaParaSair | null {
  const { chave } = situacaoDoPainel(situacao);
  return chave === "servico_concluido" || chave === "remontado" ? chave : null;
}

/** `valor` null = não dá para afirmar: sai "CONFERIR VALOR", com o motivo só na tela. Com `linhas`, só a linha sem valor (a taxa de armazenagem) está em dúvida. */
export type Saldo = { valor: number | null; motivo: string; /** O que forma o valor, na ordem do papel. Vazio quando não há o que separar. */ linhas?: LinhaDoValor[] };
export type LinhaDoValor = { rotulo: string; /** null = a conferir. */ valor: number | null };
/** Nome da estadia no papel e no saldo (gestor, 31/12/2026). */
export const ARMAZENAGEM = "Taxa de armazenagem";
const conferir = (motivo: string): Saldo => ({ valor: null, motivo });
const cent = (v: number) => Math.round(v * 100) / 100;

export type ContaDaRetirada = {
  pronta: ProntaParaSair;
  /** Fábrica: quem paga o conserto é o fabricante. */ garantia: boolean;
  /** Total da OS que vale para as somas; null = peça marcadora ou sem total. */ valor: number | null;
  falta: number | null; pago: number; conferirPagamento: boolean;
  /** Observações internas. */ obs: string;
  /** Remontada: taxa de análise que falta. */ taxa: number | null;
  dias: number | null; /** `dias` pode ser mais do que o tempo real. */ estimado: boolean;
  /** Empresa da lista de exceção; null = não consegui ler a lista. */ semEstadia: boolean | null;
  /** O que foi combinado na recusa: taxa e motoboy que faltam, e a taxa de armazenagem (null = não dá para contar). undefined = não consegui ler. */
  recusa?: { combinado: number | null; /** Quanto do combinado é motoboy. */ motoboy: number; estadia: number | null };
  /** Soma dos serviços e das peças da OS, antes do desconto; sem ela, sai uma linha só. */
  itens?: { servicos: number; pecas: number };
  /** Valor combinado no Fechamento (desconto ou brinde); null = não há; undefined = não consegui ler. */
  combinado?: number | null;
};

/** Taxa de armazenagem pelo tempo desde que ficou pronta; null = passou do prazo e a data é só estimada. */
function estadiaDe(c: ContaDaRetirada, estadia: Estadia): number | null {
  if (c.semEstadia) return 0;
  if (c.dias == null) return null;
  const v = valorEstadia(c.dias, estadia);
  if (v === 0) return 0;
  return c.estimado || c.semEstadia == null ? null : v;
}

/** Linhas do papel, sem as zeradas. */
const separar = (l: [string, number][]): LinhaDoValor[] => l.map(([rotulo, v]) => ({ rotulo, valor: cent(v) })).filter((x) => x.valor !== 0);
/** Junta a taxa de armazenagem. Sem saber quanto é, o resto continua valendo e só ela fica a conferir. */
const comArmazenagem = (valor: number, l: [string, number][], e: number | null, motivo: string): Saldo => (e == null
  ? { valor: null, motivo, linhas: [...separar(l), { rotulo: ARMAZENAGEM, valor: null }] }
  : { valor: cent(valor + e), motivo: "", linhas: separar([...l, [ARMAZENAGEM, e]]) });
/** O que já se sabe do saldo. null = nada: "CONFERIR VALOR". */
export const conhecidoDe = (s: { valor: number | null; linhas?: LinhaDoValor[] | null }): number | null => s.valor ?? (s.linhas?.length ? cent(s.linhas.reduce((t, l) => t + (l.valor ?? 0), 0)) : null);
/** Serviço, peças e desconto só quando os itens explicam o total da OS; senão, o total numa linha. */
function linhasDaOs(valor: number, itens: ContaDaRetirada["itens"]): [string, number][] {
  const cheio = itens ? cent(itens.servicos + itens.pecas) : 0;
  if (!itens || cheio < valor - 0.009) return [["Serviço e peças", valor]];
  return [["Serviço", itens.servicos], ["Peças", itens.pecas], ["Desconto", valor - cheio]];
}

/** Quanto falta receber na saída: serviço (ou taxa de análise) menos o pago, mais a taxa de armazenagem. Na dúvida, nunca supõe zero. */
export function saldoDaRetirada(c: ContaDaRetirada, estadia: Estadia): Saldo {
  // "Taxa paga" escrita por extenso já responde: não é pagamento em dúvida.
  const taxaResolvida = c.pronta === "remontado" && c.taxa === 0 && taxaNoBling(c.obs);
  if (!taxaResolvida && (c.conferirPagamento || lerPagamento(c.obs).conferir)) return conferir("as observações falam em pagamento sem um valor claro");
  if (c.pronta === "remontado") {
    if (!c.recusa) return conferir("não consegui ler o que foi combinado na recusa");
    const taxa = c.recusa.combinado ?? c.taxa;
    if (taxa == null) return conferir("sem a taxa de análise");
    // Taxa zerada sem nada escrito: pode ser OS sem mão de obra lançada, e não taxa paga ou dispensada.
    if (taxa === 0 && c.recusa.combinado == null && c.pago <= 0 && !taxaNoBling(c.obs)) return conferir("sem mão de obra na OS para calcular a taxa de análise");
    // Dentro do prazo mesmo contando a mais, não há taxa de armazenagem.
    const e = c.semEstadia ? 0 : c.recusa.estadia ?? (c.dias != null && valorEstadia(c.dias, estadia) === 0 ? 0 : null);
    return comArmazenagem(taxa, c.recusa.combinado == null && taxa > 0 && c.pago > 0
      ? [["Taxa de análise", taxa + c.pago], ["Já pago", -c.pago]]
      : [["Taxa de análise", taxa - c.recusa.motoboy], ["Motoboy", c.recusa.motoboy]], e != null && e > 0 && c.semEstadia == null ? null : e, "falta a data certa em que foi remontada para contar a taxa de armazenagem");
  }
  const e = estadiaDe(c, estadia);
  if (c.garantia) return c.valor === 0 && e === 0 ? { valor: 0, motivo: "" } : conferir("garantia de fábrica: confira o que o cliente paga");
  if (c.valor == null || c.falta == null) return conferir("a OS está sem um total que valha");
  if (c.valor === 0) return conferir("a OS está com valor zero no Bling");
  if (c.combinado === undefined) return conferir("não consegui ler o desconto combinado");
  if (c.combinado != null && Math.abs(c.combinado - c.valor) > 0.05) return conferir("o desconto combinado ainda não está na OS do Bling");
  return comArmazenagem(c.falta, [...linhasDaOs(c.valor, c.itens), ["Já pago", c.falta - c.valor]], e, "falta a data certa da conclusão para contar a taxa de armazenagem");
}

/** Soma de várias máquinas; basta uma em dúvida para o total ficar em dúvida. */
export function somarSaldos(l: Saldo[]): { valor: number; duvidas: number } {
  return { valor: cent(l.reduce((s, x) => s + (conhecidoDe(x) ?? 0), 0)), duvidas: l.filter((x) => x.valor == null).length };
}
export const reaisDaRetirada = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
export const textoDoSaldo = (v: number | null) => (v == null ? "CONFERIR VALOR" : v === 0 ? "SEM SALDO EM ABERTO" : reaisDaRetirada(v));
export function textoDoTotal(l: Saldo[]): string {
  const { valor, duvidas } = somarSaldos(l);
  if (!duvidas) return valor === 0 ? "sem saldo em aberto" : `${reaisDaRetirada(valor)} em aberto`;
  return `${valor > 0 ? `${reaisDaRetirada(valor)} em aberto e ` : ""}${duvidas === 1 ? "1 valor" : `${duvidas} valores`} a conferir`;
}

/** Quantas máquinas saem de uma vez. */
export const MAX_LOTE = 20;
export const MAX_MOTIVO = 200;
/** Motivos de um toque para cancelar a retirada. */
export const MOTIVOS_CANCELAR = ["Pedi por engano", "Cliente não vai levar agora", "Máquina não encontrada", "Faltou acertar o valor"];

// ───────────────────────── Régua da retirada parada (fase 3, 02/01/2027) ─────────────────────────
/** Passou disto sem encerrar: vermelho no Painel. Minutos de relógio. */
export const ATRASO_MIN = 10;
/** Passou disto: Chavinha. Minutos de loja aberta, a regra dos prazos da Chavinha (gestor, 26/12/2026). */
export const URGENCIA_MIN = 120;
/** Até quando uma retirada ainda é acompanhada pela rotina e pela tela aberta. */
export const DIAS_DA_RETIRADA = 30;
const minutosDesde = (quando: string, agora: number) => Math.max(0, Math.floor((agora - Date.parse(quando)) / 60000));
export const atrasada = (quando: string, agora: number) => minutosDesde(quando, agora) >= ATRASO_MIN;
export const horaDeUrgencia = (quando: string, agora: number, feriados: ReadonlySet<string>) => minutosComerciais(Date.parse(quando), agora, feriados) >= URGENCIA_MIN;
/** "12 min", "2 h 10 min", "3 dias". */
export function tempoDaRetirada(quando: string, agora: number): string {
  const m = minutosDesde(quando, agora), h = Math.floor(m / 60), d = Math.floor(h / 24);
  return d ? `${d} ${d === 1 ? "dia" : "dias"}` : h ? `${h} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
}
/** Como se encerra enquanto não existe o botão Confirmar entrega (fase 4). */
export const COMO_ENCERRAR = "Se o cliente levou, passe a OS no Bling para Finalizada, ou Finalizada sem conserto se foi só remontada. Se não levou, cancele a retirada no Painel.";
/** Mensagem interna: uma por atendimento, com todas as máquinas paradas dele. */
export function textoDaUrgencia(l: { numero: string; maquina: string; cliente: string; atendente: string; pedida_em: string }[], agora: number): string {
  const d = new Date(l[0].pedida_em), z = { timeZone: "America/Manaus" } as const, curto = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trim()}…` : t);
  const hora = `${d.toLocaleDateString("pt-BR", { ...z, day: "2-digit", month: "2-digit" })} às ${d.toLocaleTimeString("pt-BR", { ...z, hour: "2-digit", minute: "2-digit" })}`;
  return `${l.length === 1 ? "Retirada" : `${l.length} retiradas`} sem encerrar há ${tempoDaRetirada(l[0].pedida_em, agora)}. Cliente: ${curto(l[0].cliente, 60)}. ${l.map((r) => `OS ${r.numero}, ${curto(r.maquina, 40)}`).slice(0, 10).join("; ")}${l.length > 10 ? `; e mais ${l.length - 10}` : ""}. `
    + `Pedida por ${l[0].atendente} em ${hora}. ${COMO_ENCERRAR}`;
}
