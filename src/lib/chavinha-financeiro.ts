// Chavinha: perguntas de financeiro (gestor, 25/12/2026: "são informações pra mim e para a Patricia").
// Lê a frase e monta UM pedido (assunto, situação, período, nome). O servidor confere a permissão da
// pessoa, busca no Bling e soma. A IA só preenche este pedido: nunca recebe valor nem nome das contas.
// Puro, sem banco, para testar (testes/chavinha-financeiro.mts).

const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** `os`: o que falta receber das OS abertas, pela conta do Painel. */
export const ASSUNTOS = ["pagar", "receber", "vendas", "caixa", "os"] as const;
export type Assunto = (typeof ASSUNTOS)[number];
export const PERIODOS = ["hoje", "ontem", "amanha", "semana", "semana_passada", "proxima_semana", "mes", "mes_passado", "proximo_mes"] as const;
export type Intervalo = { de: string; ate: string };
export type Periodo = (typeof PERIODOS)[number] | Intervalo;
export type ConsultaFin = { assunto: Assunto; /** Só para pagar e receber. */ situacao: "aberto" | "atrasado" | "quitado"; periodo: Periodo | null; nome: string | null };

/** Uma linha da resposta. `valor` já vem escrito em reais. */
export type LinhaFin = { titulo: string; detalhe: string; valor: string; atrasada?: boolean };

// ---------- datas ----------
const somar = (iso: string, dias: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + dias * 86400_000).toISOString().slice(0, 10);
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86400_000);
const isoValido = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
export const dataCurta = (iso: string) => iso.split("-").reverse().join("/");
/** Mês inteiro a partir de `iso`, andando `n` meses. */
function mesDe(iso: string, n = 0): Intervalo {
  const [a, m] = iso.split("-").map(Number);
  const dia = (d: Date) => d.toISOString().slice(0, 10);
  return { de: dia(new Date(Date.UTC(a, m - 1 + n, 1, 12))), ate: dia(new Date(Date.UTC(a, m + n, 0, 12))) };
}

export function intervaloDo(p: Periodo, hoje: string): Intervalo {
  if (typeof p !== "string") return p;
  const segunda = somar(hoje, -((new Date(`${hoje}T12:00:00Z`).getUTCDay() + 6) % 7));
  switch (p) {
    case "hoje": return { de: hoje, ate: hoje };
    case "ontem": return { de: somar(hoje, -1), ate: somar(hoje, -1) };
    case "amanha": return { de: somar(hoje, 1), ate: somar(hoje, 1) };
    case "semana": return { de: segunda, ate: somar(segunda, 6) };
    case "semana_passada": return { de: somar(segunda, -7), ate: somar(segunda, -1) };
    case "proxima_semana": return { de: somar(segunda, 7), ate: somar(segunda, 13) };
    case "mes": return mesDe(hoje);
    case "mes_passado": return mesDe(hoje, -1);
    case "proximo_mes": return mesDe(hoje, 1);
  }
}
export const textoDoIntervalo = ({ de, ate }: Intervalo) => (de === ate ? `em ${dataCurta(de)}` : `de ${dataCurta(de)} a ${dataCurta(ate)}`);

/** Datas que valem quando a pessoa não diz o período. Contas em aberto: 12 meses para trás e 30 dias para a frente. */
export function intervaloDaConsulta(c: ConsultaFin, hoje: string): Intervalo {
  const atras = somar(hoje, -365);
  if (c.situacao === "atrasado" && (c.assunto === "pagar" || c.assunto === "receber")) {
    const i = c.periodo ? intervaloDo(c.periodo, hoje) : { de: atras, ate: somar(hoje, -1) };
    return { de: i.de, ate: i.ate < hoje ? i.ate : somar(hoje, -1) };
  }
  if (c.periodo) return intervaloDo(c.periodo, hoje);
  if (c.situacao === "aberto" && (c.assunto === "pagar" || c.assunto === "receber")) return { de: atras, ate: somar(hoje, 30) };
  return { de: mesDe(hoje).de, ate: hoje };
}

/** Limpa um pedido vindo de fora (tela ou IA). null = não dá para usar. */
export function lerConsultaFin(j: unknown): ConsultaFin | null {
  if (!j || typeof j !== "object") return null;
  const o = j as Record<string, unknown>;
  const assunto = ASSUNTOS.find((a) => a === o.assunto);
  if (!assunto) return null;
  const situacao = o.situacao == null ? "aberto" : (["aberto", "atrasado", "quitado"] as const).find((s) => s === o.situacao);
  if (!situacao) return null;
  let periodo: Periodo | null = null;
  if (o.periodo != null) {
    if (typeof o.periodo === "string") periodo = PERIODOS.find((p) => p === o.periodo) ?? null;
    else {
      const { de, ate } = o.periodo as Record<string, unknown>;
      if (isoValido(de) && isoValido(ate) && de <= ate && diasEntre(de, ate) <= 366) periodo = { de, ate };
    }
    // Período que o sistema não sabe: recusar é melhor do que somar outro.
    if (!periodo) return null;
  }
  const nome = typeof o.nome === "string" ? o.nome.replace(/[^\p{L}\p{N} .&'/-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) : "";
  return { assunto, situacao, periodo, nome: nome.length >= 2 ? nome : null };
}

// ---------- regras fixas ----------
const TEM = "(?:eu |a gente |nos |a loja )?(?:tenho|temos|tem|ha|vou|vamos|preciso|precisamos)(?: que| de| a| para| pra| ainda)*";
const FALAS: [Assunto, RegExp][] = [
  ["pagar", new RegExp(`\\bcontas? (?:a|para|pra|de) pagar\\b|\\b(?:o que|quanto) ${TEM} pagar\\b|\\bcontas? (?:pagas?|atrasadas?|vencidas?|vencendo)\\b|\\bcontas? que venc\\w+`)],
  ["receber", new RegExp(`\\bcontas? (?:a|para|pra|de) receber\\b|\\b(?:o que|quanto) ${TEM} receber\\b|\\bcontas? recebidas?\\b`)],
  ["caixa", /\b(fluxo|movimento|entradas?|saidas?)( e (entradas?|saidas?))? (de|do|no) caixa\b|\bentradas e saidas\b/],
  ["vendas", /\b(quanto|quantas?|total|valor|resumo|como foram|as)( \w+)? (vendas?|vendemos|vendeu|vendi)\b|^vendas?\b|\bfaturamento\b|\bfatura(mos|ram)\b|\bfaturou\b/],
];
const MESES = "janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro".split(" ");
const TEMPOS: [RegExp, Periodo][] = [
  [/\b(d?a )?semana passada\b/, "semana_passada"], [/\b(n?a )?(proxima semana|semana que vem)\b/, "proxima_semana"],
  [/\b(d?[eo] |n?o )?mes passado\b/, "mes_passado"], [/\b(n?o )?(proximo mes|mes que vem)\b/, "proximo_mes"],
  [/\b(n?essa|n?esta|d[ae]|n?a) semana\b/, "semana"], [/\b(n?esse|n?este|do|no) mes\b/, "mes"],
  [/\b(de )?hoje\b/, "hoje"], [/\b(de )?ontem\b/, "ontem"], [/\b(de |para |pra )?amanha\b/, "amanha"],
];
const SOBRAS = /\b(contas?|vencidas?|vencendo|vence|vencem|venceu|venceram|pagas?|recebidas?|atrasad[ao]s?|em|abertas?|quitad[ao]s?|vendas?|faturamento|total|valor|valores|soma|somando|resumo|como|foram|bling|loja|gente|vou|vamos|preciso|precisamos|ha|dia|fluxo|movimento|entradas?|saidas?|caixa|no|do|da|ja|fizemos|fiz|tivemos|deu)\b/g;

/** null = a frase não é claramente de financeiro (segue o caminho das OS ou da IA). */
export function entenderFinanceiro(texto: string, hoje: string, sobrarNome: (t: string) => string | null): ConsultaFin | null {
  let t = semAcento(texto).replace(/[?!;:,.]+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  // Saldo de OS e peça para vender têm outro caminho.
  if (/\b(os|ordens?|cotac\w+|pecas?|maquinas?)\b(?! contas?)/.test(t.replace(/^(quais|me mostre|mostre|veja) (sao )?(os|as) /, "").replace(/\b(quais|todas) as\b/, ""))) return null;
  const achado = FALAS.find(([, re]) => re.test(t));
  if (!achado) return null;
  const [assunto, re] = achado;
  if (/\b(nao|menos|exceto|sem|lucro|margem|compar\w+|maior|menor|media|por dia|por mes)\b/.test(t)) return null;
  const situacao = /\b(atrasad|vencid)\w*\b|\bvenc(eu|eram)\b/.test(t) ? "atrasado" : /\b(pagas?|pagamos|paguei|recebidas?|quitad[ao]s?)\b/.test(t) ? "quitado" : "aberto";
  t = t.replace(re, " ");
  let periodo: Periodo | null = null;
  const poe = (r: RegExp, p: Periodo) => { periodo = p; t = t.replace(r, " "); };
  const dm = /\b(?:n?o )?(?:dia )?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/;
  const datas = t.match(new RegExp(dm, "g")) ?? [];
  const mes = new RegExp(`\\b(?:em |de |no mes de )?(${MESES.join("|")})\\b`).exec(t);
  const tempo = TEMPOS.find(([r]) => r.test(t));
  // Mais de um período na frase: a IA decide.
  if (datas.length + (mes ? 1 : 0) + (tempo ? 1 : 0) > 1) return null;
  if (datas.length) {
    const m = dm.exec(t)!;
    const iso = `${m[3] ?? hoje.slice(0, 4)}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    if (!isoValido(iso)) return null;
    poe(dm, { de: iso, ate: iso });
  } else if (mes) {
    // "novembro" dito em dezembro é o que passou; vendas nunca são do futuro.
    const n = MESES.indexOf(mes[1]) + 1, agora = Number(hoje.slice(5, 7));
    const futuro = situacao === "aberto" && (assunto === "pagar" || assunto === "receber");
    const ano = Number(hoje.slice(0, 4)) + (n > agora && !futuro ? -1 : n < agora - 6 && futuro ? 1 : 0);
    poe(new RegExp(mes[0]), mesDe(`${ano}-${String(n).padStart(2, "0")}-01`));
  } else if (tempo) {
    poe(tempo[0], tempo[1]);
    if (TEMPOS.some(([r]) => r.test(t))) return null;
  }
  if (/\d/.test(t)) return null;
  const nome = sobrarNome(t.replace(SOBRAS, " "));
  return lerConsultaFin({ assunto, situacao, periodo, nome });
}

// ---------- o que a pessoa lê ----------
const NOMES: Record<Assunto, string> = { pagar: "contas a pagar", receber: "contas a receber", vendas: "pedidos de venda", caixa: "movimento do caixa", os: "falta receber das OS" };
/** O pedido em palavras, sem nenhum valor: é só isto que segue para a IA como conversa anterior. */
export function pedidoEmPalavras(c: ConsultaFin, hoje: string): string {
  const sit = c.assunto === "pagar" || c.assunto === "receber" ? { aberto: "em aberto", atrasado: "atrasadas", quitado: c.assunto === "pagar" ? "já pagas" : "já recebidas" }[c.situacao] : "";
  return ["Mostrei", NOMES[c.assunto], sit, c.assunto === "os" ? "" : textoDoIntervalo(intervaloDaConsulta(c, hoje)), c.nome && `de "${c.nome}"`].filter(Boolean).join(" ") + ".";
}

export const combinaNome = (alvo: string, nome: string) => {
  const a = semAcento(alvo).split(/[^a-z0-9]+/);
  return semAcento(nome).split(/[^a-z0-9]+/).filter(Boolean).every((p) => a.some((x) => x.startsWith(p)));
};

export type Conta = { vencimento: string; /** O que ainda falta, ou o valor quando quitada. */ valor: number };
const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const soma = (l: Conta[]) => reais(l.reduce((s, x) => s + Math.round(x.valor * 100), 0) / 100);

export function fraseDasContas(c: ConsultaFin, contas: Conta[], hoje: string): string {
  const pagar = c.assunto === "pagar";
  const i = intervaloDaConsulta(c, hoje);
  const de = c.nome ? ` de "${c.nome}"` : "";
  const q = (n: number) => `${n} ${n === 1 ? "conta" : "contas"}`;
  if (c.situacao === "quitado") {
    return contas.length ? `${pagar ? "Pagas" : "Recebidas"} ${textoDoIntervalo(i)}${de}: ${q(contas.length)}, total de ${soma(contas)}.`
      : `Nenhuma conta${de} ${pagar ? "paga" : "recebida"} ${textoDoIntervalo(i)} no Bling.`;
  }
  const tipo = pagar ? "a pagar" : "a receber";
  const atrasadas = contas.filter((x) => x.vencimento < hoje), resto = contas.filter((x) => x.vencimento >= hoje);
  if (!contas.length) return `Nenhuma conta ${tipo}${de} ${c.situacao === "atrasado" ? "atrasada" : "em aberto"} ${textoDoIntervalo(i)}.`;
  if (c.situacao === "atrasado") return `${q(contas.length)} ${tipo}${de} ${contas.length === 1 ? "atrasada" : "atrasadas"}, total de ${soma(contas)}, com vencimento ${textoDoIntervalo(i)}.`;
  const partes = [
    atrasadas.length && `${q(atrasadas.length)} ${atrasadas.length === 1 ? "atrasada" : "atrasadas"}, ${soma(atrasadas)}`,
    resto.length && `${q(resto.length)} ainda no prazo, ${soma(resto)}`,
  ].filter(Boolean);
  return `Contas ${tipo}${de} em aberto, com vencimento ${textoDoIntervalo(i)}: ${partes.join("; ")}.${partes.length > 1 ? ` Total de ${soma(contas)}.` : ""}`;
}
