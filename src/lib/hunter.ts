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
  const faltam = precisaTudo.filter((p) => !paraEstaBase.has(p.codigo));
  const candidatas = maquinas.filter((m) => m.os !== base.os && tensaoServe(m.tensao, tensao));
  const cobre = (m: MaquinaNaLoja, lista: PecaOrcada[]) =>
    lista.filter((p) => !m.pecas.some((q) => q.codigo === p.codigo) && !usadas.has(chaveUsada(m.os, p.codigo)));

  const plano = menorCombinacao(faltam.map((p) => p.codigo), candidatas.map((m) => ({ ...m, tem: cobre(m, faltam).map((p) => p.codigo) })));
  const porCodigo = new Map(faltam.map((p) => [p.codigo, p]));
  const doacoes = plano.doacoes.map((d) => ({ doadora: d.doadora as MaquinaNaLoja, pecas: d.codigos.map((c) => porCodigo.get(c)!) }));
  const economia = doacoes.reduce((s, d) => s + d.pecas.reduce((t, p) => t + p.valor * p.quantidade, 0), 0);
  return { base, precisa: precisaTudo, jaTiradas, doacoes, comprar: plano.comprar.map((c) => porCodigo.get(c)!), economia };
}

/**
 * Menor número de doadoras: a cada passo, a que tem mais peças das que faltam (empate: situação e a
 * parada há mais tempo). O que ninguém tem = comprar.
 */
export function menorCombinacao<D extends ParaOrdenar & { tem: string[] }>(codigos: string[], doadoras: D[]): { doacoes: { doadora: D; codigos: string[] }[]; comprar: string[] } {
  let faltam = [...codigos];
  const doacoes: { doadora: D; codigos: string[] }[] = [];
  const restantes = new Set(doadoras);
  while (faltam.length) {
    let melhor: { doadora: D; codigos: string[] } | null = null;
    for (const d of restantes) {
      const da = faltam.filter((c) => d.tem.includes(c));
      if (da.length && (!melhor || da.length > melhor.codigos.length || (da.length === melhor.codigos.length && ordemDoadora(d, melhor.doadora) < 0))) melhor = { doadora: d, codigos: da };
    }
    if (!melhor) break;
    doacoes.push(melhor);
    restantes.delete(melhor.doadora);
    const dadas = melhor.codigos;
    faltam = faltam.filter((c) => !dadas.includes(c));
  }
  return { doacoes, comprar: faltam };
}

/** Junta linhas repetidas do mesmo código (soma a quantidade). */
export function unicas(pecas: PecaOrcada[]): PecaOrcada[] {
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
  "4100NH3Z": "4100NH3", F0121859: "1859", "224D": "GBH224D", SMART1000: "GSR1000SMART", MO801: "M0801", MO901: "M0901",
};

/** Chave que junta as grafias do mesmo modelo: "GBH 2-24", "gbh224d" e "GBH 2-24 D 127V" são o mesmo. */
export function familiaModelo(modelo: string): string {
  const semTensao = modelo.toUpperCase().replace(/\bN[º°] ?\d+/g, "").replace(/(^|[^0-9])(110|127|220) ?V\b/g, "$1").replace(/\b\d+[.,]\d ?V\b/g, "");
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

const ELETRICA = /INDUZIDO|ROTOR|ESTATOR|BOBINA|CAMPO|MODULO|INTERRUPTOR|CABO/;

/** Peça que só serve em uma tensão, lida do nome ("INDUZIDO 127V"). Escova "127/220" serve nas duas. */
export function tensaoDaPeca(nome: string): "127V" | "220V" | "" {
  const t = semAcento(nome).toUpperCase();
  const eletrica = ELETRICA.test(t);
  const tem = (n: string) => new RegExp(`(^|\\D)(${n})${eletrica ? "(\\D|$)" : " ?V"}`).test(t);
  const baixa = tem("110|127");
  const alta = tem("220");
  return baixa === alta ? "" : baixa ? "127V" : "220V";
}

/**
 * A peça da doadora serve na máquina que está sendo montada? Peça com a tensão no nome só sai de
 * máquina dessa tensão; elétrica sem tensão no nome não sai de máquina de outra tensão.
 */
export function pecaServe(nome: string, tensaoDoadora: string, tensaoMaquina: string): boolean {
  if (!tensaoDoadora) return true;
  const daPeca = tensaoDaPeca(nome);
  if (daPeca) return daPeca === tensaoDoadora;
  const t = semAcento(nome).toUpperCase();
  const asDuas = /110|127/.test(t) && /220/.test(t);
  return !tensaoMaquina || tensaoDoadora === tensaoMaquina || asDuas || !ELETRICA.test(t) || /CABO/.test(t);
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

/** "127 V" gravado como modelo não é modelo. */
export const modeloSoTensao = (modelo: string) => /^\s*((110|127|220|230|bivolt)\s*v?|\d{1,2}([.,]\d)?\s*v)\s*$/i.test(modelo);

const NAO_CODIGO = new Set(["V", "VER", "DE", "DA", "DO", "COM", "SEM", "C", "S/", "BIV", "MM", "KG", "N", "NO", "BAT", "ROB", "TICO"]);

/** Código do modelo escrito na OS: "ESMERILHADEIRA GA7030C 127V" → "GA7030C"; "SERRA GKS 7 1/4" → "GKS 7-1-4". */
export function codigoNoTexto(texto: string): string {
  const p = semAcento(texto).toUpperCase().replace(/\bN[º°] ?\d+/g, " ").replace(/\b\d+([.,]\d)? ?(V(?!-\d)|AH|W|KG|MM)\b/g, " ")
    .split(/[^A-Z0-9]+/).filter(Boolean);
  const tensao = (t: string) => /^(110|127|220|230)$/.test(t);
  for (let i = 0; i < p.length; i++) {
    const letras = /^[A-Z]{1,4}$/.test(p[i]) && !NAO_CODIGO.has(p[i]) && /^\d/.test(p[i + 1] ?? "") && !tensao(p[i + 1]);
    if (!letras && (!/^([A-Z]{1,4}\d|\d{4})/.test(p[i]) || tensao(p[i]))) continue;
    let j = letras ? i + 1 : i;
    const numeros = [p[j]];
    // "GWS 20-230": aqui 230 é o tamanho do disco, não a tensão ("230V" já saiu acima).
    while (/^\d/.test(p[j + 1] ?? "") && (!tensao(p[j + 1]) || (p[j + 1] === "230" && /^\d{2}$/.test(p[j]))) && p[j + 1].length <= 4) numeros.push(p[++j]);
    const sufixo = /^[A-Z]{1,3}$/.test(p[j + 1] ?? "") && !NAO_CODIGO.has(p[j + 1]) ? ` ${p[j + 1]}` : "";
    return `${letras ? `${p[i]} ` : ""}${numeros.join("-")}${sufixo}`;
  }
  return "";
}

/**
 * Modelo certo da máquina: o que está ESCRITO na OS vale mais que o nome padrão. O nome padrão em
 * lote pegou o serviço lançado na OS, que muitas vezes é de outra máquina ("MARTELETE HR2630" com o
 * serviço do GBH 2-24 D), e "127 V" como modelo (conferido no sistema em 22/12/2026: 150 e 123 máquinas).
 */
export function modeloCerto(texto: string, modelo: string, familias: Set<string>): string {
  const gravado = modeloSoTensao(modelo) ? "" : modelo;
  const f = familiaModelo(gravado);
  if (f && chaveModelo(texto).includes(f)) return gravado;
  const conhecido = familiaNoTexto(texto, familias);
  if (conhecido) return conhecido === f ? gravado : conhecido;
  return codigoNoTexto(texto) || gravado;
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

/** "a04", "a-4", "a--04" e "A- 04" são a mesma prateleira "a-04"; textos livres ("chao", "sucata") ficam como estão. */
export function escreverLocal(texto: string): string {
  const t = texto.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 20);
  const m = /^([a-z])[\s-]*(\d{1,2})$/.exec(t);
  return m ? `${m[1]}-${m[2].padStart(2, "0")}` : t;
}

/** Cópia das localizações do Bling: uma linha por prateleira, "a-05=94991,94952". Devolve nº da OS -> prateleira. */
export function lerCopiaDeLocais(texto: string): Map<string, string> {
  const saida = new Map<string, string>();
  for (const linha of texto.split(/\r?\n/)) {
    const i = linha.lastIndexOf("=");
    const local = i > 0 ? escreverLocal(linha.slice(0, i)) : "";
    if (!local) continue;
    for (const n of linha.slice(i + 1).split(",")) if (/^\d{1,10}$/.test(n.trim())) saida.set(n.trim(), local);
  }
  return saida;
}

// ───────── peça doada nas observações internas da OS doadora (gestor, 25/12/2026) ─────────
// O número do conserto vai sem a sigla "OS": com ela, a conta de pagamentos juntaria as duas OS.
const inicioDoacao = (codigo: string) => `PECA DOADA ${codigo.trim().toUpperCase()} `;

export function linhaDoacao(d: { codigo: string; nome: string; destino: string | null; quando: string; quem: string }): string {
  const nome = d.nome.replace(/\s+/g, " ").trim().slice(0, 60);
  return `${inicioDoacao(d.codigo)}${nome ? `(${nome}) ` : ""}em ${d.quando}${d.destino ? `, usada no conserto ${d.destino}` : ""}, por ${d.quem.trim().split(" ")[0]}`;
}
const semLinha = (atual: string, codigo: string) => atual.split(/\r?\n/).filter((l) => !l.trim().toUpperCase().startsWith(inicioDoacao(codigo)));
/** Tira a linha da peça (desfazer). O resto do texto não muda. */
export const obsSemDoacao = (atual: string, codigo: string): string => {
  const l = semLinha(atual, codigo);
  return l.length === atual.split(/\r?\n/).length ? atual : l.join("\n");
};
/** Acrescenta a linha da peça; se a mesma peça já estava escrita, troca. */
export const obsComDoacao = (atual: string, codigo: string, linha: string): string => {
  const base = semLinha(atual, codigo).join("\n").replace(/\s+$/, "");
  return base ? `${base}\n${linha}` : linha;
};
