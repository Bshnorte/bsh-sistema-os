// Regras da Oficina e do PCP (gestor, 24 e 25/12/2026, protótipo V7): prazo, programação, sacola e
// sugestões. Só contas: sem banco e sem tela, para testar.
// Uso nos testes: node --experimental-strip-types testes/oficina.mts
//
// Hora aqui é sempre "minuto de Manaus" (minutos desde 1970 no relógio de Manaus, UTC-4 fixo).

export type Tipo = "o" | "m" | "l" | "r";
export const NOME_TIPO: Record<Tipo, string> = { o: "orçamento", m: "montagem", l: "lavagem", r: "remontagem" };

export type Pessoa = { id: string; nome: string; papel: "tecnico" | "auxiliar"; coordenador: boolean };

/** Porte da máquina: decide o tempo de montar e de lavar. */
export type Porte = "pequena" | "media" | "maior";

export type RegrasOficina = {
  /** Montagem, por porte (tempos ditos pelo gestor em 25/12/2026). */
  montar_pequena_min: number; montar_media_min: number; montar_maior_min: number;
  /** Remontagem: 30 min; só demolidor grande leva 1 hora. */
  remontar_min: number; remontar_demolidor_min: number;
  /** Orçamento: pequena, as demais e demolidor grande. */
  orcar_pequena_min: number; orcar_media_min: number; orcar_demolidor_min: number;
  lavagem_min: number; lavagem_grande_min: number;
  /** Situações que o sistema pode pôr na OS do Bling sozinho. Só com OK do gestor, uma a uma, depois do teste controlado. */
  bling_situacao: string[];
  /** Teste controlado: com números aqui, só estas OS mudam no Bling. Vazio = todas. */
  bling_so_os: string[];
  /** O que o sistema pode escrever nas observações internas da OS: "doadora", "remontar" e "bsh". Só com OK do gestor, depois do teste controlado. */
  bling_obs: string[];
  /** O sistema lança a saída das peças quando o Bling muda a OS sem baixar o estoque (estoque-os.ts). Só com OK do gestor, depois do teste controlado. */
  bling_estoque: boolean;
  /** "Entregar à oficina" com a baixa nativa da OS, pelo robô (baixa-nativa.ts). "teste" = só as OS de bling_so_os; "todas" = todas. */
  bling_baixa_nativa: "" | "teste" | "todas";
};
export const REGRAS_INICIAIS: RegrasOficina = {
  montar_pequena_min: 30, montar_media_min: 40, montar_maior_min: 60, remontar_min: 30, remontar_demolidor_min: 60, orcar_pequena_min: 30, orcar_media_min: 45, orcar_demolidor_min: 90, lavagem_min: 30, lavagem_grande_min: 50, bling_situacao: [], bling_so_os: [], bling_obs: [], bling_estoque: false, bling_baixa_nativa: "",
};
export function lerRegras(v: unknown): RegrasOficina {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const n = (k: keyof RegrasOficina) => {
    const x = Number(o[k]);
    return Number.isFinite(x) && x >= 5 && x <= 480 ? Math.round(x) : (REGRAS_INICIAIS[k] as number);
  };
  const lista = (x: unknown) => (Array.isArray(x) ? x.map((y) => String(y).trim()).filter(Boolean) : []);
  return {
    montar_pequena_min: n("montar_pequena_min"), montar_media_min: n("montar_media_min"), montar_maior_min: n("montar_maior_min"),
    remontar_min: n("remontar_min"), remontar_demolidor_min: n("remontar_demolidor_min"),
    orcar_pequena_min: n("orcar_pequena_min"), orcar_media_min: n("orcar_media_min"), orcar_demolidor_min: n("orcar_demolidor_min"),
    lavagem_min: n("lavagem_min"), lavagem_grande_min: n("lavagem_grande_min"), bling_situacao: lista(o.bling_situacao), bling_so_os: lista(o.bling_so_os), bling_obs: lista(o.bling_obs), bling_estoque: o.bling_estoque === true,
    bling_baixa_nativa: o.bling_baixa_nativa === "teste" || o.bling_baixa_nativa === "todas" ? o.bling_baixa_nativa : "",
  };
}
const semAcento = (a: string) => a.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
export const mesmaSituacao = (a: string, b: string): boolean => semAcento(a) === semAcento(b);
/** O sistema pode mudar esta OS para esta situação no Bling? */
export const mudaNoBling = (r: RegrasOficina, n: string, nome: string): boolean =>
  r.bling_situacao.some((x) => mesmaSituacao(x, nome)) && (!r.bling_so_os.length || r.bling_so_os.includes(n));
/**
 * Avisos da troca de situação da OS (Bling, 16/12/2026): a situação mudou, mas uma ação automática da
 * transição (lançar ou estornar estoque, contas) falhou. O motivo vem em data.alertas.
 */
export function alertasDoBling(json: unknown): string {
  const a = (json as { data?: { alertas?: unknown } } | null)?.data?.alertas;
  return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()).join(" ").slice(0, 600) : "";
}

/** O sistema pode escrever este assunto nas observações internas desta OS? */
export const escreveObs = (r: RegrasOficina, assunto: "doadora" | "remontar" | "bsh", n: string): boolean =>
  r.bling_obs.includes(assunto) && (!r.bling_so_os.length || r.bling_so_os.includes(n));
/** Situações do Bling que a separação e o envio para a oficina trocam. */
export const AGUARDANDO = "Aguardando componentes", CONSERTAR = "Consertar equipamento", APROVADA = "Aprovada", ORCADA = "Orçada";
/**
 * Não dá para executar (gestor, 25/12). Quem manda é a situação do Bling. Recebe OS de qualquer situação,
 * menos concluída, finalizada, a remontar e remontada sem conserto.
 */
/** Situações em que as peças da sacola não foram usadas: a OS parou, foi recusada ou vai ser remontada. */
export const saiuSemUsar = (situacao: string) => /impedid|montar|remontad|n[ãa]o aprovad|sem conserto|sucata|cancel/i.test(situacao);
/**
 * Sacola a desfazer (gestor, 25/12): a sacola é um segundo estoque físico. Se a OS saiu da fila, alguém
 * confere peça por peça e confirma a volta ao estoque principal; o número só fica livre depois disso.
 * Sem sacola (já foi para a oficina), só conta quando o conserto não aconteceu.
 */
export const sacolaADesfazer = (o: { ativa: boolean; situacao: string; sacola: number | null; naSacola: number }) =>
  !o.ativa && o.naSacola > 0 && (o.sacola != null || saiuSemUsar(o.situacao));
export const ATIVA_NA_OFICINA: ReadonlySet<Estado> = new Set(["separar", "oficina", "parada"]);
/** A fase da OS, também quando ela está congelada: a sacola e as peças continuam dela. */
export const fase = (o: Pick<Os, "st" | "gelo">): Estado => o.gelo?.st ?? o.st;

export const podeImpedir = (st: Estado) => st === "orcar" || st === "separar" || st === "oficina" || st === "parada";
export const IMPEDIDA = "Impedida";
export const MOTIVOS_IMPEDIDA = ["Peça não existe mais", "Fornecedor não entrega", "Preço da peça inviável", "Outro motivo"] as const;

export const tempoMontar = (porte: Porte, r: RegrasOficina): number =>
  porte === "pequena" ? r.montar_pequena_min : porte === "maior" ? r.montar_maior_min : r.montar_media_min;

// ───────────── relógio ─────────────

const DIA = 1440;
/** Oficina das 7h40 às 17h, com parada das 12h às 13h. */
export const INICIO = 460, ALMOCO = 720, VOLTA = 780, FIM = 1020;

export const minutoManaus = (d: Date | string): number => Math.floor(new Date(d).getTime() / 60000) - 240;
export const paraIso = (t: number): string => new Date((t + 240) * 60000).toISOString();
export const diaDe = (t: number): number => Math.floor(t / DIA);
export const diaIso = (d: number): string => new Date(d * 86400000).toISOString().slice(0, 10);
export const diaDoIso = (iso: string): number => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86400000);
/** 0 = domingo ... 6 = sábado (01/01/1970 foi quinta). */
export const semana = (d: number): number => (((d + 4) % 7) + 7) % 7;
const SEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export const ddmm = (d: number): string => { const x = diaIso(d); return `${x.slice(8, 10)}/${x.slice(5, 7)}`; };
export function hora(t: number): string {
  const m = ((t % DIA) + DIA) % DIA;
  return `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`;
}
/** "hoje", "qui" (até 6 dias) ou "qui 08/01". */
export function nomeDia(d: number, hoje: number): string {
  if (d === hoje) return "hoje";
  return d > hoje && d - hoje <= 6 ? SEM[semana(d)] : `${SEM[semana(d)]} ${ddmm(d)}`;
}
export const quando = (t: number, agora: number): string => `${nomeDia(diaDe(t), diaDe(agora))} ${hora(t)}`;
export const tituloDia = (d: number, hoje: number): string => {
  const s = SEM[semana(d)];
  return d === hoje ? `Hoje, ${s} ${ddmm(d)}` : `${s[0].toUpperCase()}${s.slice(1)} ${ddmm(d)}`;
};
export const duracao = (m: number): string => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`);

export type Calendario = {
  feriados: ReadonlySet<string>;
  /** "pessoa|2026-12-26" → motivo, ou [de, até] em minutos quando falta só parte do dia. A pessoa "loja" fecha o dia para todos. */
  ausencias: ReadonlyMap<string, string | readonly [number, number]>;
};

export const util = (d: number, cal: Calendario) => {
  const s = semana(d);
  return s >= 1 && s <= 5 && !cal.feriados.has(diaIso(d)) && !cal.ausencias.has(`loja|${diaIso(d)}`);
};
/** A loja entrega de segunda a sábado, menos feriado. */
export const lojaAbre = (d: number, cal: Calendario) =>
  semana(d) !== 0 && !cal.feriados.has(diaIso(d)) && !cal.ausencias.has(`loja|${diaIso(d)}`);

/** Sábado de manhã o Gabriel monta com 1/4 da capacidade de um dia de montagem: 3h10. */
const MONTAGEM_SABADO = 190;
/**
 * Horários em que a pessoa trabalha no dia. Técnico: segunda a sexta. Auxiliar (Gabriel): terça a
 * sexta em lavagem e remontagem; sábado de manhã assume a montagem (gestor, 25/12) e à tarde volta à
 * lavagem e remontagem; domingo e segunda é folga. Com `t`, só os horários daquele tipo de trabalho.
 */
export function janelas(p: Pessoa, d: number, cal: Calendario, t?: Tipo): [number, number][] {
  // A simulação pergunta o mesmo dia milhares de vezes. O calendário nunca é alterado depois de montado.
  let m = guardadas.get(cal);
  if (!m) guardadas.set(cal, m = new Map());
  const k = `${p.id}|${p.papel}|${d}|${t ?? ""}`;
  let r = m.get(k);
  if (!r) m.set(k, r = janelasDoDia(p, d, cal, t));
  return r;
}
const guardadas = new WeakMap<Calendario, Map<string, [number, number][]>>();
function janelasDoDia(p: Pessoa, d: number, cal: Calendario, t?: Tipo): [number, number][] {
  const f = cal.ausencias.get(`${p.id}|${diaIso(d)}`);
  if (typeof f === "string") return [];
  const r = janelasCheias(p, d, cal, t);
  if (!f) return r;
  const de = d * DIA + f[0], ate = d * DIA + f[1];
  return r.flatMap(([a, b]): [number, number][] => [[a, Math.min(b, de)], [Math.max(a, ate), b]]).filter(([a, b]) => b > a);
}
/** O horário normal da pessoa, sem descontar a falta dela. */
export function janelasCheias(p: Pessoa, d: number, cal: Calendario, t?: Tipo): [number, number][] {
  const iso = diaIso(d), s = semana(d);
  if (cal.feriados.has(iso) || cal.ausencias.has(`loja|${iso}`)) return [];
  if (p.papel === "auxiliar") {
    if (s === 0 || s === 1) return [];
    if (s === 6) {
      const manha: [number, number] = [d * DIA + INICIO, d * DIA + INICIO + MONTAGEM_SABADO], tarde: [number, number] = [d * DIA + VOLTA, d * DIA + FIM];
      return t === "o" ? [] : t === "m" ? [manha] : t ? [tarde] : [manha, tarde];
    }
    if (t === "m" || t === "o") return [];
  } else if (s === 0 || s === 6) return [];
  return [[d * DIA + INICIO, d * DIA + ALMOCO], [d * DIA + VOLTA, d * DIA + FIM]];
}
export const folga = (p: Pessoa, d: number): boolean =>
  p.papel === "auxiliar" ? semana(d) <= 1 : semana(d) === 0 || semana(d) === 6;
/** Minutos de trabalho no dia, a partir de `desde`. */
export function capacidade(p: Pessoa, d: number, cal: Calendario, desde = 0): number {
  return janelas(p, d, cal).reduce((s, [a, b]) => s + Math.max(0, b - Math.max(a, desde)), 0);
}
/** Acaba um trabalho de `dur` minutos começado em `ini`, pulando almoço, noite e folga. */
function terminaEm(p: Pessoa, ini: number, dur: number, cal: Calendario, tipo?: Tipo): number {
  let falta = dur;
  for (let d = diaDe(ini); d < diaDe(ini) + 60; d++) {
    for (const [a, b] of janelas(p, d, cal, tipo)) {
      const de = Math.max(a, ini);
      if (de >= b) continue;
      if (b - de >= falta) return de + falta;
      falta -= b - de;
    }
  }
  return ini + dur;
}
/** Primeiro horário a partir de `t` em que o trabalho cabe no mesmo dia. */
export function encaixa(p: Pessoa, t: number, dur: number, cal: Calendario, tipo?: Tipo): { s: number; e: number } {
  for (let d = diaDe(t); d < diaDe(t) + 90; d++) {
    const js = janelas(p, d, cal, tipo);
    const livre = js.reduce((s, [a, b]) => s + Math.max(0, b - Math.max(a, t)), 0);
    const cheio = js.reduce((s, [a, b]) => s + b - a, 0);
    // Trabalho maior que o dia inteiro começa no começo do dia e continua no outro.
    if (!livre || (livre < dur && cheio >= dur)) continue;
    const j = js.find(([, b]) => Math.max(t, 0) < b)!;
    const s = Math.max(j[0], t);
    return { s, e: terminaEm(p, s, dur, cal, tipo) };
  }
  return { s: t, e: t + dur };
}

// ───────────── OS ─────────────

/** Situação do Bling → fila da oficina. null = não é trabalho da oficina. */
export type Fila = "orcar" | "aprovada" | "oficina" | "remontar" | "impedida" | null;
export function filaDaSituacao(nome: string | null | undefined): Fila {
  const s = String(nome ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  if (/^em aberto$/.test(s)) return "orcar";
  if (/^aprovad[ao]s?$|picking|aguardando (componente|peca|fabricante)/.test(s)) return "aprovada";
  if (/consertar (o )?equipamento|em andamento/.test(s)) return "oficina";
  if (/montar (o )?equipamento/.test(s)) return "remontar";
  if (/^impedid[ao]s?$/.test(s)) return "impedida";
  return null;
}

export type SitPeca = "" | "ok" | "falta" | "cotando" | "marcus" | "comprada";
export type Peca = {
  chave: string; codigo: string; nome: string; qtd: number; sit: SitPeca;
  /** Unidades que já estão na sacola. Menos que `qtd` = falta comprar o resto (gestor, 26/12). */
  tem: number;
  /** De onde veio a peça que está na sacola. */
  origem: string | null;
  usado: string | null;
  lote: number | null;
  chega: string | null;
  /** Peça comprada: de quem, e se o PCP já fez o pedido. */
  fornecedor?: string | null;
  pedida?: boolean;
  /** Peça comprada: quando deve chegar, em minuto de Manaus. */
  previsto?: number | null;
  /** Unidades já compradas, a caminho, quando a compra desta peça foi dividida. */
  caminho?: number;
  /** Comprada em partes: uma parte já chegou ou já foi comprada, e o resto ainda não. */
  dividida?: boolean;
};
export type Estado = "orcar" | "separar" | "oficina" | "parada" | "remontar" | "pronta" | "impedida" | "congelada";
export type PrioridadeOrc = { nivel: 0 | 2 | 3; pontos: number; porque: string[] };
/** Congelada no PCP (congelamento.ts). `st` = a fase em que ela estava e para onde volta. `ate` vazio = liberação manual. */
export type Gelo = { st: Estado; ate: string | null; motivo: string; por: string; em: string };
export type Os = {
  id: number; n: string; maq: string; cli: string; marca: string; modelo: string; tensao: string; bling: string;
  st: Estado;
  entrada: string | null; saida: string | null; minuto: number | null; proposta: string | null;
  limpa: boolean; prioridade: boolean; sacola: number | null; pecas: Peca[];
  /** Mandada para a oficina sem estar lavada: só falta o Gabriel. */
  esperaLavar: boolean;
  semPecaOk: boolean; porte: Porte; demolidor: boolean; obs: number;
  parou: { trabalho: number; quem: string; motivo: string; texto: string; peca: string | null } | null;
  prazoDecidido: boolean; novaEm: string | null;
  /** A remontar: a taxa de análise já está nas observações internas do Bling (ou foi dispensada). */
  taxaOk: boolean;
  /** O que falta mudar à mão no Bling enquanto a troca automática está desligada. */
  mudarNoBling: string | null;
  /** Data que vale na conta, quando não é a do Bling: null = fora da conta até alguém decidir; texto = a proposta ao cliente. */
  dataFila?: string | null;
  /** Venda nova ou data mudada há pouco, que ainda pode pedir decisão (chegadas.ts). `de` = a data de antes. */
  mudou?: { tipo: "venda" | "data"; em: string; de: string | null } | null;
  /** Data vencida há mais de 5 dias: a nova data já pedida ao consultor, até ela mudar no Bling. */
  novaData?: string | null;
  gelo?: Gelo | null;
  /** Só no orçamento: a ordem e o porquê (prioridade-orcamento.ts). */
  orc?: PrioridadeOrc;
  /** O PCP pediu para lavar esta primeiro. */
  lavarAntes?: boolean;
};
/** A data usada na programação: a do Bling, menos quando ela espera uma decisão. */
export const dataNaFila = (o: Pick<Os, "saida" | "dataFila">): string | null => (o.dataFila === undefined ? o.saida : o.dataFila);

/** Unidades na sacola pela linha gravada. `guardada` = parte do estoque; `recebida` = parte da compra que já chegou. Compra sem `recebida` = completa. */
export function unidadesNaSacola(x: { situacao?: unknown; origem?: unknown; guardada?: unknown; recebida?: unknown } | null | undefined, qtd: number): number {
  if (x?.situacao !== "ok") return 0;
  if (x.recebida != null) return Math.min(qtd, Math.round((Number(x.guardada ?? 0) + Number(x.recebida)) * 1000) / 1000);
  return x.origem === "Estoque" && x.guardada != null ? Math.min(qtd, Number(x.guardada)) : qtd;
}
/** 1 un. (a quantidade do Bling pode ter vírgula). */
export const numero = (q: number) => String(Math.round(q * 1000) / 1000).replace(".", ",");
export const falta = (p: Pick<Peca, "qtd" | "tem">) => Math.round((p.qtd - p.tem) * 1000) / 1000;
export const textoParcial = (p: Pick<Peca, "qtd" | "tem" | "sit">) => (p.sit !== "ok" && p.tem > 0 ? `${numero(p.tem)} de ${numero(p.qtd)} na sacola, ` : "");
export const naSacola = (o: Os) => o.pecas.filter((p) => p.sit === "ok").length;
export const faltam = (o: Pick<Os, "pecas">) => o.pecas.filter((p) => p.sit !== "ok");
export const semVer = (o: Os) => o.pecas.filter((p) => p.sit === "").length;
export const completa = (o: Os) => o.pecas.every((p) => p.sit === "ok");
/** "A separar", igual no Painel de OS e na Programação (gestor, 28/12/2026): toda aprovada no Bling (regra de 25/12) e toda OS com peça que ninguém marcou se tem ou falta, mesmo "Aguardando" no Bling. Até ir para a oficina. */
export const paraSeparar = (o: Pick<Os, "st" | "esperaLavar" | "bling" | "pecas">) => o.st === "separar" && !o.esperaLavar && (/^aprovad/i.test(o.bling.trim()) || o.pecas.some((p) => p.sit === ""));
/** No Bling a OS já está "Aguardando componentes/peça/fabricante" e aqui nada foi conferido ainda. */
export const aguardaNoBling = (o: Pick<Os, "bling" | "sacola" | "pecas">) => /aguardando/i.test(o.bling) && o.sacola == null && o.pecas.length > 0 && o.pecas.every((p) => p.sit === "");
export type NaOutra = { sacola: number; n: string; qtd: number; origem: string };
/** A mesma peça guardada em sacola de outra OS, também nas sacolas a desfazer. Peça do Hunter não conta: nunca esteve no saldo. */
export function outrasSacolas(os: Pick<Os, "id" | "n" | "sacola" | "pecas">[], paradas: { id: number; n: string; sacola: number | null; pecas: { chave: string; qtd: number; origem: string }[] }[], id: number, chave: string): NaOutra[] {
  const l: NaOutra[] = [];
  const por = (x: { id: number; n: string; sacola: number | null }, qtd: number, origem: string) => { if (x.id !== id && x.sacola != null && qtd > 0 && !origem.startsWith("Hunter")) l.push({ sacola: x.sacola, n: x.n, qtd, origem }); };
  for (const o of os) for (const p of o.pecas) if (p.chave === chave && !p.usado) por(o, p.tem, p.origem ?? "Estoque");
  for (const s of paradas) for (const p of s.pecas) if (p.chave === chave) por(s, p.qtd, p.origem);
  return l.sort((a, b) => a.sacola - b.sacola);
}
/** "S5/1 S8/2": número da sacola / quantidade da peça nela (formato do gestor, 26/12). */
export const textoOutras = (l: NaOutra[]) => l.map((x) => `S${x.sacola}/${numero(x.qtd)}`).join(" ");
/** Aviso à Patricia: o Bling mostra saldo e o PCP não achou (gestor, 26/12). Vazio = não há divergência. */
export function textoDivergencia(d: { n: string; quem: string; codigo: string; nome: string; pede: number; achou: number; saldo: number; outras: NaOutra[] }): string {
  if (d.achou >= d.pede || d.saldo <= d.achou) return "";
  const resto = Math.round((d.saldo - d.achou - d.outras.reduce((s, x) => s + x.qtd, 0)) * 1000) / 1000;
  const linhas = d.outras.slice(0, 12).map((x) => `S${x.sacola}, OS ${x.n}: ${numero(x.qtd)} un., ${x.origem}`);
  if (d.outras.length > 12) linhas.push(`e mais ${d.outras.length - 12} sacolas`);
  return [
    `Divergência de estoque: ${d.codigo}, ${d.nome.slice(0, 120)}`,
    `O Bling mostra ${numero(d.saldo)}. Para a OS ${d.n}, que pede ${numero(d.pede)}, ${d.quem} achou ${numero(d.achou)}.`,
    ...(linhas.length ? ["Em outras sacolas:", ...linhas] : ["Não está em nenhuma outra sacola."]),
    resto > 0 ? `Sem explicação: ${numero(resto)} un. Confira e acerte o estoque.` : "As sacolas acima explicam a diferença. Confira se falta lançar a saída delas.",
  ].join("\n");
}
/** Sacola sem nenhuma peça dentro: o PCP pode liberar o número (gestor, 26/12: "só liberar se ela estiver vazia"). */
export const podeLiberarSacola = (o: Pick<Os, "st" | "sacola" | "pecas" | "esperaLavar">) =>
  o.st === "separar" && !o.esperaLavar && o.sacola != null && o.pecas.every((p) => p.sit !== "ok" && p.tem === 0);
/** Sacola gerada e não completa: no Bling a OS sai de Aprovada e passa a Aguardando componentes (gestor, 25/12). */
export const deveAguardar = (o: Pick<Os, "st" | "sacola" | "pecas" | "bling" | "esperaLavar">) =>
  o.st === "separar" && !o.esperaLavar && o.sacola != null && o.pecas.some((p) => p.sit !== "ok") && /^aprovad|picking/i.test(o.bling.trim());
/** A data da remontagem vale até 1 semana depois de vencida (gestor, 25/12). */
export const dataValendo = (saida: string | null, agora: number): boolean => Boolean(saida) && diaDe(agora) - diaDoIso(saida!) <= 7;
/**
 * Cliente recusou e ainda não é para remontar, só fica à vista (gestor, 25/12): falta a taxa de análise
 * no Bling ou não há data valendo (vencida há mais de 1 semana conta como sem data). "" = pode remontar.
 */
export const esperaRemontar = (o: Pick<Os, "st" | "saida" | "taxaOk">, agora: number): "" | "sem a taxa" | "sem data" | "sem taxa e sem data" => {
  if (o.st !== "remontar") return "";
  const semData = !dataValendo(o.saida, agora);
  return o.taxaOk ? (semData ? "sem data" : "") : semData ? "sem taxa e sem data" : "sem a taxa";
};
/** Dias que a data de saída já passou. */
export const atrasoDias = (o: Pick<Os, "saida">, agora: number): number => (o.saida ? Math.max(0, diaDe(agora) - diaDoIso(o.saida)) : 0);
/** Data vencida há mais de 5 dias (gestor, 26/12): precisa de nova data com o cliente e não passa na frente das outras. */
export const DIAS_VENCIDA = 5;
export const vencida = (o: Pick<Os, "saida" | "st">, agora: number): boolean => o.st !== "pronta" && atrasoDias(o, agora) > DIAS_VENCIDA;
/** A vencida que sai das contas de risco até ter nova data. Remontagem e impedida têm regra própria. */
export const dataVelha = (o: Pick<Os, "saida" | "st">, agora: number): boolean => vencida(o, agora) && ["orcar", "separar", "oficina", "parada"].includes(o.st);
/** Sacola completa e máquina limpa: só falta mandar para a oficina. */
export const prontaParaOficina = (o: Os) => o.st === "separar" && o.limpa && (completa(o) || o.semPecaOk);
const MARTELO_MAIOR = /rompedor|demolidor|martelo|\bgsh\s?\d|\bhm\s?[01]\d{3}|\bd25[4-9]\d\d|\bgbh\s?([3-9]|1[0-2])\s?-|\bgbh\s?1[0-2]\b|\bhr\s?(2[89]|[3-5]\d)\d\d/;
const MAIOR = /poli?corte|\bgco\s?\d|\blw\s?1\d{3}|esquadria|\bmls\s?\d|\bgcm\s?\d|\bls\s?[01]\d{3}|lava.?jato|lavadou?ra|lavadora|alta press|\bghp\b|\bhw\s?\d|aspirador|compressor|gerador|bancada|\bgts\s?\d|motosserra|ro[çc]adeira|cortador de (piso|concreto)|betoneira|inversora|solda/;
/** Esmerilhadeira de 7 ou 9 polegadas, ou de potência média: não é a pequena. */
const ESMERIL_MAIOR = /\bgws\s?(1[2-9]|2\d)(?!\d|\s?v)|\bgws\s?(1[3-9]|2\d)\d\d|\b(ga|sa)\s?[79]\d{3}|\b90[67]\d\b|\bd28[4-9]\d\d|\b(180|230)\s?mm|\b[79]\s?(pol|")/;
/**
 * Porte pelo nome da máquina na OS. Dito pelo gestor: pequena = furadeira, a bateria e esmerilhadeira
 * pequena; média = martelete até 3 kg, lixadeira e esmerilhadeira média ou grande; maior = o resto grande.
 * O que ele não citou e o nome que não diz nada caem na média, menos as máquinas simples da lista.
 */
export function porteDaMaquina(texto: string): Porte {
  const s = texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const kg = /(\d+(?:[.,]\d+)?)\s*kg\b/.exec(s);
  if (MARTELO_MAIOR.test(s) || MAIOR.test(s) || (/martel/.test(s) && kg && Number(kg[1].replace(",", ".")) > 3)) return "maior";
  if (/martel|\bgbh\b|\bhr\s?\d{4}|\bd25\d{3}|lixadeira|politri|\bg(ex|br|ss|po)\s?\d|\bbo\s?\d{4}/.test(s) || ESMERIL_MAIOR.test(s)) return "media";
  if (/esmer|\bgws\b|\bga\s?\d{4}|furadeira|para?r?fa?us|\bgs[brd]\s?\d|\bgdr\b|\bh?p\s?\d{3,4}|chave de impacto|tico|marmore|mamore|\bgdc\s?\d|\bgst\s?\d|retifica|dremel|carregador|bateria|soprador/.test(s)) return "pequena";
  return "media";
}

/** Martelo demolidor ou rompedor acima de 4 kg. */
export const demolidorGrande = (texto: string): boolean =>
  /rompedor|demolidor|\bgsh\s?\d|\bhm\s?[01]\d{3}|\bd259\d\d|\bgbh\s?([589]|1[0-2])\s?-|\bgbh\s?1[0-2]\b|\bhr\s?[45]\d\d\d/i.test(texto) || /martel\D*\b([5-9]|[1-3]\d)([.,]\d)?\s*kg/i.test(texto);

/**
 * Limite para ficar pronta: 17h do dia de trabalho anterior à saída (sábado e segunda = sexta 17h).
 * Sem data de saída no Bling não há limite.
 */
export function limite(o: Pick<Os, "saida" | "dataFila">, cal: Calendario): number | null {
  const saida = dataNaFila(o);
  if (!saida) return null;
  let d = diaDoIso(saida) - 1;
  for (let i = 0; i < 30 && !util(d, cal); i++) d--;
  return d * DIA + FIM;
}
/** Pronta no sábado para sair depois dele: passou do limite de sexta, mas o cliente não espera. É exceção. */
export const salvaNoSabado = (saida: string | null, fim: number): boolean => Boolean(saida) && semana(diaDe(fim)) === 6 && diaDoIso(saida!) > diaDe(fim);
/** Terminando em `fim`, a máquina está pronta para o cliente? */
export const daTempo = (o: Pick<Os, "saida" | "dataFila">, fim: number, cal: Calendario): boolean => {
  const lim = limite(o, cal);
  return lim == null || fim <= lim || salvaNoSabado(dataNaFila(o), fim);
};
/** Primeiro dia em que uma máquina pronta em `t` pode sair. */
export function primeiraSaida(t: number, cal: Calendario): number {
  let d = diaDe(t) + 1;
  for (let i = 0; i < 60; i++, d++) if (lojaAbre(d, cal) && daTempo({ saida: diaIso(d) }, t, cal)) return d;
  return d;
}
/** Corte da compra: OS que precisam ficar prontas nos próximos 3 dias de trabalho entram sozinhas no lote.
 *  A que espera decisão de prazo vale pela data do Bling: a peça não pode ficar parada enquanto isso. */
export function dentroDoCorte(o: Pick<Os, "saida" | "dataFila">, x: Pick<Entrada, "cal" | "agora">): boolean {
  const lim = limite({ saida: o.saida, dataFila: o.dataFila ?? undefined }, x.cal);
  if (lim == null) return false;
  let d = diaDe(x.agora);
  for (let n = 0; n < 3 && d < diaDe(lim); ) if (util(++d, x.cal)) n++;
  return d >= diaDe(lim);
}
const chaveSaida = (o: Os) => (o.saida ? diaDoIso(o.saida) * DIA + (o.minuto ?? FIM) : Number.MAX_SAFE_INTEGER);
/** Sequência do painel: data e hora de saída; sem data, no fim. */
/** Ordem de trabalho: vale a data da fila, então a vencida há mais de 5 dias não passa na frente. */
const chaveFila = (o: Os) => chaveSaida({ ...o, saida: dataNaFila(o) });
const porFila = (a: Os, b: Os) => chaveFila(a) - chaveFila(b) || Number(a.n) - Number(b.n);
export const porSaida = (a: Os, b: Os) => chaveSaida(a) - chaveSaida(b) || Number(a.n) - Number(b.n);

// ───────────── o cliente espera? ─────────────

/** A máquina precisa estar pronta 2 horas antes de o cliente chegar (gestor, 26/12). */
export const FOLGA_MIN = 120;
/** Sem hora marcada, conta como se o cliente viesse na abertura da loja; se é hoje, ele pode vir até ela fechar. */
const ABRE = 480;
export function clienteVem(o: Pick<Os, "saida" | "dataFila" | "minuto">, hoje?: number): number | null {
  const d = dataNaFila(o);
  return d ? diaDoIso(d) * DIA + (o.minuto ?? (diaDoIso(d) === hoje ? FIM : ABRE)) : null;
}
export const vaiEsperar = (o: Pick<Os, "saida" | "dataFila" | "minuto">, fim: number | null | undefined, hoje?: number): boolean => {
  const vem = clienteVem(o, hoje);
  return vem != null && fim != null && fim > vem - FOLGA_MIN;
};
/** Quando a máquina fica pronta (montagem ou remontagem). */
export const fimDe = (p: Plano, id: number): number | null => { const s = p.os.get(id); return s?.m?.e ?? s?.r?.e ?? null; };

export function textoSaida(o: Pick<Os, "saida" | "minuto">, agora: number): string {
  if (!o.saida) return "sem data de saída";
  const d = diaDoIso(o.saida);
  return `sai ${nomeDia(d, diaDe(agora))}${o.minuto != null ? ` ${hora(o.minuto)}` : ""}`;
}

// ───────────── programação ─────────────

export type Trabalho = { k: string; t: Tipo; id: number };
export type Slot = Trabalho & { q: string; s: number; e: number; fazendo: boolean; /** Com cadeado: o sistema não muda o horário. */ preso?: boolean };
/** Cadeado posto à mão: pessoa, começo e o dia em que solta sozinho às 17h (null = até alguém soltar). */
export type Trava = { q: string; s: number; ate: number | null };
export type Travas = Readonly<Record<string, Trava>>;
export type EmCurso = { id: number; t: Tipo; pessoa: string; inicio: number };
export type Plano = { por: Record<string, Slot[]>; os: Map<number, Partial<Record<Tipo, Slot>>> };
export type Entrada = {
  os: Os[]; emCurso: EmCurso[]; equipe: Pessoa[]; cal: Calendario; regras: RegrasOficina; agora: number;
  /** Horários fixados à mão, pela chave do trabalho ("m95000"). */
  travas?: Travas;
  /** true = supõe que as OS ainda sem peça ou sem lavagem também serão montadas (previsão). */
  prever?: boolean;
};
export const chaveTrab = (t: Tipo, id: number) => `${t}${id}`;
const trab = (t: Tipo, id: number): Trabalho => ({ k: chaveTrab(t, id), t, id });

/** Quanto o trabalho atrasa a saída, em minutos. Lavagem conta a montagem que vem depois. */
function atraso(j: Slot, x: Entrada, mapa: Map<number, Os>): number {
  const o = mapa.get(j.id);
  const lim = o && j.t !== "o" ? limite(o, x.cal) : null;
  if (lim == null) return 0;
  return Math.max(0, j.e + (j.t === "l" ? tempoMontar(o!.porte, x.regras) : 0) - lim);
}

/** Tempo previsto de cada trabalho, pelo porte da máquina. */
export function tempoDe(t: Tipo, m: Pick<Os, "porte" | "demolidor">, R: RegrasOficina): number {
  if (t === "o") return m.demolidor ? R.orcar_demolidor_min : m.porte === "pequena" ? R.orcar_pequena_min : R.orcar_media_min;
  if (t === "r") return m.demolidor ? R.remontar_demolidor_min : R.remontar_min;
  return t === "l" ? (m.porte === "maior" ? R.lavagem_grande_min : R.lavagem_min) : tempoMontar(m.porte, R);
}

/** Lavagem e remontagem do auxiliar têm horário próprio no sábado; técnico não tem. */
export const tipoNaJanela = (p: Pessoa, t: Tipo): Tipo | undefined => (p.papel === "auxiliar" ? t : undefined);
const ESTADO_DO: Record<Tipo, Estado> = { o: "orcar", m: "oficina", l: "separar", r: "remontar" };
/**
 * Os cadeados que valem agora. O que não cabe mais (a pessoa faltou, ou outro trabalho ocupou o lugar) fica suspenso:
 * a OS volta para a fila e vira pendência. O de trabalho já feito ou começado, ou de dia que passou, some.
 */
export function cadeados(x: Entrada): { ativos: Record<string, { q: string; s: number; e: number }>; suspensos: string[] } {
  const ativos: Record<string, { q: string; s: number; e: number }> = {}, suspensos: string[] = [];
  const travas = Object.entries(x.travas ?? {});
  if (!travas.length) return { ativos, suspensos };
  const por: Record<string, [number, number][]> = {}, mapa = new Map(x.os.map((o) => [o.id, o])), dono = new Map(x.equipe.map((p) => [p.id, p]));
  const comecou = new Set(x.emCurso.map((c) => chaveTrab(c.t, c.id)));
  for (const c of x.emCurso) {
    const p = dono.get(c.pessoa), o = mapa.get(c.id);
    if (p && o) (por[p.id] ??= []).push([c.inicio, Math.max(x.agora, terminaEm(p, c.inicio, tempoDe(c.t, o, x.regras), x.cal, tipoNaJanela(p, c.t)))]);
  }
  for (const [k, v] of travas.sort(([, a], [, b]) => a.s - b.s)) {
    const t = k[0] as Tipo, o = mapa.get(Number(k.slice(1))), p = dono.get(v.q);
    if (!o || o.st !== ESTADO_DO[t] || (t === "l" && o.limpa) || comecou.has(k) || (v.ate != null && x.agora >= v.ate * DIA + FIM)) continue;
    // Passou da hora e ninguém começou: vale o primeiro horário a partir de agora.
    const s = Math.max(v.s, x.agora), r = p && encaixa(p, s, tempoDe(t, o, x.regras), x.cal, tipoNaJanela(p, t));
    const cabe = r && (v.s < x.agora || r.s === s) && !(por[v.q] ?? []).some(([a, b]) => r.s < b && r.e > a);
    if (cabe) { ativos[k] = { q: v.q, ...r }; (por[v.q] ??= []).push([r.s, r.e]); } else suspensos.push(k);
  }
  return { ativos, suspensos };
}

/** O PCP passou na frente = 1, logo depois do cliente que espera na loja. */
const ordemOrc = (o: Os) => (o.orc?.nivel === 0 ? 0 : o.prioridade ? 1 : o.orc?.nivel ?? 3);
/** O outro técnico só assume um orçamento comum se ele sair pelo menos isto antes: a agenda não fica trocando à toa. */
const GANHO_ORC = 60;
export function programar(x: Entrada): Plano {
  const mapa = new Map(x.os.map((o) => [o.id, o]));
  const tec = x.equipe.filter((p) => p.papel === "tecnico"), aux = x.equipe.filter((p) => p.papel === "auxiliar");
  const dono = new Map(x.equipe.map((p) => [p.id, p]));
  const dur = (j: Trabalho) => tempoDe(j.t, mapa.get(j.id) ?? { porte: "media", demolidor: false }, x.regras);
  const cur = new Map(x.emCurso.map((c) => [c.pessoa, c]));
  const ocupadas = new Set(x.emCurso.map((c) => chaveTrab(c.t, c.id)));
  const libera = new Map<number, number>(); // previsão: a montagem só começa depois da lavagem

  const fixos: Record<string, Slot[]> = {};
  for (const [k, v] of Object.entries(cadeados(x).ativos)) {
    const j = trab(k[0] as Tipo, Number(k.slice(1)));
    (fixos[v.q] ??= []).push({ ...j, ...v, fazendo: false, preso: true });
    ocupadas.add(k);
    if (x.prever && j.t === "l") libera.set(j.id, v.e);
  }
  /** Cada trabalho no primeiro horário livre da pessoa: enche os buracos que os cadeados deixam. */
  const correr = (q: string, lista: Trabalho[]): Slot[] => {
    const p = dono.get(q)!, cheios: { s: number; e: number }[] = [...(fixos[q] ?? [])];
    // Onde o último trabalho do mesmo tamanho coube: antes disso não há lugar para outro igual.
    const ponta = new Map<string, number>();
    const depoisDe = (t: number) => { let i = cheios.length; while (i > 0 && cheios[i - 1].e > t) i--; return i; };
    const ocupar = (r: { s: number; e: number }) => cheios.splice(depoisDe(r.s), 0, r);
    const vago = (desde: number, d: number, tipo: Tipo | undefined) => {
      const k = `${d}${tipo ?? ""}`, ini = Math.max(desde, ponta.get(k) ?? 0);
      let r = encaixa(p, ini, d, x.cal, tipo);
      for (let i = depoisDe(r.s); i < cheios.length && cheios[i].s < r.e; i++) if (r.s < cheios[i].e) r = encaixa(p, cheios[i].e, d, x.cal, tipo);
      if (desde <= x.agora) ponta.set(k, r.s);
      return r;
    };
    return lista.map((j) => {
      const c = cur.get(q), tipo = tipoNaJanela(p, j.t);
      const feito = c && chaveTrab(c.t, c.id) === j.k ? { s: c.inicio, e: Math.max(terminaEm(p, c.inicio, dur(j), x.cal, tipo), x.agora) } : null;
      const r = feito ?? vago(Math.max(x.agora, j.t === "m" ? libera.get(j.id) ?? 0 : 0), dur(j), tipo);
      ocupar(r);
      return { ...j, q, ...r, fazendo: Boolean(feito) };
    });
  };
  const urgencia = (a: Os, b: Os) => Number(b.prioridade) - Number(a.prioridade)
    || (limite(a, x.cal) ?? Infinity) - (limite(b, x.cal) ?? Infinity) || porFila(a, b) || 0;
  // Infinity - Infinity = NaN: cai no desempate pela data.
  const pri = (a: Os, b: Os) => { const u = urgencia(a, b); return Number.isNaN(u) ? porFila(a, b) : u; };
  const livre = (t: Tipo) => (o: Os) => !ocupadas.has(chaveTrab(t, o.id));

  const orcs = x.os.filter((o) => o.st === "orcar").filter(livre("o"))
    .sort((a, b) => ordemOrc(a) - ordemOrc(b) || (ordemOrc(a) === 3 ? (b.orc?.pontos ?? 0) - (a.orc?.pontos ?? 0) : 0) || chaveFila(a) - chaveFila(b) || (a.entrada ?? "").localeCompare(b.entrada ?? "") || a.id - b.id)
    .map((o) => trab("o", o.id));
  const montar = x.os.filter((o) => o.st === "oficina" || (x.prever && o.st === "separar")).filter(livre("m")).sort(pri);
  const lavar = x.os.filter((o) => o.st === "separar" && !o.limpa).filter(livre("l"))
    .sort((a, b) => Number(Boolean(b.lavarAntes)) - Number(Boolean(a.lavarAntes)) || Number(b.esperaLavar) - Number(a.esperaLavar) || pri(a, b));
  const remontar = x.os.filter((o) => o.st === "remontar" && !esperaRemontar(o, x.agora)).filter(livre("r")).sort(pri);

  const fila: Record<string, Trabalho[]> = {};
  const emCursoDe = (q: string) => { const c = cur.get(q); return c ? [trab(c.t, c.id)] : []; };
  const hoje = diaDe(x.agora);
  // Janderson é o primeiro da equipe: a preferência é dele. Orçamentos num bloco só, com um técnico: quem já começou a orçar continua.
  const donoOrc = tec.find((p) => cur.get(p.id)?.t === "o") ?? tec.find((p) => janelas(p, hoje, x.cal).some(([, b]) => b > x.agora)) ?? tec[0];

  const somaAtraso = (l: Slot[]) => l.reduce((s, j) => s + atraso(j, x, mapa), 0);

  for (const [i, p] of aux.entries()) {
    // Limpeza é prioridade; remontagem encaixa depois e passa na frente se fosse atrasar.
    // A que já venceu não tem prazo a salvar: não segura a lavagem das aprovadas.
    const meu = <T,>(l: T[]) => l.filter((_, n) => n % aux.length === i);
    let antes = meu(remontar).filter((o) => o.prioridade), depois = meu(remontar).filter((o) => !o.prioridade);
    const seq = () => [...emCursoDe(p.id), ...antes.map((o) => trab("r", o.id)), ...meu(lavar).map((o) => trab("l", o.id)), ...depois.map((o) => trab("r", o.id))];
    for (let volta = 0; volta < remontar.length; volta++) {
      const tarde = correr(p.id, seq()).find((j) => j.t === "r" && atraso(j, x, mapa) > 0 && depois.some((o) => o.id === j.id && (limite(o, x.cal) ?? Infinity) > x.agora));
      if (!tarde) break;
      antes = [...antes, mapa.get(tarde.id)!];
      depois = depois.filter((o) => o.id !== tarde.id);
    }
    fila[p.id] = seq();
    if (x.prever) for (const s of correr(p.id, fila[p.id])) if (s.t === "l") libera.set(s.id, s.e);
  }
  const f = new Map(tec.map((p) => [p.id, { a: [] as Trabalho[], d: [] as Trabalho[] }]));
  // Cliente esperando na loja: prioridade zero, antes até da montagem. Nunca tira ninguém do que já começou.
  const naLoja = new Set(orcs.filter((j) => mapa.get(j.id)!.orc?.nivel === 0).map((j) => j.k));
  const ajuda = new Map(tec.map((p) => [p.id, { a: [] as Trabalho[], d: [] as Trabalho[] }]));
  const seq = (q: string) => {
    const meus = q === donoOrc?.id ? orcs : [], m = f.get(q)!, y = ajuda.get(q)!;
    return [...emCursoDe(q), ...meus.filter((j) => naLoja.has(j.k)), ...y.a, ...m.a, ...meus.filter((j) => !naLoja.has(j.k)), ...m.d, ...y.d];
  };
  const custoDe = new Map(tec.map((p) => [p.id, somaAtraso(correr(p.id, seq(p.id)))]));
  for (const o of montar) {
    const j = trab("m", o.id), lim = limite(o, x.cal);
    const apertada = o.prioridade || (lim != null && lim <= x.agora);
    let m: { k: number; q: string; b: "a" | "d"; custo: number } | null = null;
    for (const p of tec) {
      for (const b of ["a", "d"] as const) {
        const lado = f.get(p.id)!;
        lado[b].push(j);
        const l = correr(p.id, seq(p.id));
        lado[b].pop();
        const custo = somaAtraso(l);
        const temOrc = p.id === donoOrc?.id && orcs.length > 0;
        const k = (custo - custoDe.get(p.id)! + (b === "d" && temOrc && apertada ? 1e5 : 0)) * 1e6
          // Não quebrar a sequência dos orçamentos à toa.
          + (b === "a" && temOrc && !apertada ? 2000 : 0) + (l.find((s) => s.k === j.k)!.e - x.agora);
        if (!m || k < m.k) m = { k, q: p.id, b, custo };
      }
    }
    if (m) { f.get(m.q)![m.b].push(j); custoDe.set(m.q, m.custo); }
  }
  // O outro técnico ajuda nos orçamentos (gestor, 01/01/2027, itens 4 e 5) se nenhuma entrega atrasa por isso. Passa na
  // frente da montagem só pelo cliente na loja ou pela resposta prometida; os outros entram depois do que ele já tem.
  if (donoOrc) for (const j of [...orcs]) {
    const o = mapa.get(j.id)!, fim = (q: string) => correr(q, seq(q)).find((s) => s.k === j.k)!.e, aqui = fim(donoOrc.id);
    const frente = naLoja.has(j.k) || vaiEsperar(o, aqui, hoje), i = orcs.indexOf(j);
    let m: { q: string; b: "a" | "d"; e: number } | null = null;
    for (const p of tec) if (p !== donoOrc) for (const b of frente ? ["a", "d"] as const : ["d"] as const) {
      const lado = ajuda.get(p.id)![b];
      lado.push(j);
      const l = correr(p.id, seq(p.id)), e = l.find((s) => s.k === j.k)!.e;
      lado.pop();
      if (somaAtraso(l) <= somaAtraso(correr(p.id, seq(p.id))) && e + (frente ? 1 : GANHO_ORC) <= (m?.e ?? aqui)) m = { q: p.id, b, e };
    }
    if (m) { orcs.splice(i, 1); ajuda.get(m.q)![m.b].push(j); }
  }
  for (const p of tec) fila[p.id] = seq(p.id);

  // Primeiro enche até sexta. O que ficaria para depois do limite vai para o sábado do Gabriel, se couber (gestor, 25/12).
  const mapaLimite = (s: Slot) => limite(mapa.get(s.id)!, x.cal) ?? Infinity;
  const olhadas = new Set<string>();
  for (const g of aux) {
    for (;;) {
      const tarde = tec.flatMap((p) => correr(p.id, fila[p.id] ?? []))
        .filter((s) => s.t === "m" && !s.fazendo && !olhadas.has(s.k) && s.e > mapaLimite(s))
        .sort((a, b) => mapaLimite(a) - mapaLimite(b) || a.s - b.s)[0];
      if (!tarde) break;
      olhadas.add(tarde.k);
      const j = trab("m", tarde.id), teste = correr(g.id, [...(fila[g.id] ?? []), j]).at(-1)!;
      if (semana(diaDe(teste.s)) !== 6 || teste.e >= tarde.e) continue;
      fila[tarde.q] = fila[tarde.q].filter((y) => y.k !== tarde.k);
      fila[g.id] = [...(fila[g.id] ?? []), j];
    }
    olhadas.clear();
  }

  const por: Record<string, Slot[]> = {}, porOs: Plano["os"] = new Map();
  for (const p of x.equipe) {
    por[p.id] = [...correr(p.id, fila[p.id] ?? []), ...(fixos[p.id] ?? [])].sort((a, b) => a.s - b.s);
    for (const s of por[p.id]) porOs.set(s.id, { ...porOs.get(s.id), [s.t]: s });
  }
  return { por, os: porOs };
}

// ───────────── situação de cada OS ─────────────

export type Quadro = { x: Entrada; pl: Plano; pj: Plano };
export function montarQuadro(x: Entrada): Quadro {
  return { x, pl: programar({ ...x, prever: false }), pj: programar({ ...x, prever: true }) };
}

/** Por que a OS está crítica; "" = não está. */
export function critica(o: Os, q: Quadro): string {
  if (o.st === "pronta" || o.st === "orcar" || o.st === "impedida" || o.st === "congelada" || esperaRemontar(o, q.x.agora)) return "";
  if (o.st === "parada") return "conserto parado";
  const lim = limite(o, q.x.cal);
  if (lim == null) return "";
  if (lim <= q.x.agora) return "já devia estar pronta";
  const pl = q.pl.os.get(o.id);
  const fim = o.st === "remontar" ? pl?.r?.e : o.st === "oficina" ? pl?.m?.e : null;
  if (fim != null) return daTempo(o, fim, q.x.cal) ? "" : "não fica pronta a tempo";
  if (o.st !== "separar") return "";
  if (faltam(o).length && !o.semPecaOk && diaDe(lim) === diaDe(q.x.agora)) return "falta peça e precisa ficar pronta hoje";
  return daTempo(o, q.pj.os.get(o.id)?.m?.e ?? 0, q.x.cal) ? "" : "não fica pronta a tempo";
}

/** Fugiu do prazo: precisa de nova data, combinada pelo comercial com o cliente (gestor, 25/12). */
export function fugiuDoPrazo(o: Os, q: Quadro): boolean {
  const lim = limite(o, q.x.cal);
  // Pausada só entra aqui se o prazo dela já passou; antes disso fica no botão próprio.
  return o.st === "parada" ? lim != null && lim <= q.x.agora : critica(o, q) !== "";
}
/** O Bling manda vazio ou 0000-00-00 quando a OS está sem data prevista. */
export const semDataPrevista = (v: unknown): boolean => !v || String(v).startsWith("0000");
/** O pedido de nova data vale para a data atual: mudou a data no Bling, pode pedir outra vez. */
export const chaveAviso = (id: number, saida: string | null | undefined): string => `avisar:${id}:${saida || "sem"}`;

/** Cor do card em Aprovado/Cliente: tempo de trabalho até o limite. */
export type Nivel = "" | "n1" | "n2" | "cr";
export function nivel(o: Os, q: Quadro): Nivel {
  const lim = limite(o, q.x.cal);
  if (lim == null || o.st === "congelada") return "";
  if (critica(o, q)) return "cr";
  const p: Pessoa = { id: "", nome: "", papel: "tecnico", coordenador: false };
  let m = 0;
  for (let d = diaDe(q.x.agora); d <= diaDe(lim) && m <= 1100; d++) m += capacidade(p, d, q.x.cal, q.x.agora);
  return m <= 500 ? "n2" : m <= 1000 ? "n1" : "";
}

export type Tom = "" | "o" | "a" | "r";
export function situacao(o: Os, q: Quadro): { texto: string; tom: Tom; detalhe?: string } {
  const fazendo = q.x.emCurso.some((c) => c.id === o.id && c.t !== "l");
  const espera = esperaRemontar(o, q.x.agora);
  if (espera && !fazendo) return { texto: `Desmontada, ${espera}`, tom: "", detalhe: "não remontar" };
  if (o.st === "remontar") return { texto: fazendo ? "Remontando" : "Remontar", tom: "a" };
  if (o.st === "orcar") return { texto: fazendo ? "Orçando" : "A orçar", tom: "" };
  if (o.st === "pronta") return { texto: "Pronta", tom: "o" };
  if (o.st === "congelada") return { texto: "Congelada", tom: "", detalhe: o.gelo?.ate ? `volta ${nomeDia(diaDoIso(o.gelo.ate), diaDe(q.x.agora))}` : "até liberação manual" };
  if (o.st === "impedida") return { texto: "Impedida", tom: "r", detalhe: "não dá para executar" };
  if (o.st === "parada") return { texto: "Conserto parado", tom: "r" };
  if (o.st === "oficina") return fazendo ? { texto: "Montando", tom: "" } : completa(o) || !o.pecas.some((p) => p.sit !== "ok" && p.sit !== "") ? { texto: "Programada", tom: "" } : { texto: "Programada, peça a caminho", tom: "a" };
  if (o.esperaLavar) return { texto: "Só falta lavar", tom: "a", detalhe: "Gabriel avisado" };
  if (prontaParaOficina(o)) return { texto: "Pronta para a oficina", tom: "o" };
  if (aguardaNoBling(o)) return { texto: "Esperando peça", tom: "a", detalhe: "pelo Bling" };
  if (semVer(o) === o.pecas.length && o.pecas.length && o.sacola == null) return { texto: "Aprovada, a separar", tom: "a" };
  if (semVer(o)) return { texto: "Esperando peça", tom: "a", detalhe: `${semVer(o)} por conferir` };
  if (completa(o)) return { texto: o.pecas.length ? "Peças separadas" : "Sem peça para trocar", tom: "o", detalhe: o.limpa ? undefined : "falta lavar" };
  const lotes = [...new Set(faltam(o).map((p) => p.lote).filter(Boolean))];
  return { texto: "Esperando peça", tom: "a", detalhe: lotes.length ? `lote ${lotes.join(", ")}` : undefined };
}

export const NOME_SIT: Record<SitPeca, string> = {
  "": "a separar", ok: "na sacola", falta: "falta, a comprar", cotando: "em processo de compra", marcus: "esperando o Marcus", comprada: "comprada, a caminho",
};

/** A situação da peça em palavras. Aprovada sem pedido feito não está a caminho (gestor, 28/12/2026). */
export function textoSit(p: Pick<Peca, "sit" | "fornecedor" | "pedida">): string {
  if (p.sit !== "comprada" || p.pedida == null || !p.fornecedor) return NOME_SIT[p.sit];
  if (p.fornecedor === "Hunter") return "aprovada, falta tirar da máquina do Hunter";
  return p.pedida ? `pedida na ${p.fornecedor}, a caminho` : `aprovada, falta pedir na ${p.fornecedor}`;
}
/** Situação, lote e previsão: o mesmo texto na OS, na sacola e na separação. */
export const situacaoDaPeca = (p: Peca, agora?: number): string =>
  `${textoSit(p)}${p.lote ? `, lote ${p.lote}` : ""}${p.sit !== "comprada" || p.pedida === false ? "" : p.previsto && agora != null ? (p.previsto > agora ? `, chega ${quando(p.previsto, agora)}` : `, era para chegar ${quando(p.previsto, agora)}`) : p.chega ? `, prazo de ${p.chega}` : ""}`;

/** O que ainda segura a OS fora da montagem. */
export function travas(o: Os, q: Quadro): string[] {
  const l: string[] = [], f = faltam(o);
  if (aguardaNoBling(o)) l.push("Esperando peça, pelo Bling");
  else if (o.pecas.length && semVer(o) === o.pecas.length) l.push("Falta separar as peças");
  else if (f.length && !o.semPecaOk) l.push(`Falta${f.length > 1 ? "m" : ""} ${f.length} peça${f.length > 1 ? "s" : ""}: ${textoSit(f[0])}`);
  const lav = q.pl.os.get(o.id)?.l;
  if (!o.limpa) l.push(`Falta lavar${lav ? `: programada ${quando(lav.s, q.x.agora)}` : ""}`);
  return l;
}

// ───────────── sugestões ─────────────

export type AcaoSugerida = "mandar" | "resolver" | "avisar" | "separar" | "comprar" | "lembrar" | "liberar" | "data";
export type Sugestao = { id: number; n: string; acao: AcaoSugerida; texto: string; botao: string; urgente: boolean; lote: number | null };
const lista = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}` : l[0] ?? "");

/**
 * O que fazer agora, a mais apertada primeiro. Regras fixas (sem custo de IA). `avisadas` = OS em que
 * o consultor já foi avisado do prazo.
 */
export function sugerir(q: Quadro, avisadas: ReadonlySet<number> = new Set()): Sugestao[] {
  const { agora, cal } = q.x, hoje = diaDe(agora);
  const l: (Sugestao & { ordem: number; o: Os })[] = [];
  for (const o of q.x.os) {
    if (!["separar", "oficina", "parada"].includes(o.st)) continue;
    const lim = limite(o, cal);
    if (lim == null) {
      if (o.saida) continue; // tem data, esperando decisão: aparece no quadro do prazo
      if (o.st === "separar") l.push({ id: o.id, n: o.n, o, ordem: Number.MAX_SAFE_INTEGER, acao: "data", texto: "está aprovada sem data de saída no Bling.", botao: "Avisar", urgente: false, lote: null });
      continue;
    }
    const hojeMesmo = lim <= hoje * DIA + FIM, amanha = lim <= primeiroUtilDepois(hoje, cal) * DIA + FIM;
    const por = (acao: AcaoSugerida, texto: string, botao: string, folgaMin: number, lote: number | null = null) =>
      l.push({ id: o.id, n: o.n, o, ordem: lim - folgaMin, acao, texto, botao, urgente: hojeMesmo || Boolean(critica(o, q)), lote });
    const f = faltam(o);
    if (prontaParaOficina(o)) { por("mandar", "já está pronta. Falta entregar à oficina.", "Entregar", 30); continue; }
    if (o.st === "parada") { if (amanha) por("resolver", "está com o conserto parado.", "Resolver", 20); continue; }
    // Perder a meta das 17h sem o cliente esperar é problema do PCP, não do consultor (gestor, 26/12).
    if (!avisadas.has(o.id) && vaiEsperar(o, fimDe(q.pj, o.id) ?? fimDe(q.pl, o.id), hoje) && (o.st !== "separar" || diaDoIso(o.saida!) >= hoje)) { por("avisar", "não fica pronta antes de o cliente chegar. O consultor precisa falar com ele.", "Avisar", 60); continue; }
    if (o.st === "oficina" || !amanha) continue;
    if (aguardaNoBling(o)) { por("separar", "espera peça, pelo Bling. Conferir o que já chegou.", "Conferir", 40); continue; }
    if (semVer(o)) { por("separar", lim <= agora ? "está atrasada. Separar as peças primeiro." : hojeMesmo ? "separar agora, para montar ainda hoje." : "separar hoje, para não apertar amanhã.", "Separar", 40); continue; }
    const comprar = f.filter((p) => p.sit === "falta" || p.sit === "cotando");
    if (comprar.length) { por("comprar", `falta ${lista(comprar.map((p) => p.nome.toLowerCase()))}. Pedir preço agora${hojeMesmo ? " em quem entrega hoje" : ""}.`, "Comprar", 25, comprar[0].lote); continue; }
    const marcus = f.find((p) => p.sit === "marcus");
    if (marcus) { por("lembrar", "a compra espera a aprovação do Marcus.", "Lembrar", 15, marcus.lote); continue; }
    if (f.length && o.limpa && !o.semPecaOk && hojeMesmo) por("liberar", `falta chegar ${lista(f.map((p) => p.nome.toLowerCase()))}. Dá para começar a montar antes.`, "Liberar", 0);
  }
  return l.sort((a, b) => a.ordem - b.ordem || porSaida(a.o, b.o)).map((s) => ({ id: s.id, n: s.n, acao: s.acao, texto: s.texto, botao: s.botao, urgente: s.urgente, lote: s.lote }));
}
function primeiroUtilDepois(d: number, cal: Calendario): number {
  for (let i = 0; i < 30; i++) if (util(++d, cal)) return d;
  return d;
}

/** OS recém-aprovada cuja data não dá: quem atrasa se ela passar na frente e a primeira data possível. */
export function conferirPrazo(o: Os, q: Quadro): { possivel: boolean; dia: number; atrasadas: { id: number; n: string }[] } | null {
  const lim = limite(o, q.x.cal), m = q.pj.os.get(o.id)?.m;
  if (lim == null || !m) return null;
  if (daTempo(o, m.e, q.x.cal)) return { possivel: true, dia: diaDoIso(o.saida!), atrasadas: [] };
  const mapa = new Map(q.x.os.map((y) => [y.id, y]));
  const antes = new Map(Object.values(q.pj.por).flat().map((j) => [j.k, atraso(j, q.x, mapa)]));
  const depois = programar({ ...q.x, prever: true, travas: {}, os: q.x.os.map((y) => (y.id === o.id ? { ...y, prioridade: true } : y)) });
  const ids = new Set(Object.values(depois.por).flat().filter((j) => j.id !== o.id && atraso(j, q.x, mapa) > (antes.get(j.k) ?? 0)).map((j) => j.id));
  return { possivel: false, dia: primeiraSaida(m.e, q.x.cal), atrasadas: [...ids].map((id) => ({ id, n: mapa.get(id)!.n })) };
}

/** Menor número de sacola livre (S1, S2...). */
export function sacolaLivre(usadas: Iterable<number>): number {
  const u = new Set(usadas);
  let n = 1;
  while (u.has(n)) n++;
  return n;
}

export const MOTIVOS_PARADA = ["Peça errada", "Falta peça", "Peça de má qualidade", "Orçamento com erro", "Outro"] as const;
export const MOTIVO_COM_PECA = new Set<string>(["Peça errada", "Falta peça", "Peça de má qualidade"]);
