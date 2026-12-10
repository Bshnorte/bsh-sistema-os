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

import { GRUPOS_MAQUINA, grupoDaMaquina } from "./atendimento.ts";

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

/** Ordem das doadoras: situação (1 a 6) e, dentro dela, a parada há mais tempo. */
export function ordemDoadora(a: MaquinaNaLoja, b: MaquinaNaLoja): number {
  return a.prioridade - b.prioridade || (b.dias ?? -1) - (a.dias ?? -1) || a.os - b.os;
}

/** A tensão serve? Sem filtro, qualquer uma; tensão desconhecida serve, mas a tela avisa. */
export function tensaoServe(tensaoMaquina: string, filtro: string): boolean {
  return !filtro || !tensaoMaquina || tensaoMaquina === filtro;
}

/** Modo Peça: máquinas paradas do modelo onde a peça NÃO foi orçada e ainda não foi usada. */
export function doadorasDaPeca(
  codigo: string,
  maquinas: MaquinaNaLoja[],
  usadas: Set<string>,
  tensao = "",
): MaquinaNaLoja[] {
  const c = codigo.trim();
  if (!c) return [];
  return maquinas
    .filter((m) => tensaoServe(m.tensao, tensao))
    .filter((m) => !m.pecas.some((p) => p.codigo === c))
    .filter((m) => !usadas.has(chaveUsada(m.os, c)))
    .sort(ordemDoadora);
}

/** Bases possíveis: a mais barata de consertar primeiro; OS sem valor vão para o fim. */
export function basesPorValor(maquinas: MaquinaNaLoja[]): MaquinaNaLoja[] {
  const valor = (m: MaquinaNaLoja) => (m.total && m.total > 0 ? m.total : Number.POSITIVE_INFINITY);
  return [...maquinas].sort((a, b) => valor(a) - valor(b) || ordemDoadora(a, b));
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
export const chaveModelo = (m: string) => m.toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Tipo genérico da máquina (martelete, parafusadeira, serra mármore…), para o modo
 * "Montar máquina". Usa os mesmos grupos dos acessórios; fora deles, a 1ª palavra da função.
 */
export function tipoDaMaquina(funcao: string, modelo: string): { chave: string; nome: string } {
  const g = grupoDaMaquina(`${funcao} ${modelo}`);
  if (g && GRUPOS_MAQUINA[g]) return { chave: g, nome: GRUPOS_MAQUINA[g].nome };
  const palavra = (funcao.trim().split(/\s+/)[0] ?? "").toLowerCase();
  if (!palavra) return { chave: "outra", nome: "Outras" };
  return { chave: `outra-${palavra.normalize("NFD").replace(/[\u0300-\u036f]/g, "")}`, nome: palavra[0].toUpperCase() + palavra.slice(1) };
}

/** Bases do modo Máquina: do tipo e da tensão escolhidos, a mais barata de consertar primeiro. */
export function basesDoTipo<T extends Omit<MaquinaNaLoja, "pecas"> & { tipo: { chave: string } }>(paradas: T[], tipo: string, tensao: string): T[] {
  const valor = (m: T) => (m.total && m.total > 0 ? m.total : Number.POSITIVE_INFINITY);
  return paradas
    .filter((m) => m.tipo.chave === tipo && (!tensao || m.tensao === tensao))
    .sort((a, b) => valor(a) - valor(b) || a.prioridade - b.prioridade || (b.dias ?? -1) - (a.dias ?? -1) || a.os - b.os);
}
