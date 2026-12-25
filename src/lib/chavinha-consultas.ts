// Chavinha: perguntas naturais sobre listas de OS (gestor, 25/12/2026), sem IA. Lê a frase e monta UM
// filtro (situação, data de saída, quem). O servidor roda o filtro com as mesmas regras do Painel e do PCP.
// O que sobra da frase nunca é ignorado calado: vira nome, vira nota ou vira pergunta de volta.
// Puro: roda no navegador e nos testes (testes/chavinha-consultas.mts).
import { combinaMaquina } from "./busca-maquina.ts";
import type { Grupo } from "./oficina-visao.ts";

const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** `bling`: situação da OS no Bling. `grupo`: botão do Painel de OS do PCP, com a regra de lá. */
type Situacao = { chave: string; rotulo: string; fala: RegExp } & ({ bling: RegExp } | { grupo: Grupo });

/** Ordem importa: a frase mais específica vem antes ("não aprovada" antes de "aprovada"). */
export const SITUACOES: Situacao[] = [
  { chave: "nao_aprovada", rotulo: "Não aprovada", fala: /\bnao (foram |foi |estao |esta )?aprovad[ao]s?\b|\b(recusad|reprovad)[ao]s?\b/, bling: /^nao aprovad/ },
  { chave: "aguardando_aprovacao", rotulo: "Aguardando aprovação", fala: /\b(aguard|esper|falt)\w* (a |de |do cliente )?aprova(cao|r)\b( do cliente)?/, bling: /^aguardando aprovac/ },
  { chave: "aguardando_consultor", rotulo: "Aguardando consultor", fala: /\b(aguard|esper)\w* (o |pelo )?consultor\b/, bling: /^aguardando consultor/ },
  { chave: "liberada", rotulo: "Liberado para negociação", fala: /\bliberad[ao]s?\b( (para|pra|p\/)( a)? negocia\w+)?/, bling: /^liberad[ao] (para|p\/) negocia/ },
  { chave: "em_aberto", rotulo: "Em aberto", fala: /\bem aberto\b|\b(a|para|pra|falta|faltam|faltando) orcar\b/, bling: /^em aberto$/ },
  { chave: "componentes", rotulo: "Aguardando componentes", fala: /\baguardando componentes?\b/, bling: /^aguardando componente/ },
  { chave: "peca", rotulo: "Esperando peça", fala: /\b(aguard|esper|falt)\w* (a |as |de |por |chegar )?(a |as )?(pecas?|componentes?)\b|\bsem (a |as )?pecas?\b/, grupo: "peca" },
  { chave: "separar", rotulo: "A separar", fala: /\b(a|para|pra|falta|faltam|faltando) separar\b( (as )?pecas)?/, grupo: "separar" },
  { chave: "lavar", rotulo: "Falta lavar", fala: /\b(a|para|pra|falta|faltam|faltando|precisa|precisam|sem) (de )?(ser )?(lavar|lavagem|lavad[ao]s?|limpar|limpeza)\b|\bnao (foram |foi |estao |esta )?(lavad|limp)[ao]s?\b|\bsuj[ao]s?\b/, grupo: "lavar" },
  { chave: "prontas", rotulo: "Prontas para a oficina", fala: /\bprontas? (para|pra) (a )?(oficina|montar|montagem)\b/, grupo: "prontas" },
  { chave: "remontar", rotulo: "Remontar", fala: /\b((a|para|pra|falta|faltam) )?remontar\b|\bmontar (o )?equipamento\b/, grupo: "remontar" },
  { chave: "remontada", rotulo: "Remontado sem conserto", fala: /\bremontad[ao]s?\b( sem conserto)?/, bling: /^remontad/ },
  { chave: "consertar", rotulo: "Consertar equipamento", fala: /\bconsertar (o )?equipamento\b/, bling: /^consertar/ },
  { chave: "montagem", rotulo: "Montagem programada", fala: /\bmontagem( programada)?\b|\b((a|para|pra|falta|faltam) )montar\b|\bmontando\b|\bna oficina\b|\bem conserto\b/, grupo: "montagem" },
  { chave: "paradas", rotulo: "Pausada", fala: /\b(pausad|parad)[ao]s?\b/, grupo: "paradas" },
  { chave: "impedidas", rotulo: "Impedida", fala: /\bimpedid[ao]s?\b/, grupo: "impedidas" },
  { chave: "criticas", rotulo: "Críticas (fora do prazo)", fala: /\bcritic[ao]s?\b|\batrasad[ao]s?\b|\bfora do prazo\b/, grupo: "criticas" },
  { chave: "concluida", rotulo: "Serviço concluído", fala: /\bservicos? concluidos?\b|\bconcluid[ao]s?\b|\bprontas?\b/, bling: /^servico conclu/ },
  { chave: "aprovada", rotulo: "Aprovada", fala: /\baprovad[ao]s?\b/, bling: /^aprovad/ },
  { chave: "orcada", rotulo: "Orçada", fala: /\borcad[ao]s?\b/, bling: /^orcad/ },
];
export const situacaoPorChave = (chave: string) => SITUACOES.find((s) => s.chave === chave);

export const DIAS_SEMANA = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
/** "hoje", "amanha", "semana", "sem_data", dia da semana ou "dd/mm". */
export type Saida = string;
export const saidaValida = (s: unknown): s is Saida =>
  typeof s === "string" && (["hoje", "amanha", "semana", "sem_data", ...DIAS_SEMANA].includes(s) || /^\d{1,2}\/\d{1,2}$/.test(s));

/** O filtro. A IA (chavinha-ia.ts) só preenche estes mesmos campos: quem conta e lista é o sistema. */
export type Consulta = {
  situacoes: string[];
  /** true = qualquer uma das situações ("aprovadas e impedidas"); false = todas ao mesmo tempo ("aprovadas que falta lavar"). */
  qualquer: boolean;
  saida: Saida | null;
  /** Nome que sobrou na frase. Sem papel, o servidor vê se é da oficina ou cliente. */
  quem: { nome: string; papel: "oficina" | "cliente" | null; /** Cliente já escolhido num botão. */ chave?: string } | null;
  /** Marca, tipo ou modelo ("makita", "GBH 2-24"). */
  maquina?: string | null;
  /** Na situação de agora há pelo menos tantos dias. */
  minDias?: number | null;
  /** "tempo" = quem está há mais tempo na situação primeiro; padrão = pela data de saída. */
  ordem?: "saida" | "tempo";
};
export type Opcao = { texto: string; consulta?: Consulta };
export type LeituraConsulta =
  | { tipo: "consulta"; consulta: Consulta; nota: string | null }
  | { tipo: "perguntar"; texto: string; opcoes: string[] };

const DIA = "(hoje|amanha|(?:n?est?sa|n?esta) semana|(?:(?:na|no|n?esta|n?este|n?essa|n?esse|proxima|proximo) )?(?:domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[ -]feira)?|(?:(?:no )?dia )?\\d{1,2}\\/\\d{1,2})";
const VERBO_SAIDA = "\\b(?:sai|saem|sair|saira|sairao|saindo|saida|entregar|entrega|entregas|retirar|retirada|prazo|prevista|previstas)\\b";
const COM_SAIDA = new RegExp(`${VERBO_SAIDA}(?: (?:e|para|pra|a|de|em|no|na|ate|prevista))*? ${DIA}(?![\\w/])`);
const SEM_DATA = /\bsem (a |uma )?(data|previsao|prazo)( de (saida|entrega|retirada))?\b/;
const DA_OFICINA = /\b(com (o|a)|fila d[oa]|tecnic[oa]|na mao d[oa]|bancada d[oa]|programad[ao]s? (para|pra)( o| a)?)\b/;
const FECHADA = /\b(finalizad[ao]s?|entregues?|sucatas?|sem conserto|cancelad[ao]s?)\b/;
const NAO_FECHADA = /\bnao (foram |foi |estao |esta )?finalizad[ao]s?\b/g;
/** Palavras que só ligam a frase; o resto que sobrar é nome. */
const ENCHIMENTO = /\b(painel|bling|pcp|agora|momento|atualmente|data|previsao|prevista|fila|bancada|mao|tecnic[oa]|programad[ao]s?|total|numero|quantidade|sendo|foram|foi|estiver|estiverem|estejam|esteja|temos|deu|fazer|vai|vao|sai|saem|sair|separar|orcar|lavar|montar)\b/g;
const TEMPO_SOLTO = /\b(hoje|ontem|amanha|(essa|esta|nessa|nesta) semana|semana passada|(esse|este|nesse|neste) mes)\b/g;
const UNIAO = /^[\s,]*(e|ou|,)?\s*((as|os|a|o|em|com|tambem|ordens|maquinas)\s*)*$/;

export const SUGESTOES = ["OS em Aprovada", "Falta lavar", "Esperando peça", "Críticas", "O que sai amanhã"];

/**
 * Lê a pergunta sobre uma lista de OS. null = a frase não é sobre isso (segue para cliente ou "não entendi").
 * `sobrarNome` devolve o nome que resta no texto, sem as palavras comuns.
 */
export function entenderConsulta(texto: string, sobrarNome: (t: string) => string | null): LeituraConsulta | null {
  let t = semAcento(texto).replace(/[?!;:.]+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  const inteiro = t;
  t = t.replace(NAO_FECHADA, " ");

  let saida: Saida | null = null;
  const comDia = COM_SAIDA.exec(t);
  if (SEM_DATA.test(t)) { saida = "sem_data"; t = t.replace(SEM_DATA, " | "); }
  else if (comDia) {
    const d = comDia[1];
    saida = /semana/.test(d) ? "semana" : /\d/.test(d) ? d.replace(/^\D+/, "") : DIAS_SEMANA.find((s) => d.includes(s)) ?? d;
    t = t.replace(comDia[0], " | ");
  }

  // Cada situação encontrada sai da frase, para "não aprovadas" não virar também "aprovadas".
  const achadas: { chave: string; i: number; f: number }[] = [];
  for (const s of SITUACOES) {
    const m = s.fala.exec(t);
    if (!m) continue;
    achadas.push({ chave: s.chave, i: m.index, f: m.index + m[0].length });
    t = t.slice(0, m.index) + "|".repeat(m[0].length) + t.slice(m.index + m[0].length);
  }
  achadas.sort((a, b) => a.i - b.i);
  const qualquer = achadas.length > 1 && achadas.slice(1).every((a, n) => UNIAO.test(t.slice(achadas[n].f, a.i)));
  const oficina = DA_OFICINA.test(t);
  const cliente = /\bclientes?\b/.test(t);

  let resto = t.replace(/\|+/g, " ");
  const fechada = FECHADA.test(resto);
  const semVerbo = resto.replace(new RegExp(VERBO_SAIDA, "g"), " ");
  if (!achadas.length && !saida && !oficina) {
    if (semVerbo !== resto && !fechada && /^(o que|quais|quantas|tem|temos|que)\b/.test(inteiro) && !sobrarNome(semVerbo.replace(ENCHIMENTO, " "))) {
      return { tipo: "perguntar", texto: "Saída de que dia?", opcoes: ["O que sai hoje", "O que sai amanhã", "O que sai essa semana", "OS sem data de saída"] };
    }
    return fechada && !sobrarNome(resto.replace(FECHADA, " "))
      ? { tipo: "perguntar", texto: "Por enquanto eu só olho as OS que ainda não foram finalizadas. Quer ver alguma destas?", opcoes: SUGESTOES }
      : null;
  }
  // "que não estão…", "menos…", "exceto…": o contrário do que foi pedido seria pior do que perguntar.
  if (/\b(nao|menos|exceto|fora|nem|sem)\b/.test(resto) || fechada) {
    return { tipo: "perguntar", texto: "Não tenho certeza do que você quer deixar de fora. Escolha uma lista ou escreva de outro jeito:", opcoes: opcoesDe(achadas.map((a) => a.chave)) };
  }
  const solto = resto.match(TEMPO_SOLTO);
  resto = resto.replace(TEMPO_SOLTO, " ").replace(new RegExp(VERBO_SAIDA, "g"), " ").replace(ENCHIMENTO, " ");
  // O nome volta com a escrita original (acentos e maiúsculas).
  const nome = sobrarNome(resto);
  if (oficina && !nome && !achadas.length && !saida) return null;
  const original = nome && texto.normalize("NFC").split(/[^\p{L}\p{N}&'/.-]+/u).filter((p) => nome.split(" ").includes(semAcento(p).replace(/[.]+$/, ""))).join(" ").replace(/[.]+$/, "");
  return {
    tipo: "consulta",
    consulta: { situacoes: achadas.map((a) => a.chave), qualquer, saida, quem: nome ? { nome: original || nome, papel: cliente ? "cliente" : oficina ? "oficina" : null } : null },
    nota: solto && inteiro.length ? `É como está agora. Ainda não sei separar pelo dia em que mudou (${solto[0].replace("amanha", "amanhã").replace("mes", "mês")}).` : null,
  };
}

const opcoesDe = (chaves: string[]) => {
  const l = chaves.map((c) => fraseDaSituacao(c)).filter((x): x is string => Boolean(x));
  return l.length ? l : SUGESTOES;
};
/** Texto de botão que a própria entenderConsulta() entende. */
export const fraseDaSituacao = (chave: string): string | null => {
  const s = situacaoPorChave(chave);
  return s ? ("bling" in s ? `OS em ${s.rotulo}` : s.rotulo.replace(/ \(.*/, "")) : null;
};

/** Palavra com um erro de letra ("aprovda", "impedia"): a situação que ela parece, para sugerir. */
export function situacaoParecida(nome: string, umaLetra: (a: string, b: string) => boolean): string | null {
  const palavras: [string, string][] = [["aprovada", "aprovada"], ["impedida", "impedidas"], ["orcada", "orcada"], ["concluida", "concluida"], ["critica", "criticas"], ["pausada", "paradas"], ["atrasada", "criticas"], ["remontar", "remontar"], ["liberada", "liberada"]];
  for (const p of semAcento(nome).split(" ")) {
    const singular = p.replace(/s$/, "").replace(/o$/, "a");
    const a = palavras.find(([certa]) => singular.length >= 6 && umaLetra(singular, certa));
    if (a) return fraseDaSituacao(a[1]);
  }
  return null;
}

/** Datas (aaaa-mm-dd) que a saída pede, contando de `hoje`. Semana = de hoje até sábado. null = sem data. */
export function periodoDaSaida(s: Saida, hoje: string): { de: string; ate: string; texto: string } | null {
  if (s === "sem_data") return null;
  const base = new Date(`${hoje}T12:00:00Z`);
  const mais = (n: number) => new Date(base.getTime() + n * 86400000).toISOString().slice(0, 10);
  const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const um = (d: string, nome?: string) => ({ de: d, ate: d, texto: nome ? `${nome} (${br(d)})` : br(d) });
  if (s === "hoje") return um(hoje, "hoje");
  if (s === "amanha") return um(mais(1), "amanhã");
  const sem = base.getUTCDay();
  if (s === "semana") return { de: hoje, ate: mais(6 - sem), texto: `até sábado (${br(mais(6 - sem))})` };
  const i = DIAS_SEMANA.indexOf(s);
  if (i >= 0) return um(mais((i - sem + 7) % 7), ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][i]);
  // dd/mm: o ano que deixa a data mais perto de hoje (em dezembro, "05/01" é do ano que vem).
  const [dd, mm] = s.split("/").map((x) => x.padStart(2, "0"));
  const ano = Number(hoje.slice(0, 4));
  const perto = [ano - 1, ano, ano + 1].map((a) => `${a}-${mm}-${dd}`).filter((d) => { const x = new Date(`${d}T12:00:00Z`); return !Number.isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d; })
    .sort((a, b) => Math.abs(Date.parse(a) - Date.parse(hoje)) - Math.abs(Date.parse(b) - Date.parse(hoje)))[0];
  return um(perto ?? "9999-12-31", perto ? undefined : s);
}

export type OsParaFiltrar = { situacao: string; grupos: readonly string[]; saida: string | null; maquina?: string; dias?: number | null };
type Filtros = Pick<Consulta, "situacoes" | "qualquer" | "saida" | "maquina" | "minDias">;
/** A OS entra no filtro de situação e de saída? */
export function entraNaConsulta(o: OsParaFiltrar, c: Filtros, hoje: string): boolean {
  const bate = (chave: string) => {
    const s = situacaoPorChave(chave);
    return Boolean(s) && ("bling" in s! ? s.bling.test(semAcento(o.situacao)) : o.grupos.includes((s as { grupo: string }).grupo));
  };
  if (c.situacoes.length && !(c.qualquer ? c.situacoes.some(bate) : c.situacoes.every(bate))) return false;
  if (c.maquina && !combinaMaquina(c.maquina)(o.maquina ?? "")) return false;
  if (c.minDias && !((o.dias ?? -1) >= c.minDias)) return false;
  if (!c.saida) return true;
  const p = periodoDaSaida(c.saida, hoje);
  return p ? o.saida != null && o.saida >= p.de && o.saida <= p.ate : o.saida == null;
}

/** "São 12 OS em Aprovada, com saída amanhã (26/12), de Bertolini:" */
export function fraseDaLista(qtd: number, c: Filtros, hoje: string, de: string | null, mostro = qtd): string {
  const sit = c.situacoes.map((x) => situacaoPorChave(x)!.rotulo).join(c.qualquer ? " ou " : " e também ");
  const p = c.saida ? periodoDaSaida(c.saida, hoje) : null;
  const partes = [sit && ` em ${sit}`, c.saida && (p ? `${sit ? "," : ""} com saída ${/^\d/.test(p.texto) ? "em " : ""}${p.texto}` : `${sit ? "," : ""} sem data de saída`), c.maquina && `${sit || c.saida ? "," : ""} de máquina "${c.maquina}"`, c.minDias && `, há ${c.minDias} dias ou mais`, de && `, ${de}`].filter(Boolean).join("");
  if (!qtd) return `Nenhuma OS${partes} agora.`;
  return `${qtd === 1 ? "É 1 OS" : `São ${qtd} OS`}${partes}${mostro < qtd ? `. Mostro as ${mostro} primeiras` : ""}:`;
}

/** Consulta que chega de fora (navegador ou IA): só passa o que existe. null = nada para filtrar. */
export function lerConsulta(v: unknown): Consulta | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const texto = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/[^\p{L}\p{N} .&'/-]/gu, "").replace(/\s+/g, " ").trim().slice(0, max) : "");
  const situacoes = [...new Set((Array.isArray(o.situacoes) ? o.situacoes : []).map(String))].filter((x) => situacaoPorChave(x)).slice(0, 6);
  const q = (o.quem && typeof o.quem === "object" ? o.quem : {}) as Record<string, unknown>;
  const nome = texto(q.nome, 120), dias = Math.round(Number(o.minDias));
  const c: Consulta = {
    situacoes, qualquer: situacoes.length > 1 && o.qualquer === true, saida: saidaValida(o.saida) ? o.saida : null,
    quem: nome ? { nome, papel: q.papel === "oficina" || q.papel === "cliente" ? q.papel : null, ...(typeof q.chave === "string" ? { chave: q.chave.slice(0, 200) } : {}) } : null,
    maquina: texto(o.maquina, 60) || null, minDias: dias >= 1 && dias <= 3650 ? dias : null, ordem: o.ordem === "tempo" ? "tempo" : "saida",
  };
  return c.situacoes.length || c.saida || c.quem || c.maquina || c.minDias ? c : null;
}
