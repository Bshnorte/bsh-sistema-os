// Hunter (pedaço 3; spec v0.8 aprovada pelo gestor em 09/12/2026).
// Sugere peças e máquinas paradas na loja para reaproveitar, para comprar menos.
// É só uma LISTA SUGESTIVA: nada dá baixa em estoque e nada vai ao Bling.
//
// Regras (gestor, 09/12):
// - Doadoras na ordem: 1 Montar equipamento, 2 Orçada, 3 Remontado sem conserto,
//   4 Não aprovada, 5 Aguardando aprovação, 6 Sucata e teste (prioridadeNaLoja).
// - Sem prazo mínimo parada: a tela mostra os dias e o gestor decide.
// - Peça "boa provável" = a peça NÃO foi orçada (pedida para troca) naquela OS.
// - Máquina base = a mais barata de consertar (menor total da OS).
// - Usar o MENOR número de doadoras; a situação desempata.
//
// Busca de máquinas (gestor, 21/12/2026), 3 jeitos: modelo + tensão, função + tensão
// ou código da peça. 110V e 127V são a mesma coisa (o nome padrão grava sempre "127V").

import { chaveBusca } from "./busca-maquina.ts";

export type PecaOrcada = { codigo: string; nome: string; quantidade: number; valor: number };

export type MaquinaNaLoja = {
  os: number;
  numero: string;
  situacao: string;
  prioridade: number;
  dias: number | null;
  tensao: string;
  total: number | null;
  pecas: PecaOrcada[];
};

/** Chave de uma peça usada: "os|codigo". */
export const chaveUsada = (os: number, codigo: string) => `${os}|${codigo.trim()}`;

type ParaOrdenar = Pick<MaquinaNaLoja, "os" | "prioridade" | "dias" | "total">;

/** Ordem das doadoras: situação (1 a 6) e, dentro dela, a parada há mais tempo. */
export function ordemDoadora(a: ParaOrdenar, b: ParaOrdenar): number {
  return a.prioridade - b.prioridade || (b.dias ?? -1) - (a.dias ?? -1) || a.os - b.os;
}

/** A tensão serve? Sem filtro, qualquer uma; tensão desconhecida serve, mas a tela avisa. */
export function tensaoServe(tensaoMaquina: string, filtro: string): boolean {
  return !filtro || !tensaoMaquina || tensaoMaquina === filtro;
}

/**
 * Bases possíveis: na ordem das situações (Montar primeiro, sucata e teste por último) e, dentro de
 * cada uma, a mais barata de consertar; OS sem valor no fim da sua situação. Só pelo valor, as sucatas
 * (mais de 80% das máquinas) enchiam a tela e escondiam as outras (gestor, 22/12/2026).
 */
export function basesPorValor<T extends ParaOrdenar>(maquinas: T[]): T[] {
  const valor = (m: T) => (m.total && m.total > 0 ? m.total : Number.MAX_VALUE);
  return [...maquinas].sort((a, b) => a.prioridade - b.prioridade || valor(a) - valor(b) || ordemDoadora(a, b));
}

export type Doacao = { doadora: MaquinaNaLoja; pecas: PecaOrcada[] };
export type Plano = {
  base: MaquinaNaLoja;
  precisa: PecaOrcada[];
  jaTiradas: PecaOrcada[];
  doacoes: Doacao[];
  comprar: PecaOrcada[];
  economia: number;
};

/**
 * Modo Máquina: monta a base com o menor número de doadoras.
 * A cada passo escolhe a doadora que cobre mais peças que faltam
 * (empate: situação, depois a parada há mais tempo). O que sobra = comprar.
 * Peças que o gestor já marcou como tiradas PARA esta base não entram como falta.
 */
export function planoMaquina(
  base: MaquinaNaLoja,
  maquinas: MaquinaNaLoja[],
  usadas: Set<string>,
  paraEstaBase: Set<string> = new Set(),
  tensao = "",
): Plano {
  const precisaTudo = unicas(base.pecas);
  const jaTiradas = precisaTudo.filter((p) => paraEstaBase.has(p.codigo));
  let faltam = precisaTudo.filter((p) => !paraEstaBase.has(p.codigo));
  const candidatas = maquinas.filter((m) => m.os !== base.os && tensaoServe(m.tensao, tensao));
  const cobre = (m: MaquinaNaLoja, lista: PecaOrcada[]) =>
    lista.filter((p) => !m.pecas.some((q) => q.codigo === p.codigo) && !usadas.has(chaveUsada(m.os, p.codigo)));

  const doacoes: Doacao[] = [];
  const restantes = [...candidatas];
  while (faltam.length > 0) {
    let melhor: { m: MaquinaNaLoja; pecas: PecaOrcada[] } | null = null;
    for (const m of restantes) {
      const pecas = cobre(m, faltam);
      if (pecas.length === 0) continue;
      if (!melhor || pecas.length > melhor.pecas.length || (pecas.length === melhor.pecas.length && ordemDoadora(m, melhor.m) < 0)) {
        melhor = { m, pecas };
      }
    }
    if (!melhor) break;
    doacoes.push({ doadora: melhor.m, pecas: melhor.pecas });
    restantes.splice(restantes.indexOf(melhor.m), 1);
    const tiradas = new Set(melhor.pecas.map((p) => p.codigo));
    faltam = faltam.filter((p) => !tiradas.has(p.codigo));
  }
  const economia = doacoes.reduce((s, d) => s + d.pecas.reduce((t, p) => t + p.valor * p.quantidade, 0), 0);
  return { base, precisa: precisaTudo, jaTiradas, doacoes, comprar: faltam, economia };
}

/** Junta linhas repetidas do mesmo código (soma a quantidade). */
function unicas(pecas: PecaOrcada[]): PecaOrcada[] {
  const m = new Map<string, PecaOrcada>();
  for (const p of pecas) {
    const atual = m.get(p.codigo);
    if (atual) atual.quantidade += p.quantidade;
    else m.set(p.codigo, { ...p });
  }
  return [...m.values()];
}

/** Dias desde a data (AAAA-MM-DD) até hoje. */
export function diasDesde(data: string | null | undefined, hoje = new Date()): number | null {
  if (!data) return null;
  const d = new Date(`${data.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.floor((hoje.getTime() - d.getTime()) / 86_400_000));
}

export const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Modelo comparado só por letras e números (GBH 2-24 D = GBH224D). */
export const chaveModelo = (m: string) => chaveBusca(m);

// Mesmo modelo escrito de outro jeito no nome padrão (conferido no banco em 17/12/2026).
const MESMO_MODELO: Record<string, string> = {
  GBH224: "GBH224D", GSR1000: "GSR1000SMART", GSR100SMART: "GSR1000SMART", GSR100SMARTE: "GSR1000SMART",
  GRS1000SMART: "GSR1000SMART", "1000": "GSR1000SMART", "850": "GWS850", "435FCT": "4350FCT", JV600: "JV0600",
  "4100NH3Z": "4100NH3", F0121859: "1859",
};

/** Chave que junta as grafias do mesmo modelo: "GBH 2-24", "gbh224d" e "GBH 2-24 D 127V" são o mesmo. */
export function familiaModelo(modelo: string): string {
  const semTensao = modelo.toUpperCase().replace(/(^|[^0-9])(110|127|220) ?V\b/g, "$1").replace(/\b\d+[.,]\d ?V\b/g, "");
  const k = chaveModelo(semTensao) || chaveModelo(modelo);
  return MESMO_MODELO[k] ?? k;
}

// Função da máquina para a busca. A ordem importa: a palavra escrita decide entre chave de
// impacto e parafusadeira; nas outras o código do modelo ajuda (o Bling chama HR2470 de "Martelo").
const FUNCOES: [string, string, RegExp][] = [
  ["lavadora", "Lavadora", /LAVADORA|LAVA[ -]?JATO|(^|[^A-Z])(GPO|GHP|AQT|HW\d)/],
  ["tico_tico", "Tico-tico", /TICO|(^|[^A-Z])(GST ?\d|JV\d)|(^|[^A-Z0-9])(4350|4329)/],
  ["chave_impacto", "Chave de impacto", /CHAVE (DE )?IMPACTO/],
  ["parafusadeira", "Parafusadeira", /PARAFUSADEIRA|PARAFUSADORA/],
  ["chave_impacto", "Chave de impacto", /(^|[^A-Z])(GDX|GDR|GDS|DTD|DTW|TD\d|TW\d)/],
  ["parafusadeira", "Parafusadeira", /(^|[^A-Z])(GSR|DHP|DDF|DF\d|M6501)/],
  ["martelete", "Martelete", /MARTELETE|PERFURADOR|(^|[^A-Z])(GBH ?[23]|HR\d|M870[01])/],
  ["martelo", "Martelo rompedor", /ROMPEDOR|DEMOLIDOR|MARTELO|(^|[^A-Z])(GBH|GSH|HM\d)/],
  ["serra_marmore", "Serra mármore", /MARMORE|(^|[^A-Z])(GDC|M?4100)/],
  ["serra_circular", "Serra circular", /SERRA CIRCULAR|(^|[^A-Z])(GKS|5007|HS\d|M580[12])/],
  ["esmerilhadeira", "Esmerilhadeira / lixadeira", /ESMERIL|LIXADEIRA|(^|[^A-Z])(GWS|GEX|GSS|GA\d|9557|9565|M9510|M9513|M9507)/],
  ["furadeira", "Furadeira", /FURADEIRA|(^|[^A-Z])(GSB|HP\d|M0801|6413)/],
];

const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export type Funcao = { chave: string; nome: string };

/** Função de uma máquina (martelete, tico-tico, serra mármore…). Fora da lista: a 1ª palavra escrita. */
export function funcaoDaMaquina(funcao: string, modelo: string): Funcao {
  const t = semAcento(`${funcao} ${modelo}`).toUpperCase();
  for (const [chave, nome, re] of FUNCOES) if (re.test(t)) return { chave, nome };
  const palavra = (funcao.trim().split(/\s+/)[0] ?? "").toLowerCase();
  if (!palavra) return { chave: "outra", nome: "Outras" };
  return { chave: `outra-${semAcento(palavra)}`, nome: palavra[0].toUpperCase() + palavra.slice(1) };
}

/** O valor que mais aparece (empate: o primeiro). */
export function maisComum(valores: string[]): string {
  const n = new Map<string, number>();
  for (const v of valores) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].reduce((a, b) => (b[1] > a[1] ? b : a), ["", 0] as [string, number])[0];
}

/** Dá a cada máquina a família do modelo (com um nome só) e uma função só por família. */
export function classificar<T extends { funcao: string; modelo: string }>(maquinas: T[]): (T & { familia: string; nomeModelo: string; tipo: Funcao })[] {
  const grupos = new Map<string, T[]>();
  for (const m of maquinas) {
    const f = familiaModelo(m.modelo);
    if (!f) continue; // sem modelo: não forma grupo
    grupos.set(f, [...(grupos.get(f) ?? []), m]);
  }
  const info = new Map<string, { nomeModelo: string; tipo: Funcao }>();
  for (const [f, lista] of grupos) {
    const tipos = lista.map((m) => funcaoDaMaquina(m.funcao, m.modelo));
    const chave = maisComum(tipos.map((t) => t.chave));
    info.set(f, { nomeModelo: maisComum(lista.map((m) => m.modelo)), tipo: tipos.find((t) => t.chave === chave)! });
  }
  return maquinas.map((m) => {
    const familia = familiaModelo(m.modelo);
    return { ...m, familia, ...(info.get(familia) ?? { nomeModelo: "", tipo: funcaoDaMaquina(m.funcao, m.modelo) }) };
  });
}

// ---------- busca pelo código da peça ----------

/** Código comparado só por letras e números (515356-3 = 5153563). */
export const chavePeca = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Jeitos em que o mesmo código pode estar gravado no Bling (a Makita usa traço antes do último). */
export function grafiasDoCodigo(codigos: string[]): string[] {
  const s = new Set<string>();
  for (const c of codigos) {
    const t = c.trim().toUpperCase();
    const k = chavePeca(t);
    if (!k) continue;
    s.add(t).add(k).add(`${k.slice(0, -1)}-${k.slice(-1)}`);
  }
  return [...s];
}

/** Peça que só serve em uma tensão, lida do nome ("INDUZIDO 127V"). Escova "127/220" serve nas duas. */
export function tensaoDaPeca(nome: string): "127V" | "220V" | "" {
  const t = semAcento(nome).toUpperCase();
  const eletrica = /INDUZIDO|ROTOR|ESTATOR|BOBINA|CAMPO|MODULO|INTERRUPTOR|CABO/.test(t);
  const tem = (n: string) => new RegExp(`(^|\\D)(${n})${eletrica ? "(\\D|$)" : " ?V"}`).test(t);
  const baixa = tem("110|127");
  const alta = tem("220");
  return baixa === alta ? "" : baixa ? "127V" : "220V";
}

/** Modelo da loja escrito no texto livre da OS, por palavras inteiras; o mais comprido vence. */
export function familiaNoTexto(texto: string, familias: Set<string>): string | null {
  const p = semAcento(texto).toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  let melhor: { familia: string; tam: number; fim: number } | null = null;
  for (let i = 0; i < p.length; i++) {
    let junto = "";
    for (let j = i; j < Math.min(p.length, i + 5); j++) {
      junto += p[j];
      if (junto.length < 4 || junto === "1000") continue;
      const f = familiaModelo(junto);
      if (familias.has(f) && (!melhor || junto.length > melhor.tam)) melhor = { familia: f, tam: junto.length, fim: j };
    }
  }
  if (!melhor) return null;
  // "GBH 2-24 DSE" não é "GBH 2-24 D": sufixo curto depois do modelo = outro modelo.
  const depois = p[melhor.fim + 1] ?? "";
  const outro = /^[A-Z]{1,3}$/.test(depois) && !["V", "DE", "DA", "DO", "COM", "SEM", "C", "S", "BIV"].includes(depois);
  return outro ? null : melhor.familia;
}

export type UsoNoModelo = {
  /** Tensões das vistas explodidas que trazem a peça ("" = vista sem 127/220). */
  comPeca: Set<string>;
  /** Tensões das vistas gravadas deste modelo, com ou sem a peça. */
  vistas: Set<string>;
  /** Tensões das OS em que a peça foi orçada neste modelo ("" = OS sem tensão). */
  orcada: Set<string>;
};

/**
 * A máquina usa a peça? A vista da mesma tensão ou uma OS da mesma tensão confirmam.
 * Vista da mesma tensão sem a peça descarta; sem vista dessa tensão, vale o nome da peça.
 */
export function maquinaUsaPeca(tensaoMaquina: string, uso: UsoNoModelo | undefined, tensaoPeca: string): boolean {
  if (!uso || (!uso.comPeca.size && !uso.orcada.size)) return false;
  if (!tensaoMaquina) return true;
  if (uso.comPeca.has(tensaoMaquina) || uso.comPeca.has("") || uso.orcada.has(tensaoMaquina)) return true;
  if (uso.vistas.has(tensaoMaquina)) return false;
  return !tensaoPeca || tensaoPeca === tensaoMaquina;
}

/** Separa as máquinas que usam a peça: boa provável, já pedida para troca e já tirada. */
export function separarPorPeca<T extends MaquinaNaLoja>(maquinas: T[], chaves: Set<string>, usadas: Set<string>) {
  const tirada = new Set([...usadas].filter((u) => chaves.has(chavePeca(u.slice(u.indexOf("|") + 1)))).map((u) => Number(u.slice(0, u.indexOf("|")))));
  const ordem = [...maquinas].sort(ordemDoadora);
  const pediu = (m: T) => m.pecas.some((p) => chaves.has(chavePeca(p.codigo)));
  return {
    tiradas: ordem.filter((m) => tirada.has(m.os)),
    pedidas: ordem.filter((m) => !tirada.has(m.os) && pediu(m)),
    boas: ordem.filter((m) => !tirada.has(m.os) && !pediu(m)),
  };
}
