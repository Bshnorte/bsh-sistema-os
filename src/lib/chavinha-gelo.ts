// Congelar OS falando com a Chavinha (gestor, 01/01/2027, item 11). Só entende a frase: quem grava é a mesma função do
// PCP, depois do toque em confirmar. Sem IA. O que faltar (dia ou motivo) fica em branco para a pessoa preencher.
import { nomeQueSobra, todasOsNoTexto, MAX_OS_POR_PERGUNTA } from "./chavinha.ts";
import { diaDe, diaDoIso, diaIso, semana } from "./oficina.ts";

const plano = (s: string) => [...s.normalize("NFC")].map((c) => c.normalize("NFD")[0].toLowerCase()).join("");

/** ate: dia em que volta, null = até alguém descongelar, undefined = não disse. */
export type PedidoGelo =
  | { acao: "congelar" | "prorrogar"; numeros: string[]; nome: string | null; ate: string | null | undefined; /** "Por mais 3 dias": conta do dia já marcado. */ mais?: number; motivo: string }
  | { acao: "descongelar"; numeros: string[]; nome: string | null }
  | { acao: "congeladas"; numeros: string[] }
  | { acao: "liberacoes"; numeros: string[] };

const SEMANA = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"], MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const NUM: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, dez: 10, quinze: 15 };
const MANUAL = /\b(ate (a |uma )?(liberacao( manual)?|segunda ordem|(eu |ele |ela |alguem |o \w+ )?(liberar|descongelar|avisar|mandar)\w*)|por tempo indeterminado|sem (data|prazo|dia)( definid[ao])?|(liberacao )?manual(mente)?)\b/;
const ANTES = "\\b(?:ate|para|pra|pro|volta|voltar)(?: [oa])?(?: n[oa])? (?:proxim[oa] )?";

type Achado = { ate?: string | null; dias?: number; i: number; f: number };
/** O dia dito na frase, sempre depois de hoje. Data que não existe não vale. */
export function diaNaFrase(t: string, hoje: number): Achado | null {
  const em = (m: RegExpMatchArray, r: Omit<Achado, "i" | "f">): Achado => ({ ...r, i: m.index!, f: m.index! + m[0].length });
  const manual = t.match(MANUAL);
  if (manual) return em(manual, { ate: null });
  const dia = (a: number, m: number, d: number) => { const iso = `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, n = Date.parse(iso) / 86400000; return Number.isNaN(n) || diaIso(n) !== iso ? null : n; };
  const [ano, mes] = diaIso(hoje).split("-").map(Number);
  const data = t.match(new RegExp(`${ANTES}(?:dia )?(\\d{1,2})(?:\\s?[/-]\\s?(\\d{1,2})(?:[/-](\\d{4}|\\d{2}))?| de (${MESES.join("|")})\\w*(?: de (\\d{4}))?)?(?![\\d:h])(?! (?:dias?|semanas?|mes|meses|horas?)\\b)`));
  if (data) {
    const d = Number(data[1]), m = data[2] ? Number(data[2]) : data[4] ? MESES.indexOf(data[4]) + 1 : 0, a = Number(data[3] ?? data[5] ?? 0);
    let n: number | null;
    if (m) { n = dia(a ? (a < 100 ? 2000 + a : a) : ano, m, d); if (!a && n != null && n <= hoje) n = dia(ano + 1, m, d); }
    else { n = dia(ano, mes, d); if (n == null || n <= hoje) n = dia(mes === 12 ? ano + 1 : ano, (mes % 12) + 1, d); }
    return n == null || n <= hoje ? null : em(data, { ate: diaIso(n) });
  }
  const am = t.match(new RegExp(`${ANTES}(depois de )?amanha\\b`));
  if (am) return em(am, { ate: diaIso(hoje + (am[1] ? 2 : 1)) });
  const sem = t.match(new RegExp(`${ANTES}(${SEMANA.join("|")})\\b(?:[- ]feira)?(?: que vem)?`));
  if (sem) return em(sem, { ate: diaIso(hoje + (((SEMANA.indexOf(sem[1]) - semana(hoje) + 6) % 7) + 1)) });
  const sq = t.match(new RegExp(`${ANTES}semana(?: que vem)?\\b`));
  if (sq) return em(sq, { ate: diaIso(hoje + (((1 - semana(hoje) + 6) % 7) + 1)) });
  const por = t.match(new RegExp(`\\b(?:por|durante|mais)(?: mais)? (\\d{1,3}|${Object.keys(NUM).join("|")}) (dias?|semanas?|mes|meses)\\b`));
  if (!por) return null;
  const q = Number(por[1]) || NUM[por[1]];
  return q ? em(por, { dias: q * (por[2].startsWith("dia") ? 1 : por[2].startsWith("sem") ? 7 : 30) }) : null;
}

const DE_GELO = /\b(des)?congel\w*|\bprorrog\w*|\b(estend|adi[ae]|aument|tir|remov|cancel|encerr|libera|mud)\w*|\bate\b|\bprazo\b|\bdata\b/g;

/** A frase é sobre congelar? null = não é. */
export function entenderGelo(texto: string, agora: number): PedidoGelo | null {
  const orig = texto.normalize("NFC"), t = plano(orig), hoje = diaDe(agora), numeros = todasOsNoTexto(orig).slice(0, MAX_OS_POR_PERGUNTA);
  if (!falaDeGelo(texto)) return null;
  const pergunta = /^\W*(chavinha\W+)?(e )?(me )?(qual|quais|quando|quant\w+|que|por ?que|tem|ha|list\w+|mostr\w+|ver|veja|sera)\b/.test(t) || /\bnao (des)?congel/.test(t);
  const liberacoes = /\bproxim\w* (liberac|a (liberar|descongelar))|\bliberacoes\b|\bdescongelam\b|\bquando\b.*\b(descongel|volta|liber)/.test(t);
  const solta = /\bdescongel(a|ar|e|ue)\b|\b(tir|remov|cancel|encerr)\w*\b.*\bcongelamento\b/.test(t);
  const muda = /\b(prorrog|estend|adi(a|e|ar)\b|aument|mud)\w*/.test(t);
  if (pergunta || !(solta || muda || /\bcongel(a|ar|e|ue)\b/.test(t))) return liberacoes ? { acao: "liberacoes", numeros } : { acao: "congeladas", numeros };

  // O motivo vem depois do "porque"; sem ele, vale a frase que conta o que houve com o cliente ou o pagamento.
  const liga = t.match(/\b(porque|por que|pois|ja que|por causa d[aeo]s?|motivo( e| foi)?)\b\s*:?\s*/) ?? t.match(/\b(?=(o )?cliente (pediu|vai|quer|esta|nao|viaj\w+|so|vem|ainda|ficou|sumiu)\b|(aguardando|esperando|falta|faltando) )/);
  const corte = liga ? liga.index! : t.length, antes = t.slice(0, corte), d = diaNaFrase(antes, hoje) ?? (liga && /\bate\b|\bpor (mais )?\w+ (dia|semana|mes)/.test(t.slice(corte)) ? diaNaFrase(t, hoje) : null);
  let motivo = "";
  if (liga) {
    const ini = corte + liga[0].length;
    motivo = d && d.i >= ini ? `${orig.slice(ini, d.i)} ${orig.slice(d.f)}` : orig.slice(ini);
    motivo = motivo.replace(/\s+/g, " ").replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, "").slice(0, 300);
    motivo = motivo && motivo[0].toUpperCase() + motivo.slice(1);
  }
  const resto = d && d.i < corte ? antes.slice(0, d.i) + antes.slice(d.f) : antes;
  const nome = numeros.length ? null : nomeQueSobra(resto.replace(DE_GELO, " "));
  if (solta) return { acao: "descongelar", numeros, nome };
  const acao = muda ? "prorrogar" as const : "congelar" as const;
  // Por "3 dias": congelar conta de hoje; prorrogar conta do dia já marcado, que só o servidor sabe.
  return { acao, numeros, nome, motivo, ate: d ? (d.dias ? diaIso(hoje + d.dias) : d.ate) : undefined, ...(d?.dias && muda ? { mais: d.dias } : {}) };
}

/** Teste rápido, para a tela saber a quem perguntar. */
export const falaDeGelo = (texto: string): boolean => /congel/.test(plano(texto)) || /\bproxim\w* liberac/.test(plano(texto)) || /\bprorrog/.test(plano(texto));

/** Prorrogar por N dias, a partir do dia já marcado. */
export const maisDias = (ate: string | null, dias: number, agora: number): string => diaIso(Math.max(ate ? diaDoIso(ate) : 0, diaDe(agora)) + dias);

/** O que a tela mostra para a pessoa conferir antes de gravar. */
export type CartaoGelo = { id: number; n: string; maq: string; cli: string; acao: "congelar" | "prorrogar" | "descongelar"; /** Como está hoje. "" = não congelada. */ hoje: string; manual: boolean; dia: string; motivo: string; min: string; max: string; motivos: string[] };
