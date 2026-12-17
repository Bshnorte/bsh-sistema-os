// Consultas prontas da Gerência (assistente, pedaço 1; desenho v0.1 aprovado pelo gestor em 17/12/2026).
// Só contas, sem banco e sem tela, para testar. A IA (pedaço 2) NÃO calcula: ela só escolhe
// uma destas consultas e escreve a resposta com o resultado. Tudo aqui sai do mesmo cálculo
// do Painel (carregarPainel) ou do cálculo fixo da OS (calcularOs).
// Uso nos testes: node --experimental-strip-types testes/consultas-gerencia.mts

import { semAcento, valorEstadia, type Estadia, type Faixa, type GrupoOp } from "./painel.ts";

/** OS aberta como o Painel calcula (subconjunto de OsPainel). */
export type OsConsulta = {
  bling_id: number;
  numero: string;
  data: string | null;
  cliente: string;
  pessoa?: "fisica" | "juridica" | null;
  maquina: string;
  situacao: string;
  chave: string;
  grupo: GrupoOp;
  dias: number | null;
  uteis: boolean;
  estimado: boolean;
  faixa: Faixa;
  valor: number | null;
  falta: number | null;
  vendedor: number | null;
  acao: string;
};

export type Coluna = { chave: string; rotulo: string; tipo?: "os" | "reais" | "numero" | "texto" };
export type Linha = Record<string, string | number | null>;
/** Resultado de toda consulta: o mesmo formato que a IA vai receber no pedaço 2. */
export type Resultado = {
  titulo: string;
  /** Frase fixa com os números principais (sem IA). */
  resumo: string;
  colunas: Coluna[];
  linhas: Linha[];
  /** De onde veio: base, filtro e o que ficou de fora. */
  fonte: string;
  vazio?: string;
};

export type Parametro = "dias" | "texto" | "os";
export type Consulta = { chave: string; nome: string; exemplo: string; parametros: Parametro[] };

/** As 10 consultas do desenho v0.1 (lucro por período fica com a Central Gerencial). */
export const CONSULTAS: Consulta[] = [
  { chave: "paradas", nome: "OS paradas", exemplo: "quais OS estão paradas há mais de 5 dias?", parametros: ["dias"] },
  { chave: "os", nome: "Situação de uma OS", exemplo: "como está a 95018?", parametros: ["os"] },
  { chave: "meta", nome: "Meta e ritmo do mês", exemplo: "quanto falta para a meta?", parametros: [] },
  { chave: "dinheiro", nome: "Dinheiro por estação", exemplo: "quanto está preso em peças?", parametros: [] },
  { chave: "atrasadas", nome: "Passaram do prazo", exemplo: "o que passou do prazo hoje?", parametros: [] },
  { chave: "pessoa", nome: "Fila de uma pessoa", exemplo: "o que está com a Patricia?", parametros: ["texto"] },
  { chave: "cliente", nome: "OS de um cliente", exemplo: "o que a Bertolini tem aqui?", parametros: ["texto"] },
  { chave: "prontas", nome: "Prontas e não retiradas", exemplo: "quem não veio buscar?", parametros: [] },
  { chave: "pecas", nome: "Peças de uma OS", exemplo: "temos todas as peças da 95024?", parametros: ["os"] },
  { chave: "lucro", nome: "Lucro de uma OS", exemplo: "qual o lucro da 95036?", parametros: ["os"] },
];
export const consulta = (chave: string) => CONSULTAS.find((c) => c.chave === chave) ?? null;

/** Alertas de prazo valem só para OS entradas a partir desta data (gestor, 17/12/2026). As antigas = inventário. */
export const ALERTAS_DESDE = "2026-12-14";
export const ehAntiga = (o: Pick<OsConsulta, "data">) => !o.data || o.data.slice(0, 10) < ALERTAS_DESDE;

const norm = (t: string | null | undefined) => semAcento(String(t ?? "")).toLowerCase().replace(/\s+/g, " ").trim();

export const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const soma = (l: OsConsulta[], campo: "valor" | "falta" = "valor") => l.reduce((s, o) => s + (o[campo] ?? 0), 0);
const diasTexto = (o: OsConsulta) => (o.dias == null ? "?" : `${o.estimado ? "≥" : ""}${o.dias}${o.uteis ? " úteis" : ""}`);

// ───────────────────────── Dono de cada estação ─────────────────────────
// Quem a IA cobra (mapa do fluxo aprovado em 17/12/2026, simplificado para a consulta).

export function donoDaOs(o: Pick<OsConsulta, "chave" | "situacao" | "vendedor">, nomeVendedor: (codigo: number) => string | null): string {
  const s = norm(o.situacao);
  if (o.chave === "aguardando_peca" || o.chave === "aguardando_componentes") return "PCP";
  if (o.chave === "em_aberto" || o.chave === "aprovada" || o.chave === "em_andamento" || o.chave === "nao_aprovada" || o.chave === "montar") return "Oficina";
  if (o.chave === "orcada" && /aguardando consultor/.test(s)) return "Consultor";
  if (o.chave === "orcada" && /^orcad/.test(s)) return "Revisão da IA";
  const v = o.vendedor != null ? nomeVendedor(o.vendedor) : null;
  return v ? primeiroNome(v) : "Vendas (sem vendedor)";
}

export const primeiroNome = (nome: string) => {
  const p = nome.trim().split(/\s+/)[0] ?? "";
  return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : nome;
};

/** Nome curto do cliente (sem documento): empresa = nome todo; pessoa = 1º nome. */
export function nomeCurtoCliente(o: { cliente: string; pessoa?: "fisica" | "juridica" | null }): string {
  const n = o.cliente.trim();
  if (o.pessoa === "juridica") return n;
  if (o.pessoa == null && /\b(ltda|me|epp|eireli|s\/?a|comercio|industria|servicos|construtora|engenharia)\b/i.test(semAcento(n))) return n;
  return primeiroNome(n);
}

type Ctx = { nomeVendedor: (codigo: number) => string | null; lidoEm: string };

const COLS_OS: Coluna[] = [
  { chave: "os", rotulo: "OS", tipo: "os" },
  { chave: "cliente", rotulo: "Cliente" },
  { chave: "situacao", rotulo: "Situação" },
  { chave: "dias", rotulo: "Dias" },
  { chave: "valor", rotulo: "R$", tipo: "reais" },
  { chave: "dono", rotulo: "Dono" },
];
const linhaOs = (o: OsConsulta, ctx: Ctx): Linha => ({
  os: o.numero,
  cliente: nomeCurtoCliente(o),
  situacao: o.situacao,
  dias: diasTexto(o),
  valor: o.valor,
  dono: donoDaOs(o, ctx.nomeVendedor),
});
const porDias = (a: OsConsulta, b: OsConsulta) => (b.dias ?? -1) - (a.dias ?? -1) || (b.valor ?? 0) - (a.valor ?? 0);

/** Onde está a maior parte: "5 delas com o PCP". */
function maiorDono(l: OsConsulta[], ctx: Ctx): string {
  const c = new Map<string, number>();
  for (const o of l) {
    const d = donoDaOs(o, ctx.nomeVendedor);
    c.set(d, (c.get(d) ?? 0) + 1);
  }
  const [dono, n] = [...c].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  return n > 1 && l.length > 1 ? ` ${n === l.length ? "Todas" : `${n} delas`} com ${dono === "PCP" || dono === "Consultor" ? `o ${dono}` : dono === "Oficina" ? "a Oficina" : dono}.` : "";
}

// ───────────────────────── 1. OS paradas ─────────────────────────

export function paradas(lista: OsConsulta[], minimoDias: number, ctx: Ctx): Resultado {
  const n = Math.max(0, Math.floor(minimoDias));
  const acima = lista.filter((o) => o.dias != null && o.dias > n);
  const novas = acima.filter((o) => !ehAntiga(o)).sort(porDias);
  const antigas = acima.length - novas.length;
  return {
    titulo: `OS paradas há mais de ${n} dias`,
    resumo: novas.length
      ? `${plural(novas.length, "OS parada", "OS paradas")} há mais de ${n} dias, ${reais(soma(novas))} presos.${maiorDono(novas, ctx)}`
      : `Nenhuma OS entrada desde 14/12 está parada há mais de ${n} dias.`,
    colunas: COLS_OS,
    linhas: novas.map((o) => linhaOs(o, ctx)),
    fonte: fonte(ctx, `Dias na situação atual (úteis no conserto). Só OS entradas desde 14/12${antigas ? `; ${plural(antigas, "OS antiga ficou", "OS antigas ficaram")} de fora (inventário)` : ""}.`),
  };
}

// ───────────────────────── 2. Situação de uma OS ─────────────────────────

export function situacaoDaOs(lista: OsConsulta[], numero: string, ctx: Ctx, encerrada?: { situacao: string; total: number | null } | null): Resultado {
  const num = numero.replace(/\D/g, "");
  const o = lista.find((x) => x.numero === num);
  const base = { titulo: `OS ${num}`, colunas: [{ chave: "item", rotulo: "Item" }, { chave: "valor", rotulo: "Valor" }] as Coluna[] };
  if (!o) {
    if (encerrada) {
      return { ...base, resumo: `A OS ${num} está encerrada: ${encerrada.situacao}.`, linhas: [{ item: "Situação", valor: encerrada.situacao }, { item: "Total", valor: encerrada.total == null ? "—" : reais(encerrada.total) }], fonte: fonte(ctx, "Cópia do Bling.") };
    }
    return { ...base, resumo: `Não achei a OS ${num || "(sem número)"}.`, linhas: [], vazio: "Confira o número.", fonte: fonte(ctx, "OS abertas e encerradas da cópia do Bling.") };
  }
  const dono = donoDaOs(o, ctx.nomeVendedor);
  const prazo = o.faixa === "vermelho" ? "passou do prazo da situação" : o.faixa === "amarelo" ? "perto do prazo da situação" : o.faixa === "ok" ? "no prazo" : "sem prazo definido";
  return {
    ...base,
    resumo: `OS ${o.numero} (${nomeCurtoCliente(o)}, ${o.maquina}) está em ${o.situacao} há ${diasTexto(o)} dias, ${prazo}. Dono agora: ${dono}. Próximo passo: ${o.acao}.`,
    linhas: [
      { item: "Situação", valor: o.situacao },
      { item: "Dias na situação", valor: diasTexto(o) },
      { item: "Prazo", valor: prazo },
      { item: "Dono agora", valor: dono },
      { item: "Valor da OS", valor: o.valor == null ? "—" : reais(o.valor) },
      { item: "Falta receber", valor: o.falta == null ? "—" : reais(o.falta) },
      { item: "Próximo passo", valor: o.acao },
    ],
    fonte: fonte(ctx, "Mesmo cálculo do Painel."),
  };
}

// ───────────────────────── 3. Meta e ritmo ─────────────────────────

export type Metas = { entrada: number; aprovacao: number; ticket: number };
export const METAS_INICIAIS: Metas = { entrada: 300, aprovacao: 0.9, ticket: 350 };
export function lerMetas(v: unknown): Metas {
  const m = (v ?? {}) as Partial<Metas>;
  const n = (x: unknown, d: number) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : d);
  return { entrada: n(m.entrada, METAS_INICIAIS.entrada), aprovacao: n(m.aprovacao, METAS_INICIAIS.aprovacao), ticket: n(m.ticket, METAS_INICIAIS.ticket) };
}

export type Mes = { entraram: number; projecao: number; esperadoAteHoje: number; aprovacao: number | null; ticket: number | null };

export function metaDoMes(mes: Mes, metas: Metas, ctx: Ctx): Resultado {
  const metaValor = Math.round(metas.entrada * metas.aprovacao * metas.ticket);
  const projValor = mes.aprovacao != null && mes.ticket != null ? Math.round(mes.projecao * mes.aprovacao * mes.ticket) : null;
  const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)}%`);
  return {
    titulo: "Meta e ritmo do mês",
    resumo:
      `Entraram ${mes.entraram} OS no mês; no ritmo atual o mês fecha com ${mes.projecao} (meta ${metas.entrada}). ` +
      (projValor != null ? `Com aprovação de ${pct(mes.aprovacao)} e ticket de ${reais(mes.ticket!)}, a projeção é ${reais(projValor)} aprovados, ${projValor >= metaValor ? "acima" : `${reais(metaValor - projValor)} abaixo`} da meta de ${reais(metaValor)}.` : "Ainda sem OS decididas no mês para projetar o valor."),
    colunas: [{ chave: "item", rotulo: "Item" }, { chave: "real", rotulo: "Mês até agora" }, { chave: "meta", rotulo: "Meta" }],
    linhas: [
      { item: "Entradas (projeção do mês)", real: `${mes.entraram} (${mes.projecao})`, meta: String(metas.entrada) },
      { item: "Aprovação", real: pct(mes.aprovacao), meta: pct(metas.aprovacao) },
      { item: "Ticket médio aprovado", real: mes.ticket == null ? "—" : reais(mes.ticket), meta: reais(metas.ticket) },
      { item: "Aprovado no mês (projeção)", real: projValor == null ? "—" : reais(projValor), meta: reais(metaValor) },
    ],
    fonte: fonte(ctx, "Entradas, aprovação e ticket do mesmo cálculo do Painel; meta = entradas × aprovação × ticket (ajustes do gestor). A régua por safra fica na Central Gerencial."),
  };
}

// ───────────────────────── 4. Dinheiro por estação ─────────────────────────

const ESTACOES: { rotulo: string; chaves: string[] }[] = [
  { rotulo: "A orçar (Em aberto)", chaves: ["em_aberto"] },
  { rotulo: "Orçada / consultor / liberada", chaves: ["orcada"] },
  { rotulo: "Aguardando aprovação", chaves: ["aguardando_aprovacao"] },
  { rotulo: "Peças (peça e componentes)", chaves: ["aguardando_peca", "aguardando_componentes"] },
  { rotulo: "Oficina (aprovada, em andamento)", chaves: ["aprovada", "em_andamento"] },
  { rotulo: "Pronta, não retirada", chaves: ["servico_concluido"] },
  { rotulo: "Sem conserto (devolver)", chaves: ["nao_aprovada", "montar", "remontado"] },
];

export function dinheiroPorEstacao(lista: OsConsulta[], ctx: Ctx): Resultado {
  const linhas = ESTACOES.map((e) => {
    const l = lista.filter((o) => e.chaves.includes(o.chave));
    return { estacao: e.rotulo, qtd: l.length, valor: soma(l), falta: soma(l, "falta"), atrasadas: l.filter((o) => o.faixa === "vermelho").length };
  });
  const outras = lista.filter((o) => !ESTACOES.some((e) => e.chaves.includes(o.chave)));
  if (outras.length) linhas.push({ estacao: "Outras situações", qtd: outras.length, valor: soma(outras), falta: soma(outras, "falta"), atrasadas: 0 });
  const maior = [...linhas].filter((l) => !/sem conserto/i.test(l.estacao)).sort((a, b) => b.valor - a.valor)[0];
  const total = linhas.filter((l) => !/sem conserto/i.test(l.estacao)).reduce((s, l) => s + l.valor, 0);
  return {
    titulo: "Dinheiro por estação",
    resumo: `${reais(total)} em OS abertas (sem contar as sem conserto). A estação com mais dinheiro é ${maior?.estacao ?? "—"}: ${maior ? `${reais(maior.valor)} em ${plural(maior.qtd, "OS", "OS")}` : ""}.`,
    colunas: [
      { chave: "estacao", rotulo: "Estação" }, { chave: "qtd", rotulo: "OS", tipo: "numero" }, { chave: "valor", rotulo: "Valor", tipo: "reais" },
      { chave: "falta", rotulo: "Falta receber", tipo: "reais" }, { chave: "atrasadas", rotulo: "Atrasadas", tipo: "numero" },
    ],
    linhas,
    fonte: fonte(ctx, "Todas as OS abertas, mesmo cálculo do Painel (marcadores de R$ 20 mil ou mais ficam fora). Os 4 estados do dinheiro ficam na Central Gerencial."),
  };
}

// ───────────────────────── 5. Passaram do prazo ─────────────────────────

export function atrasadas(lista: OsConsulta[], ctx: Ctx): Resultado {
  const l = lista.filter((o) => o.faixa === "vermelho" && o.grupo !== "recusadas");
  const novas = l.filter((o) => !ehAntiga(o)).sort(porDias);
  const antigas = l.length - novas.length;
  return {
    titulo: "OS que passaram do prazo da situação",
    resumo: novas.length ? `${plural(novas.length, "OS passou", "OS passaram")} do prazo, ${reais(soma(novas))}.${maiorDono(novas, ctx)}` : "Nenhuma OS entrada desde 14/12 passou do prazo.",
    colunas: COLS_OS,
    linhas: novas.map((o) => linhaOs(o, ctx)),
    fonte: fonte(ctx, `Prazos de cada situação (ajustes do Painel). Sem as recusadas. Só OS entradas desde 14/12${antigas ? `; ${plural(antigas, "antiga ficou", "antigas ficaram")} de fora` : ""}. Pulo de estação e mudança direto no Bling ficam na página Gerência.`),
  };
}

// ───────────────────────── 6. Fila de uma pessoa ─────────────────────────

export function filaDaPessoa(lista: OsConsulta[], texto: string, ctx: Ctx): Resultado {
  const t = norm(texto);
  const l = t ? lista.filter((o) => norm(donoDaOs(o, ctx.nomeVendedor)).startsWith(t) || (o.vendedor != null && norm(ctx.nomeVendedor(o.vendedor)).split(" ").some((p) => p && p.startsWith(t)) && !["PCP", "Oficina", "Consultor", "Revisão da IA"].includes(donoDaOs(o, ctx.nomeVendedor)))) : [];
  const ord = [...l].sort(porDias);
  return {
    titulo: `Fila de ${texto.trim() || "?"}`,
    resumo: t ? (ord.length ? `${plural(ord.length, "OS está", "OS estão")} com ${texto.trim()} agora, ${reais(soma(ord))}; ${ord.filter((o) => o.faixa === "vermelho").length} passaram do prazo.` : `Nenhuma OS aberta está com ${texto.trim()} agora.`) : "Diga o nome da pessoa ou PCP, Oficina, Consultor.",
    colunas: COLS_OS,
    linhas: ord.map((o) => linhaOs(o, ctx)),
    fonte: fonte(ctx, "Dono = quem age na situação atual: PCP (peças), Oficina (orçar, consertar, remontar), Consultor, ou o vendedor da OS (negociação, retirada)."),
  };
}

// ───────────────────────── 7. OS de um cliente ─────────────────────────

export function osDoCliente(lista: OsConsulta[], texto: string, ctx: Ctx): Resultado {
  const t = norm(texto);
  const l = t.length >= 3 ? lista.filter((o) => norm(o.cliente).includes(t)).sort(porDias) : [];
  return {
    titulo: `OS abertas de ${texto.trim() || "?"}`,
    resumo: t.length < 3 ? "Digite pelo menos 3 letras do nome do cliente." : l.length ? `${texto.trim()} tem ${plural(l.length, "OS aberta", "OS abertas")}, ${reais(soma(l))}.` : `Nenhuma OS aberta com "${texto.trim()}" no nome do cliente.`,
    colunas: COLS_OS,
    linhas: l.map((o) => linhaOs(o, ctx)),
    fonte: fonte(ctx, "OS abertas, busca pelo nome do cliente."),
  };
}

// ───────────────────────── 8. Prontas e não retiradas ─────────────────────────

export function prontasNaoRetiradas(lista: OsConsulta[], estadia: Estadia, ctx: Ctx): Resultado {
  const l = lista.filter((o) => o.chave === "servico_concluido" || o.chave === "remontado").sort(porDias);
  const prontas = l.filter((o) => o.chave === "servico_concluido");
  return {
    titulo: "Prontas e não retiradas",
    resumo: `${plural(prontas.length, "OS pronta espera", "OS prontas esperam")} o cliente (${reais(soma(prontas, "falta"))} a receber) e ${plural(l.length - prontas.length, "remontada sem conserto espera", "remontadas sem conserto esperam")} retirada.`,
    colunas: [
      { chave: "os", rotulo: "OS", tipo: "os" }, { chave: "cliente", rotulo: "Cliente" }, { chave: "situacao", rotulo: "Situação" }, { chave: "dias", rotulo: "Dias" },
      { chave: "falta", rotulo: "Falta receber", tipo: "reais" }, { chave: "estadia", rotulo: "Estadia", tipo: "reais" }, { chave: "dono", rotulo: "Dono" },
    ],
    linhas: l.map((o) => ({
      os: o.numero, cliente: nomeCurtoCliente(o), situacao: o.situacao, dias: diasTexto(o), falta: o.falta,
      estadia: o.chave === "servico_concluido" && o.dias != null ? valorEstadia(o.dias, estadia) : null, dono: donoDaOs(o, ctx.nomeVendedor),
    })),
    fonte: fonte(ctx, `Dias desde a conclusão; estadia de ${reais(estadia.valor_dia)} por dia a partir do dia ${estadia.a_partir_do_dia}. Todas as datas de entrada.`),
  };
}

// ───────────────────────── 9 e 10. Peças e lucro de uma OS (cálculo fixo da revisão) ─────────────────────────

export type PecaConsulta = { codigo: string; nome: string; quantidade: number; saldo: number | null; codigoAtual: string | null; saldoAtual: number | null; makitaSaldo: number | null; cobrado: number; custo: number | null; lucro: number | null };
export type CalculoConsulta = {
  numero: string; equipamento: string; situacao: string;
  pecas: PecaConsulta[];
  totais: { total: number; servicos: number; cobradoPecas: number; custoPecas: number; lucroOs: number; margemOs: number | null; pecasSemCusto: number };
};

function temNaLoja(p: PecaConsulta): boolean {
  const s = p.codigoAtual ? Math.max(p.saldo ?? 0, p.saldoAtual ?? 0) : p.saldo ?? 0;
  return s >= p.quantidade;
}

export function pecasDaOs(c: CalculoConsulta, ctx: Ctx): Resultado {
  const faltam = c.pecas.filter((p) => !temNaLoja(p));
  const makitaTem = faltam.filter((p) => (p.makitaSaldo ?? 0) >= p.quantidade).length;
  return {
    titulo: `Peças da OS ${c.numero}`,
    resumo: !c.pecas.length
      ? `A OS ${c.numero} não tem peças lançadas no Bling.`
      : faltam.length
        ? `Faltam ${plural(faltam.length, "peça", "peças")} de ${c.pecas.length} na loja${makitaTem ? `; a Makita Manaus tem ${makitaTem}` : ""}. As outras estão no estoque.`
        : `Todas as ${plural(c.pecas.length, "peça", "peças")} da OS ${c.numero} têm estoque na loja.`,
    colunas: [
      { chave: "codigo", rotulo: "Código" }, { chave: "nome", rotulo: "Peça" }, { chave: "qtd", rotulo: "Qtd", tipo: "numero" },
      { chave: "loja", rotulo: "Saldo loja" }, { chave: "makita", rotulo: "Makita Manaus" }, { chave: "situacao", rotulo: "Situação" },
    ],
    linhas: c.pecas.map((p) => ({
      codigo: p.codigoAtual ? `${p.codigo} → ${p.codigoAtual}` : p.codigo,
      nome: p.nome, qtd: p.quantidade,
      loja: p.saldo == null ? "sem cadastro" : String(p.codigoAtual ? `${p.saldo} / ${p.saldoAtual ?? "?"}` : p.saldo),
      makita: p.makitaSaldo == null ? "—" : String(p.makitaSaldo),
      situacao: temNaLoja(p) ? "tem" : (p.makitaSaldo ?? 0) >= p.quantidade ? "falta (Makita tem)" : "falta",
    })),
    fonte: fonte(ctx, `Itens da OS ${c.numero} na cópia do Bling, saldo da loja no Bling, de/para e planilha Makita de segunda (até 7 dias). Doadora no Hunter: tela Hunter.`),
  };
}

export function lucroDaOs(c: CalculoConsulta, ctx: Ctx): Resultado {
  const t = c.totais;
  const margem = t.margemOs == null ? "—" : `${t.margemOs}%`;
  return {
    titulo: `Lucro bruto da OS ${c.numero}`,
    resumo: `OS ${c.numero}: total ${reais(t.total)}, lucro bruto ${reais(t.lucroOs)} (${margem}).${t.pecasSemCusto ? ` ${plural(t.pecasSemCusto, "peça está", "peças estão")} sem custo cadastrado: o lucro real pode ser menor.` : ""}${t.margemOs != null && t.margemOs < 30 ? " Margem abaixo de 30%." : ""}`,
    colunas: [{ chave: "item", rotulo: "Item" }, { chave: "valor", rotulo: "R$", tipo: "reais" }],
    linhas: [
      { item: "Peças cobradas", valor: t.cobradoPecas },
      { item: "Custo das peças", valor: t.custoPecas },
      { item: "Serviço (mão de obra, custo zero)", valor: t.servicos },
      { item: "Total da OS", valor: t.total },
      { item: "Lucro bruto", valor: t.lucroOs },
    ],
    fonte: fonte(ctx, "Cálculo fixo da revisão da IA (custo do cadastro do Bling ou planilha Makita). Lucro por período fica na Central Gerencial."),
  };
}

function fonte(ctx: Ctx, texto: string): string {
  return `${texto} Lido às ${ctx.lidoEm}.`;
}
