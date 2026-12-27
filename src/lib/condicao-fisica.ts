// Condição física na entrada com notas de 0 a 10 (visual aprovado pelo gestor em 27/12/2026).
// Sem banco nem rede: só regras, para a tela, a gravação, o Bling e os testes
// (testes/condicao-fisica.mts).
//
// Gravado em ordens_servico.condicao (a mesma lista de textos de antes, sem migração):
//   "Carcaça: 8" | "Carcaça: N/A" | "Carcaça: Não avaliado"   e   "Defeito: Oxidação"
// N/A (não se aplica), Não avaliado (sem informação) e a nota 0 (péssima) são três
// respostas diferentes: só número entra na média. As avaliações antigas ("Carcaça: Boa")
// ficam como foram gravadas e NUNCA viram nota.

export type Caracteristica = { campo: string; nome: string; descricao: string; soComFio?: boolean };

export const CARACTERISTICAS: Caracteristica[] = [
  { campo: "cond_carcaca", nome: "Carcaça", descricao: "Riscos, trincas, quebras, desgaste" },
  { campo: "cond_cabo", nome: "Cabo e plugue", descricao: "Estado do cabo de alimentação e do plugue", soComFio: true },
  { campo: "cond_metalicos", nome: "Componentes metálicos externos", descricao: "Mandril, caixa de engrenagens, bases" },
  { campo: "cond_parafusos", nome: "Parafusos e fixações", descricao: "Conservação, integridade e presença" },
  { campo: "cond_limpeza", nome: "Limpeza e contaminação", descricao: "Sujeira, óleo, poeira, resíduos" },
  { campo: "cond_estetica", nome: "Conservação estética geral", descricao: "Aparência externa como um todo" },
];

export const NOTAS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export const NAO_SE_APLICA = "N/A";
export const NAO_AVALIADO = "Não avaliado";
/** Resposta de uma característica: nota (0 a 10), N/A ou Não avaliado. */
export type Resposta = number | typeof NAO_SE_APLICA | typeof NAO_AVALIADO;

/** Marcadores de defeito. característica = a que o preenchimento rápido deixa para o atendente. */
export const DEFEITOS_VISTOS: { nome: string; caracteristica: string; seguranca?: boolean }[] = [
  { nome: "Carcaça trincada ou quebrada", caracteristica: "cond_carcaca", seguranca: true },
  { nome: "Cabo remendado", caracteristica: "cond_cabo", seguranca: true },
  { nome: "Cabo ou plugue danificado", caracteristica: "cond_cabo", seguranca: true },
  { nome: "Oxidação", caracteristica: "cond_metalicos" },
  { nome: "Desgaste acentuado", caracteristica: "cond_estetica" },
  { nome: "Parafusos ausentes", caracteristica: "cond_parafusos" },
  { nome: "Sinais de abertura anterior", caracteristica: "cond_parafusos" },
  { nome: "Componente ausente", caracteristica: "cond_estetica" },
];

export const FAIXAS = [
  { de: 0, ate: 1, nome: "péssima" },
  { de: 2, ate: 3, nome: "ruim" },
  { de: 4, ate: 5, nome: "regular" },
  { de: 6, ate: 7, nome: "boa" },
  { de: 8, ate: 9, nome: "muito boa" },
  { de: 10, ate: 10, nome: "excelente" },
];
export const faixaDaNota = (n: number) => FAIXAS.find((f) => n >= f.de && n <= f.ate)?.nome ?? "";

export const valorResposta = (nome: string, r: Resposta) => `${nome}: ${r}`;
export const valorDefeito = (nome: string) => `Defeito: ${nome}`;

function lerResposta(texto: string): Resposta | null {
  if (texto === NAO_SE_APLICA || texto === NAO_AVALIADO) return texto;
  return /^(\d|10)$/.test(texto) ? Number(texto) : null;
}

export type Avaliacao = {
  /** campo da característica -> resposta (ausente = sem resposta). */
  respostas: Record<string, Resposta>;
  defeitos: string[];
  /** O que não é da escala nova: avaliação antiga, mostrada como foi gravada. */
  antigas: string[];
};

/** Separa o que está gravado em ordens_servico.condicao. */
export function lerCondicao(condicao: readonly string[] | null | undefined): Avaliacao {
  const a: Avaliacao = { respostas: {}, defeitos: [], antigas: [] };
  for (const texto of condicao ?? []) {
    const defeito = DEFEITOS_VISTOS.find((d) => valorDefeito(d.nome) === texto);
    if (defeito) { a.defeitos.push(defeito.nome); continue; }
    const c = CARACTERISTICAS.find((x) => texto.startsWith(`${x.nome}: `));
    const r = c ? lerResposta(texto.slice(c.nome.length + 2)) : null;
    if (c && r !== null) a.respostas[c.campo] = r;
    else a.antigas.push(texto);
  }
  return a;
}

/** Já é avaliação da escala nova (tem alguma resposta ou defeito)? */
export const ehAvaliacaoNova = (a: Avaliacao) => Object.keys(a.respostas).length > 0 || a.defeitos.length > 0;

export type ResumoCondicao = { media: number | null; avaliadas: number; naoSeAplica: number; naoAvaliadas: number; semResposta: Caracteristica[] };

/** Média simples, sem pesos (o gestor não quer pesos definitivos agora), só do que recebeu nota. */
export function resumoCondicao(respostas: Record<string, Resposta>): ResumoCondicao {
  const r = CARACTERISTICAS.map((c) => respostas[c.campo]);
  const notas = r.filter((x): x is number => typeof x === "number");
  return {
    media: notas.length ? notas.reduce((s, n) => s + n, 0) / notas.length : null,
    avaliadas: notas.length,
    naoSeAplica: r.filter((x) => x === NAO_SE_APLICA).length,
    naoAvaliadas: r.filter((x) => x === NAO_AVALIADO).length,
    semResposta: CARACTERISTICAS.filter((c) => respostas[c.campo] === undefined),
  };
}

export const mediaTexto = (m: number) => m.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** "5 de 6 avaliadas · 1 N/A" */
export function contagemTexto(r: ResumoCondicao): string {
  return [
    `${r.avaliadas} de ${CARACTERISTICAS.length} avaliadas`,
    r.naoSeAplica ? `${r.naoSeAplica} N/A` : "",
    r.naoAvaliadas ? `${r.naoAvaliadas} não avaliada${r.naoAvaliadas > 1 ? "s" : ""}` : "",
  ].filter(Boolean).join(" · ");
}

export const defeitosDeSeguranca = (defeitos: readonly string[]) =>
  DEFEITOS_VISTOS.filter((d) => d.seguranca && defeitos.includes(d.nome)).map((d) => d.nome);

/**
 * "Máquina bem conservada": dá a nota só ao que está em branco. Não mexe em nota já
 * dada, N/A nem Não avaliado, e deixa em branco o item que tem defeito marcado.
 */
export function preencherEmBranco(respostas: Record<string, Resposta>, defeitos: readonly string[], nota: number) {
  const comDefeito = new Set(DEFEITOS_VISTOS.filter((d) => defeitos.includes(d.nome)).map((d) => d.caracteristica));
  const novas = { ...respostas };
  const preenchidas: string[] = [];
  const puladas: string[] = [];
  for (const c of CARACTERISTICAS) {
    if (respostas[c.campo] !== undefined) continue;
    if (comDefeito.has(c.campo)) puladas.push(c.nome);
    else { novas[c.campo] = nota; preenchidas.push(c.nome); }
  }
  return { respostas: novas, preenchidas, puladas };
}

/** Todos os valores da escala nova aceitos em ordens_servico.condicao. */
export const VALORES_CONDICAO: string[] = [
  ...CARACTERISTICAS.flatMap((c) => [...NOTAS, NAO_SE_APLICA, NAO_AVALIADO].map((r) => valorResposta(c.nome, r as Resposta))),
  ...DEFEITOS_VISTOS.map((d) => valorDefeito(d.nome)),
];

/** Texto da condição para o Bling e o Resumo da OS. Avaliação antiga sai como sempre saiu. */
export function textoCondicao(condicao: readonly string[] | null | undefined): string {
  const a = lerCondicao(condicao);
  if (!ehAvaliacaoNova(a)) return a.antigas.join(", ");
  const itens = CARACTERISTICAS.filter((c) => a.respostas[c.campo] !== undefined).map((c) => `${c.nome} ${a.respostas[c.campo]}`);
  const r = resumoCondicao(a.respostas);
  return [
    itens.length ? `notas de 0 a 10, só visual: ${itens.join(", ")}` : "",
    r.media !== null ? `Média ${mediaTexto(r.media)} (${r.avaliadas} de ${CARACTERISTICAS.length} avaliadas)` : "",
    a.defeitos.length ? `Defeitos vistos: ${a.defeitos.join(", ")}` : "",
  ].filter(Boolean).join(". ");
}
