// Lista diária do comercial e resumo do gestor (gestor, 27/12/2026, "aprovar programação mínima", parte 1). Só regras:
// a lista é montada na hora com o que já está no Painel (OS, contatos, metas) e não fica guardada em lugar nenhum.
// Teste: npm run teste:lista-comercial
import { contatoVale, diaBr, ehAntiga, emEspera, filaDe, pesoDaOs, aReceber, type Datas, type OsFiltravel } from "./painel-filtros.ts";
import { faltaNoBling, RESPOSTAS, type Contato } from "./painel-contatos.ts";

export type OsLista = OsFiltravel & { valor: number | null; conferirPagamento: boolean };
/** 0 desligado; 1 o gestor confere e encaminha; 2 vai ao Neto com cópia ao gestor; 3 vai ao Neto, e ao gestor só o resumo e os impedimentos. */
export type Etapa = 0 | 1 | 2 | 3;
export const ETAPAS: Record<Etapa, string> = {
  1: "Eu confiro e encaminho", 2: "Vai direto ao Neto, com cópia para mim", 3: "Vai direto ao Neto; recebo só o resumo e os impedimentos", 0: "Desligada",
};
/** Sem escolha gravada vale a 1: nada chega ao Neto antes de o gestor decidir. */
export const lerEtapa = (v: unknown): Etapa => { const n = (v as { etapa?: unknown } | null)?.etapa; return n === 0 || n === 2 || n === 3 ? n : 1; };

export type Momento = "manha" | "lembrete" | "fechamento";
/** Minutos do dia, hora de Manaus: [começo, até quando ainda adianta mandar]. Sábado fecha às 12h e não tem lembrete. */
const HORARIOS: Record<Momento, [number, number]> = { manha: [450, 540], lembrete: [840, 900], fechamento: [1020, 1080] };
export function momentoDe(minuto: number, sabado: boolean): Momento | null {
  for (const [k, [de, ate]] of Object.entries(HORARIOS) as [Momento, [number, number]][]) {
    if (sabado && k === "lembrete") continue;
    const [a, b] = sabado && k === "fechamento" ? [720, 780] : [de, ate];
    if (minuto >= a && minuto < b) return k;
  }
  return null;
}

/** Assuntos na ordem da lista e quantos clientes de cada um entram. */
const ASSUNTOS: [string, string, number][] = [["ri", "COMBINAR DATA", 2], ["en", "ENVIAR ORÇAMENTO", 2], ["ap", "APROVAR", 3], ["pr", "RECEBER", 3], ["re", "RECUPERAR", 1]];
/** Orçamento pronto que ainda não foi enviado: não é conversa a registrar, some quando muda no Bling. */
const aEnviar = (o: OsFiltravel, hoje: string) => o.chave === "orcada" && (o.dias ?? 0) >= 1 && !ehAntiga(o, hoje);
export const assuntoDaLista = (o: OsFiltravel, d: Datas): string => (aEnviar(o, d.hoje) ? "en" : filaDe(o, d));
const valorNaLista = (o: OsLista, a: string) => (a === "re" || a === "en" ? o.valor ?? 0 : aReceber(o));
/** Valor alto assim costuma ser marcador de peça sem preço. */
const CONFERIR = 10000;

export type Item = { assunto: string; cliente: string; os: OsLista[]; valor: number; peso: number };
/** Os clientes que vêm primeiro, por assunto. Várias OS do mesmo cliente viram uma conversa só. */
export function prioridades(lista: OsLista[], d: Datas): Item[] {
  const m = new Map<string, Item>();
  for (const o of lista) {
    const a = assuntoDaLista(o, d), v = valorNaLista(o, a);
    if (!ASSUNTOS.some(([k]) => k === a) || v <= 0) continue;
    const sem = o.cliente === "Cliente não ligado" || o.cliente === "Cliente sem cadastro", k = `${a}|${sem ? o.numero : o.cliente}`;
    const i = m.get(k) ?? { assunto: a, cliente: sem ? "Cliente sem cadastro" : o.cliente, os: [], valor: 0, peso: 0 };
    i.os.push(o); i.valor += v; i.peso += pesoDaOs(o, v);
    m.set(k, i);
  }
  return ASSUNTOS.flatMap(([k, , max]) => [...m.values()].filter((i) => i.assunto === k).sort((a, b) => b.peso - a.peso).slice(0, max));
}

const reais = (v: number) => `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
const qtd = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const soma = <T>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + f(x), 0);
/** Limite da mensagem da Chavinha, com folga para o que vai na frente. */
const MAX = 930;

function linha(i: Item, hoje: string): string {
  const n = i.os.map((o) => o.numero), nome = i.cliente.replace(/\s*-?\s*[\d./-]{11,}\s*(-\s*\d+)*$/, "").slice(0, 34).trim();
  const partes = [`${nome}, ${n.length === 1 ? `OS ${n[0]}` : `${n.length} OS (${n.slice(0, 3).join(", ")}${n.length > 3 ? "…" : ""})`}, ${reais(i.valor)}`];
  if (i.assunto === "ri") { const data = i.os.map((o) => o.dataPrevista!).sort()[0]; partes.push(data < hoje ? `venceu ${diaBr(data, hoje)}` : data === hoje ? "é para hoje" : `para ${diaBr(data, hoje)}`); }
  if (i.os.some((o) => o.textoBusca.includes("lista de excecao"))) partes.push("por e-mail");
  if (i.os.some((o) => (o.valor ?? 0) >= CONFERIR)) partes.push("conferir valor");
  if (i.os.some((o) => o.conferirPagamento)) partes.push("ver se já pagou");
  return partes.join(", ");
}
function corpo(itens: Item[], hoje: string): string[] {
  const l: string[] = [];
  let n = 0;
  for (const [k, titulo] of ASSUNTOS) {
    const x = itens.filter((i) => i.assunto === k);
    if (x.length) l.push(`${titulo}:`, ...x.map((i) => `${++n}. ${linha(i, hoje)}`));
  }
  return l;
}
/** Cabe na mensagem: sai primeiro o de menor peso. */
function montar(antes: string[], itens: Item[], depois: string[], hoje: string): string {
  const l = [...itens];
  for (;;) {
    const t = [...antes, ...corpo(l, hoje), ...depois].join("\n");
    if (t.length <= MAX || !l.length) return t.slice(0, MAX);
    l.splice(l.indexOf(l.reduce((a, b) => (b.peso < a.peso ? b : a))), 1);
  }
}

export type Meta = { entradas: number; aprovacoes: number; valor: number };
export type Dia = { datas: Datas; lista: OsLista[]; contatos: Contato[]; /** Usuários do Neto. */ neto: ReadonlySet<string>; meta: Meta; hoje: Meta; mes: Meta; metaMes: Meta };
const naFila = (x: Dia) => x.lista.filter((o) => assuntoDaLista(o, x.datas));
const voltamHoje = (x: Dia) => x.lista.filter((o) => contatoVale(o)?.volta && !emEspera(o, x.datas.hoje) && filaDe(o, x.datas));

export function textoManha(x: Dia): string {
  const fila = naFila(x), itens = prioridades(x.lista, x.datas), voltam = voltamHoje(x), { hoje } = x.datas;
  if (!fila.length) return "Bom dia, Neto. Nenhuma OS esperando conversa agora. As novas aparecem no Painel de OS.";
  const antigos = voltam.filter((o) => contatoVale(o)!.volta! < hoje).length;
  return montar([`Bom dia, Neto. ${diaBr(hoje, hoje)}, por onde começar:`], itens, [
    ...(voltam.length ? [`Retornos de hoje: ${voltam.length}${antigos ? `, ${antigos} de dias anteriores` : ""}.`] : []),
    `Meta da loja hoje: ${qtd(x.meta.aprovacoes, "aprovação", "aprovações")}, ${reais(x.meta.valor)}, ${qtd(x.meta.entradas, "entrada", "entradas")}.`,
    `Fila inteira no Painel de OS: ${qtd(fila.length, "OS", "OS")}. Anote cada conversa em Registrar. Travou? Registrar, Preciso do gestor.`,
  ], hoje);
}
const doNeto = (x: Dia) => x.contatos.filter((c) => c.quando === x.datas.hoje && x.neto.has(c.por));
/** Ainda vale a pena lembrar? Sem prioridade aberta, não manda. */
export function textoLembrete(x: Dia): string | null {
  const itens = prioridades(x.lista, x.datas).filter((i) => i.assunto !== "re").sort((a, b) => b.peso - a.peso).slice(0, 4);
  if (!itens.length) return null;
  const n = doNeto(x).length;
  return montar([`Neto, até agora ${n ? qtd(n, "conversa registrada", "conversas registradas") : "nenhuma conversa registrada"}. Ainda em aberto:`], itens, ["Já falou? Anote em Registrar, no Painel de OS."], x.datas.hoje);
}
function porResultado(l: Contato[]): string {
  const m = new Map<string, number>();
  for (const c of l) m.set(c.resultado, (m.get(c.resultado) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${(RESPOSTAS[k]?.titulo ?? k).toLowerCase()} ${n}`).join(", ");
}
const conversas = (l: Contato[]) => (l.length ? `${qtd(l.length, "conversa registrada", "conversas registradas")} (${porResultado(l)})` : "nenhuma conversa registrada");
const aprovadas = (m: Meta) => `${qtd(m.aprovacoes, "aprovada", "aprovadas")}, ${reais(m.valor)}`;

export function textoFechamento(x: Dia): string {
  const bling = x.lista.filter((o) => faltaNoBling(o)), amanha = x.lista.filter((o) => contatoVale(o)?.volta === x.datas.proximo);
  return [
    `Fechamento de ${diaBr(x.datas.hoje, x.datas.hoje)}, Neto.`,
    `Hoje: ${conversas(doNeto(x))}. Na loja: ${aprovadas(x.hoje)}.`,
    `Fica para o próximo dia: ${naFila(x).length} OS na fila${amanha.length ? ` e ${qtd(amanha.length, "retorno marcado", "retornos marcados")}` : ""}.`,
    ...(bling.length ? [`Falta mudar no Bling: ${bling.slice(0, 10).map((o) => o.numero).join(", ")}${bling.length > 10 ? ` e mais ${bling.length - 10}` : ""}.`] : []),
  ].join("\n").slice(0, MAX);
}

/** Pedidos de ajuda que ainda valem, com o motivo escrito. */
export function impedimentos(x: Dia): string[] {
  const ultimo = new Map<number, Contato>();
  for (const c of x.contatos) if (!ultimo.has(c.bling_id)) ultimo.set(c.bling_id, c);
  return x.lista.filter((o) => contatoVale(o)?.resultado === "gestor").map((o) => `OS ${o.numero}: ${(ultimo.get(o.bling_id)?.obs ?? "").slice(0, 90)}`);
}
export function textoResumo(x: Dia): string {
  const { hoje } = x.datas, fila = naFila(x), prontas = x.lista.filter((o) => o.chave === "servico_concluido" && aReceber(o) > 0);
  const vencidas = x.lista.filter((o) => filaDe({ ...o, contato: null }, x.datas) === "ri" && o.dataPrevista! < hoje), conferir = x.lista.filter((o) => o.conferirPagamento).length;
  const imp = impedimentos(x);
  const l = [
    `Resumo de ${diaBr(hoje, hoje)}.`,
    `CAIXA: hoje ${aprovadas(x.hoje)}. No mês, ${reais(x.mes.valor)} de ${reais(x.metaMes.valor)}. Prontas a receber: ${prontas.length} OS, ${reais(soma(prontas, aReceber))}.`,
    `COMERCIAL: Neto, ${conversas(doNeto(x))}. Na fila: ${fila.length} OS.`,
    `DEMANDA: ${qtd(x.hoje.entradas, "máquina entrou", "máquinas entraram")} hoje. No mês, ${x.mes.entradas} de ${x.metaMes.entradas}.`,
    `OFICINA: ${vencidas.length} OS com data vencida e máquina não pronta, ${reais(soma(vencidas, aReceber))}.`,
    `FINANCEIRO: ${conferir} OS com pagamento a conferir.`,
    imp.length ? `PRECISAM DE VOCÊ (${imp.length}):` : "Nenhum pedido de ajuda em aberto.",
  ];
  for (const [i, t] of imp.entries()) {
    if ([...l, t].join("\n").length > MAX - 30) { l.push(`E mais ${imp.length - i} no Painel de OS.`); break; }
    l.push(t);
  }
  return l.join("\n").slice(0, MAX);
}
