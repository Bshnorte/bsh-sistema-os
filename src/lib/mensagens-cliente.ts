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

/**
 * "assistência autorizada ...": igual ao Make, conferido em OS reais no Kommo (23/12/2026):
 * Bosch (95080), Makita (95090 e orçamento 95045), outra marca = "Bosch e Makita" (95086 e 95089, DeWalt).
 */
export function marcaAutorizada(equipamento: string | null | undefined): "Bosch" | "Makita" | "Bosch e Makita" {
  const t = String(equipamento ?? "");
  const bosch = /bosch/i.test(t), makita = /makita/i.test(t);
  return bosch === makita ? "Bosch e Makita" : bosch ? "Bosch" : "Makita";
}

/** 1ª mensagem: termina em "*Problema relatado:*" + defeito (o salesbot 61882 manda o Combinado 5 s depois). */
export function textoBoasVindas(d: DadosBoasVindas): string {
  const nome = String(d.cliente ?? "").trim();
  return [
    nome ? `Olá, ${nome}!` : "Olá!",
    `Obrigado por escolher a *BSH Norte*, assistência autorizada *${marcaAutorizada(d.equipamento)}*.`,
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

// ---------------- orçamento ----------------
// Igual ao que o Make grava no campo "Orcamento WhatsApp" (cenário Orçamento 7073664, módulo 10),
// conferido em 2 orçamentos reais de 19/12/2026 (OS 95065 e 94687). Só o formato normal, sem
// desconto na OS (Pix = 5% do total). Garantia negada e conserto inviável ainda não.

export type ItemOrcamento = { nome: string; valor: number };
export type DadosOrcamento = {
  numero: string;
  saudacao: string;
  equipamento: string | null;
  problema: string | null;
  pecas: ItemOrcamento[];
  maoDeObra: number;
};

/** "CABECA DA BOMBA" -> "Cabeca da bomba" (como as peças aparecem no orçamento do Make). */
export function nomePecaOrcamento(nome: string): string {
  const t = nome.trim().replace(/\s+/g, " ").toLowerCase();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

/** Nome da saudação: nome fantasia, se houver; senão o 1º nome com só a inicial maiúscula. */
export function saudacaoOrcamento(nome: string | null | undefined, fantasia?: string | null): string {
  const f = String(fantasia ?? "").trim();
  if (f) return f;
  const primeiro = String(nome ?? "").trim().split(/\s+/)[0] ?? "";
  return primeiro ? primeiro[0].toUpperCase() + primeiro.slice(1).toLowerCase() : "";
}

const centavos = (v: number) => Math.round(v * 100);

export function totaisOrcamento(d: Pick<DadosOrcamento, "pecas" | "maoDeObra">) {
  const total = (d.pecas.reduce((s, p) => s + centavos(p.valor), 0) + centavos(d.maoDeObra)) / 100;
  const pix = Math.round(total * 95) / 100;
  return { total, pix, economia: Math.round((total - pix) * 100) / 100 };
}

export function textoOrcamento(d: DadosOrcamento): string {
  const { total, pix, economia } = totaisOrcamento(d);
  const defeito = primeiraLinhaTexto(d.problema) || "conforme avaliação técnica";
  const linhas = [
    `Olá, ${d.saudacao}!  Aqui é a BSH Norte, assistência autorizada ${marcaAutorizada(d.equipamento)}.`,
    "",
    `Seu equipamento *${primeiraLinhaTexto(d.equipamento)}* (OS ${String(d.numero).trim()}) já foi avaliado.`,
    ` *Defeito:* ${defeito}`,
    "",
  ];
  if (d.pecas.length) {
    linhas.push("*Peças:*", ...d.pecas.map((p) => `• ${nomePecaOrcamento(p.nome)}: R$ ${reais(p.valor)}`));
  }
  linhas.push(
    `*Mão de obra:* R$ ${reais(d.maoDeObra)}`,
    "",
    `*Total: R$ ${reais(total)}*`,
    "",
    `*Pagando via Pix na aprovação: R$ ${reais(pix)}* (você economiza R$ ${reais(economia)}) e sua máquina tem *prioridade na fila de conserto*.`,
    "",
    "✅ Garantia de 90 dias",
    "⏱️ Prazo: até 4 dias úteis após a aprovação (ou a combinar)",
    "",
    "Posso autorizar o conserto? Responda *SIM* e nos diga *para quando você precisa da máquina* (ex.: 28/11).",
  );
  return linhas.join("\n");
}

// ---------------- boas-vindas de garantia ----------------
// Igual à que o Make mandou na OS 95070 (21/12/2026, garantia Bosch): formato antigo, SEM o
// Combinado (decisão de Marcus em 13/12: garantia não recebe o Combinado na entrada). A marca
// sai do texto do equipamento (Makita, senão Bosch); o texto Makita do Make não foi visto.

export function marcaDaGarantia(equipamento: string | null | undefined): "Bosch" | "Makita" {
  return /makita/i.test(String(equipamento ?? "")) ? "Makita" : "Bosch";
}

export function textoBoasVindasGarantia(d: DadosBoasVindas & { valorServico: number }): string {
  const nome = String(d.cliente ?? "").trim();
  return [
    nome ? `Olá, ${nome}!` : "Olá!",
    `Obrigado por escolher a *BSH Norte*, assistência autorizada *${marcaAutorizada(d.equipamento)}*.`,
    "",
    `*OS ${String(d.numero).trim()}*`,
    primeiraLinhaTexto(d.equipamento),
    `Problema relatado: ${primeiraLinhaTexto(d.problema)}`,
    "",
    ` *Equipamento em análise de garantia ${marcaDaGarantia(d.equipamento)}*`,
    "Vamos avaliar se o defeito é coberto pelo fabricante. A garantia não cobre escovas, rolamentos e cabos elétricos, nem equipamentos com marcas de queda, mau uso, cabos remendados ou equipamentos abertos.",
    "",
    "*Valores importantes:*",
    "• Estadia: *R$ 2,00/dia* para equipamentos deixados na loja há mais de 7 dias",
    `• Caso a garantia não seja aprovada, será cobrada a análise técnica de *R$ ${reais(taxaAnalise(d.valorServico))}*`,
    "",
    "Qualquer dúvida, é só chamar!",
  ].join("\n");
}
