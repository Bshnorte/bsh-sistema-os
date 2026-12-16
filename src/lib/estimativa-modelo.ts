// Estimativa de gasto por modelo (conceito BSH Pulse; pedido do gestor em 16/12/2026).
// Só contas: sem banco e sem tela, para testar.
// Uso nos testes: node --experimental-strip-types testes/estimativa.mts
//
// De onde vêm os números: as OS do Bling copiadas no nosso banco (os_bling e
// os_bling_itens), com as regras do estudo "Fichas de problemas" de 16/12:
// * aprovadas: Finalizada, serviço concluído, Aprovada, Em andamento, aguardando peça,
//   Aguardando componentes, consertar equipamento;
// * recusadas: Finalizada sem conserto, Não aprovada, montar/remontar equipamento,
//   remontado sem conserto;
// * o resto (Em aberto, Orçada, garantia, teste, sucata...) não conta;
// * OS com total zero (garantia) ou de R$ 20 mil ou mais ficam fora;
// * "problema" = o bloco da máquina com mais valor de peças na OS, pelo nome da peça.

/** Mínimo de OS aprovadas do modelo para mostrar a estimativa. */
export const MINIMO_APROVADAS = 20;
/** Acima deste valor quase ninguém aprova: a linha fica vermelha (discreta) se o típico passar dele. */
export const VALOR_ALERTA = 700;
/** Marcadores (peças de R$ 100 mil etc.) ficam fora de tudo. */
export const TETO = 20000;
/** Meses de histórico usados (preço antigo puxa a faixa para baixo). */
export const MESES_HISTORICO = 24;

export const FAIXAS = [
  { chave: "ate200", rotulo: "até R$ 200", ate: 200 },
  { chave: "ate400", rotulo: "R$ 200 a 400", ate: 400 },
  { chave: "ate700", rotulo: "R$ 400 a 700", ate: VALOR_ALERTA },
  { chave: "acima700", rotulo: "acima de R$ 700", ate: Infinity },
] as const;

export type Problema = { nome: string; vezes: number; aprovacao: number; mediana: number | null };
export type Estimativa = {
  chave: string;
  modelo: string;
  aprovadas: number;
  recusadas: number;
  /** % das decididas que aprovaram. */
  aprovacao: number;
  /** Total das aprovadas: 1º quartil, mediana, 3º quartil (metade das OS fica entre p25 e p75). */
  p25: number | null;
  mediana: number | null;
  p75: number | null;
  medianaRecusada: number | null;
  /** Aprovação por faixa de valor (só faixas com 5 ou mais OS decididas). */
  faixas: { rotulo: string; n: number; aprovacao: number }[];
  /** Até 3 problemas mais comuns (sem "Sem peça lançada"). */
  problemas: Problema[];
  /** Período das OS usadas (aaaa-mm-dd). */
  de: string | null;
  ate: string | null;
};

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");
const normal = (t: string | null | undefined) => semAcento(String(t ?? "")).toLowerCase().replace(/\s+/g, " ").trim();

/** Chave do modelo: só letras e números, maiúsculas ("GBH 2-24 D" → "GBH224D"). */
export function chaveModelo(modelo: string | null | undefined): string {
  return semAcento(String(modelo ?? "")).toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Tira a tensão escrita junto do modelo ("GBH 2-24 D 127V" → "GBH 2-24 D"). */
export function modeloSemTensao(modelo: string): string {
  return modelo.replace(/(^|\s)(110|127|220)\s?V?(?=\s|$)|(^|\s)BIVOLT(?=\s|$)/gi, " ").replace(/\s+/g, " ").trim();
}

const APROVADAS = /^(finalizad[ao]|servico conclu\w*|aprovad[ao]|em andamento|aguardando peca|aguardando componentes?|consertar (o )?equipamento)$/;
const RECUSADAS = /(sem con[cs]erto|nao aprovad|(^|\s|re)montar (o )?equipamento|remontad)/;

/** "aprovada" | "recusada" | null (não decidida ou fora da conta). */
export function decisaoEstimativa(situacao: string | null | undefined): "aprovada" | "recusada" | null {
  const t = normal(situacao);
  if (RECUSADAS.test(t)) return "recusada";
  if (APROVADAS.test(t)) return "aprovada";
  return null;
}

// Blocos da máquina pelo nome da peça. A ordem importa: o primeiro que casa vale.
// "revisao" (escovas, rolamentos, anéis, molas...) entra em quase toda OS e não decide o problema.
const BLOCOS: { nome: string; re: RegExp }[] = [
  { nome: "Induzido", re: /induzid|rotor|armadura/ },
  { nome: "Estator", re: /estator|bobina de campo/ },
  { nome: "Porta-escovas", re: /porta.?escova|porta.?carv|guia da escova|suporte da escova/ },
  { nome: "Módulo eletrônico", re: /modulo|eletronic|placa (de )?circuito|placa eletr/ },
  { nome: "Bateria e carregador", re: /bateria|carregador/ },
  { nome: "Mecanismo de impacto", re: /impacto|golpeador|pistao|embolo|came\b|percussor|batedor|cilindro|\btubo\b/ },
  { nome: "Porta-ferramenta", re: /porta.?ferramenta|fixador da ferramenta|\bluva\b|mandril|porta.?chave|\bsds\b/ },
  { nome: "Engrenagens", re: /engrenage|pinhao|coroa|\beixo|mancal|flange|seletor|manipulo|embreagem|placa de aperto|caixa de engren/ },
  { nome: "Interruptor e cabo", re: /interruptor|gatilho|chave liga|\bcabo|plugue|\bplug\b|condutor|regulador|capacitor|filtro|botao/ },
  { nome: "Carcaça", re: /carcaca|\bbase\b|placa base|tampa|empunhadura|punho|alavanca|\btrava|capa\b|protetor/ },
  { nome: "Motor", re: /motor/ },
  { nome: "revisao", re: /escova|carvao|rolamento|\banel|o.?ring|mola|retentor|graxa|parafuso|arruela|feltro|vedac|porca|pino|bucha/ },
];

/** Bloco de uma peça pelo nome ("Induzido 127V" → "Induzido"). */
export function blocoDaPeca(nome: string | null | undefined): string {
  const t = normal(nome);
  return BLOCOS.find((b) => b.re.test(t))?.nome ?? "Outras peças";
}

export type PecaDaOs = { nome: string | null; quantidade: number | null; valor_unitario: number | null; desconto: number | null };

/** Problema da OS: o bloco com mais valor de peças; só peças de revisão → "Só revisão". */
export function problemaDaOs(pecas: PecaDaOs[]): string {
  if (pecas.length === 0) return "Sem peça lançada";
  const soma = new Map<string, number>();
  for (const p of pecas) {
    const b = blocoDaPeca(p.nome);
    if (b === "revisao") continue;
    const v = Math.max(0, (Number(p.quantidade ?? 1) || 1) * Number(p.valor_unitario ?? 0) - Number(p.desconto ?? 0));
    soma.set(b, (soma.get(b) ?? 0) + v + 0.0001); // peça de R$ 0 ainda conta como presente
  }
  if (soma.size === 0) return "Só revisão";
  return [...soma].sort((a, b) => b[1] - a[1])[0][0];
}

/** Percentil (0..1) de uma lista já ordenada, por interpolação. */
export function percentil(ordenada: number[], p: number): number | null {
  if (ordenada.length === 0) return null;
  const pos = (ordenada.length - 1) * p;
  const i = Math.floor(pos);
  const f = pos - i;
  return ordenada[i] + (ordenada[Math.min(i + 1, ordenada.length - 1)] - ordenada[i]) * f;
}

const arred = (v: number | null) => (v == null ? null : Math.round(v));
const pct = (a: number, n: number) => (n > 0 ? Math.round((a / n) * 100) : 0);

export type OsParaEstimativa = {
  modelo: string;
  situacao: string | null;
  total: number | string | null;
  data: string | null;
  pecas: PecaDaOs[];
};

/** Junta as OS por modelo e calcula a estimativa de cada um (todos os modelos, mesmo com poucas OS). */
export function montarEstimativas(oss: OsParaEstimativa[]): Estimativa[] {
  type Acum = {
    modelo: Map<string, number>; ap: number[]; rec: number[]; de: string | null; ate: string | null;
    faixas: Map<string, { a: number; n: number }>; probs: Map<string, { a: number; n: number; valores: number[] }>;
  };
  const porChave = new Map<string, Acum>();
  for (const o of oss) {
    const modelo = modeloSemTensao(String(o.modelo ?? "").trim().toUpperCase());
    const chave = chaveModelo(modelo);
    if (chave.length < 3) continue;
    const d = decisaoEstimativa(o.situacao);
    if (!d) continue;
    const total = Number(o.total);
    if (!Number.isFinite(total) || total <= 0 || total >= TETO) continue;
    const a = porChave.get(chave) ?? { modelo: new Map(), ap: [], rec: [], de: null, ate: null, faixas: new Map(), probs: new Map() };
    porChave.set(chave, a);
    a.modelo.set(modelo, (a.modelo.get(modelo) ?? 0) + 1);
    const aprovou = d === "aprovada";
    (aprovou ? a.ap : a.rec).push(total);
    if (o.data) {
      const dia = o.data.slice(0, 10);
      if (!a.de || dia < a.de) a.de = dia;
      if (!a.ate || dia > a.ate) a.ate = dia;
    }
    const faixa = FAIXAS.find((f) => total < f.ate)!.rotulo;
    const cf = a.faixas.get(faixa) ?? { a: 0, n: 0 };
    cf.n++;
    if (aprovou) cf.a++;
    a.faixas.set(faixa, cf);
    const prob = problemaDaOs(o.pecas);
    const cp = a.probs.get(prob) ?? { a: 0, n: 0, valores: [] };
    cp.n++;
    if (aprovou) { cp.a++; cp.valores.push(total); }
    a.probs.set(prob, cp);
  }

  const lista: Estimativa[] = [];
  for (const [chave, a] of porChave) {
    a.ap.sort((x, y) => x - y);
    a.rec.sort((x, y) => x - y);
    const nomeModelo = [...a.modelo].sort((x, y) => y[1] - x[1])[0][0];
    const problemas = [...a.probs]
      .filter(([nome, c]) => nome !== "Sem peça lançada" && nome !== "Outras peças" && c.n >= 5)
      .sort((x, y) => y[1].n - x[1].n)
      .slice(0, 3)
      .map(([nome, c]) => ({
        nome, vezes: c.n, aprovacao: pct(c.a, c.n),
        mediana: arred(percentil(c.valores.sort((x, y) => x - y), 0.5)),
      }));
    lista.push({
      chave,
      modelo: nomeModelo,
      aprovadas: a.ap.length,
      recusadas: a.rec.length,
      aprovacao: pct(a.ap.length, a.ap.length + a.rec.length),
      p25: arred(percentil(a.ap, 0.25)),
      mediana: arred(percentil(a.ap, 0.5)),
      p75: arred(percentil(a.ap, 0.75)),
      medianaRecusada: arred(percentil(a.rec, 0.5)),
      faixas: FAIXAS.map((f) => ({ rotulo: f.rotulo, c: a.faixas.get(f.rotulo) }))
        .filter((x) => x.c && x.c.n >= 5)
        .map((x) => ({ rotulo: x.rotulo, n: x.c!.n, aprovacao: pct(x.c!.a, x.c!.n) })),
      problemas,
      de: a.de,
      ate: a.ate,
    });
  }
  return lista.sort((x, y) => y.aprovadas - x.aprovadas);
}

/**
 * Qual estimativa vale para o que está escrito no modelo: a chave igual ou, se não
 * houver, a maior chave formada por palavras inteiras seguidas do texto
 * ("MARTELETE GBH 2-24 D 127V BOSCH" → GBH224D). "GBH 2-24 DSE" não pega a GBH224D
 * (a palavra "DSE" não fecha em "D"). Chave curta demais ou sem letra e número não conta.
 */
export function acharChave(chaves: readonly string[], texto: string): string | null {
  const t = chaveModelo(modeloSemTensao(texto.toUpperCase()));
  if (t.length < 3) return null;
  const conjunto = new Set(chaves);
  if (conjunto.has(t)) return t;
  const palavras = modeloSemTensao(texto.toUpperCase()).split(/\s+/).map(chaveModelo).filter(Boolean);
  let melhor: string | null = null;
  for (let i = 0; i < palavras.length; i++) {
    let junto = "";
    for (let k = i; k < palavras.length && junto.length < 80; k++) {
      junto += palavras[k];
      if (junto.length < 4 || !/[A-Z]/.test(junto) || !/\d/.test(junto)) continue;
      if (conjunto.has(junto) && (!melhor || junto.length > melhor.length)) melhor = junto;
    }
  }
  return melhor;
}

export const reaisCurto = (v: number | null) => (v == null ? "—" : `R$ ${Math.round(v).toLocaleString("pt-BR")}`);

/** Linha compacta: "GBH 2-24 D · R$ 215–440 · 86% aprovam". */
export function linhaCompacta(e: Estimativa): string {
  return `${e.modelo} · ${reaisCurto(e.p25)}–${(e.p75 ?? 0).toLocaleString("pt-BR")} · ${e.aprovacao}% aprovam`;
}

/** Vermelho discreto só quando o gasto típico de quem aprova passa de R$ 700. */
export function emAlerta(e: Estimativa): boolean {
  return (e.mediana ?? 0) > VALOR_ALERTA;
}

export function suficiente(e: Estimativa | null | undefined): e is Estimativa {
  return Boolean(e && e.aprovadas >= MINIMO_APROVADAS);
}
