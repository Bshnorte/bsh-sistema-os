// Textos das mensagens ao cliente montados pelo próprio sistema (BSH Flow), IGUAIS aos que o
// Make monta hoje no cenário Boas-vindas 7083441 (módulo 11 formato novo + Combinado 52/22/23).
// Puro (sem servidor): testado em testes/mensagens-cliente.mts.
//
// Pedaço 0 (ensaio, autorizado por Marcus em 20/12/2026): só o formato normal (sem garantia).
// O Kommo apaga emojis de 4 bytes (👉📦💰): só usar símbolos de 3 bytes (⚠ ❗ ⏰ ⭐ ━).

export type DadosBoasVindas = {
  numero: string;
  cliente: string | null;
  equipamento: string | null;
  problema: string | null;
};

/** 1ª linha não vazia de um texto (o Make usa a 1ª linha do equipamento e do problema). */
export function primeiraLinhaTexto(t: string | null | undefined): string {
  return String(t ?? "").split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";
}

/** 1ª mensagem: termina em "*Problema relatado:*" + defeito (o salesbot 61882 manda o Combinado 5 s depois). */
export function textoBoasVindas(d: DadosBoasVindas): string {
  const nome = String(d.cliente ?? "").trim();
  return [
    nome ? `Olá, ${nome}!` : "Olá!",
    "Obrigado por escolher a *BSH Norte*, assistência autorizada *Bosch*.",
    `*OS ${String(d.numero).trim()}*`,
    primeiraLinhaTexto(d.equipamento),
    "*Problema relatado:*",
    primeiraLinhaTexto(d.problema),
  ].join("\n");
}

/** Taxa de análise = 70% da mão de obra, arredondada para cima de 5 em 5 reais (como o Make). */
export function taxaAnalise(valorServico: number): number {
  if (!Number.isFinite(valorServico) || valorServico <= 0) return 0;
  return Math.ceil(Math.round(valorServico * 70) / 100 / 5) * 5;
}

export function reais(v: number): string {
  return v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** 2ª mensagem: o "Combinado" (estadia e taxa de análise), igual à do Make desde 13/12/2026. */
export function textoCombinado(valorServico: number): string {
  const linha = "━━━━━━━━━━";
  return [
    linha,
    "⚠ *COMBINADO BSH NORTE* ⚠",
    "*LEIA ANTES DE DEIXAR A MÁQUINA*",
    linha,
    "",
    "❗ *SUA MÁQUINA, SUA RESPONSABILIDADE:* *RETIRE NO PRAZO E EVITE CUSTOS.* ❗",
    "",
    "⏰ *Máquina pronta ou orçamento recusado?* Retire em até *7 dias*. Depois, estadia de *R$ 2,00 por dia*.",
    "",
    `⭐ *Taxa de análise técnica: R$ ${reais(taxaAnalise(valorServico))}*, cobrada só se o serviço for recusado.`,
    linha,
  ].join("\n");
}

/** Mesma regra do Make: a palavra "garantia" no texto da OS (tirando "fora de/sem garantia"). */
export function pareceGarantia(...textos: (string | null | undefined)[]): boolean {
  const t = textos.map((x) => String(x ?? "")).join(" | ").toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/fora de garantia|sem garantia/g, "");
  return t.includes("garantia");
}

/** Emojis de 4 bytes que o Kommo apaga dos campos do lead. */
export function temEmojiQueOKommoApaga(t: string): boolean {
  for (const ch of t) if ((ch.codePointAt(0) ?? 0) > 0xffff) return true;
  return false;
}

export function nomeLeadOs(numero: string): string {
  return `OS ${String(numero).trim()}`;
}
