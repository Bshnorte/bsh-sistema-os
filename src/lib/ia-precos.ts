// Porta de IA (gestor, 16/12/2026): tarefas, provedores, modelos e preços.
// Arquivo puro (sem servidor) para poder ser testado em testes/ia.mts.
//
// Preços por milhão de tokens (entrada / saída), consultados em 16/12/2026:
//  - OpenAI: developers.openai.com/api/docs/pricing
//  - Anthropic: tabela de preços de 03/11/2026
// Se um provedor mudar o preço, basta mudar aqui.

export type Provedor = "openai" | "anthropic";
export type Tarefa = "chavinha" | "revisao" | "hunter" | "tecnico" | "gerencia";

export const TAREFAS: { chave: Tarefa; nome: string; descricao: string }[] = [
  { chave: "chavinha", nome: "Chavinha: consultas", descricao: "Situação e previsão de OS, peças de uma OS" },
  { chave: "revisao", nome: "Revisão de orçamento", descricao: "Alertas na OS orçada" },
  { chave: "hunter", nome: "Hunter", descricao: "Doadoras e peças paradas na loja" },
  { chave: "tecnico", nome: "Ambiente técnico", descricao: "Máquina, acessório, consumível e peça" },
  { chave: "gerencia", nome: "Assistente da Gerência", descricao: "Perguntas do gestor sobre OS, prazos, dinheiro e peças (só com as consultas prontas)" },
];

export const NOME_PROVEDOR: Record<Provedor, string> = { openai: "ChatGPT (OpenAI)", anthropic: "Claude (Anthropic)" };

export type Modelo = { id: string; provedor: Provedor; nome: string; faixa: string; entrada: number; saida: number };

export const MODELOS: Modelo[] = [
  { id: "gpt-6.3-astra", provedor: "openai", nome: "GPT-6.3 Astra", faixa: "Mais forte", entrada: 8, saida: 40 },
  { id: "gpt-6.2-sol", provedor: "openai", nome: "GPT-6.2 Sol", faixa: "Intermediário", entrada: 2, saida: 10 },
  { id: "gpt-6.1-terra", provedor: "openai", nome: "GPT-6.1 Terra", faixa: "Econômico", entrada: 1, saida: 5 },
  { id: "gpt-6-luna", provedor: "openai", nome: "GPT-6 Luna", faixa: "Mais barato", entrada: 0.1, saida: 0.5 },
  { id: "claude-opus-5-5", provedor: "anthropic", nome: "Claude Opus 5.5", faixa: "Mais forte", entrada: 4, saida: 20 },
  { id: "claude-sonnet-5-5", provedor: "anthropic", nome: "Claude Sonnet 5.5", faixa: "Intermediário", entrada: 2, saida: 10 },
  { id: "claude-haiku-5-5", provedor: "anthropic", nome: "Claude Haiku 5.5", faixa: "Mais barato", entrada: 0.1, saida: 0.5 },
];

export const modelo = (id: string) => MODELOS.find((m) => m.id === id);

/** Custo em US$ de uma chamada. Modelo desconhecido custa como o mais caro (nunca subestima). */
export function custoUSD(idModelo: string, tokensEntrada: number, tokensSaida: number): number {
  const m = modelo(idModelo) ?? { entrada: 8, saida: 40 };
  return (Math.max(0, tokensEntrada) * m.entrada + Math.max(0, tokensSaida) * m.saida) / 1_000_000;
}

/** Transcrição de áudio: US$ 0,0045 por minuto (developers.openai.com, modelo gpt-transcribe, consultado em 28/12/2026). */
export const MODELO_AUDIO = "gpt-transcribe";
/** Sem a duração na resposta, estima pelo tamanho (2 KB por segundo, áudio de WhatsApp), para nunca contar zero. */
export const custoAudioUSD = (segundos: number | null, bytes: number): number => ((segundos ?? bytes / 2000) / 60) * 0.0045;

export type ConfigTarefa = { provedor: Provedor | null; modelo_openai: string; modelo_anthropic: string };
export type ConfigIA = { teto_usd: number; reserva: boolean; tarefas: Record<Tarefa, ConfigTarefa> };

export const CONFIG_PADRAO: ConfigIA = {
  teto_usd: 50,
  reserva: false,
  tarefas: {
    chavinha: { provedor: null, modelo_openai: "gpt-6.2-sol", modelo_anthropic: "claude-sonnet-5-5" },
    revisao: { provedor: null, modelo_openai: "gpt-6.2-sol", modelo_anthropic: "claude-sonnet-5-5" },
    hunter: { provedor: null, modelo_openai: "gpt-6.2-sol", modelo_anthropic: "claude-sonnet-5-5" },
    tecnico: { provedor: null, modelo_openai: "gpt-6.2-sol", modelo_anthropic: "claude-sonnet-5-5" },
    // Gestor (17/12/2026): começa com Claude Opus 5.5; teste cego contra gpt-6.3-astra depois.
    gerencia: { provedor: null, modelo_openai: "gpt-6.3-astra", modelo_anthropic: "claude-opus-5-5" },
  },
};

/** Lê o que está gravado e completa/corrige com o padrão (modelo trocado de provedor, teto inválido). */
export function normalizarConfig(bruto: unknown): ConfigIA {
  const b = (bruto && typeof bruto === "object" ? bruto : {}) as Partial<ConfigIA>;
  const teto = Number(b.teto_usd);
  const tarefas = {} as Record<Tarefa, ConfigTarefa>;
  for (const t of TAREFAS) {
    const p = CONFIG_PADRAO.tarefas[t.chave];
    const g = (b.tarefas?.[t.chave] ?? {}) as Partial<ConfigTarefa>;
    const mo = modelo(String(g.modelo_openai ?? ""));
    const ma = modelo(String(g.modelo_anthropic ?? ""));
    tarefas[t.chave] = {
      provedor: g.provedor === "openai" || g.provedor === "anthropic" ? g.provedor : null,
      modelo_openai: mo?.provedor === "openai" ? mo.id : p.modelo_openai,
      modelo_anthropic: ma?.provedor === "anthropic" ? ma.id : p.modelo_anthropic,
    };
  }
  return {
    teto_usd: Number.isFinite(teto) && teto >= 0 && teto <= 1000 ? Math.round(teto * 100) / 100 : CONFIG_PADRAO.teto_usd,
    reserva: Boolean(b.reserva),
    tarefas,
  };
}

/** Situação do teto: livre, aviso (80% ou mais) ou parado (100%). */
export function situacaoTeto(gastoUSD: number, tetoUSD: number): "livre" | "aviso" | "parado" {
  if (tetoUSD <= 0 || gastoUSD >= tetoUSD) return "parado";
  if (gastoUSD >= tetoUSD * 0.8) return "aviso";
  return "livre";
}

/** Começo do mês corrente no fuso de Manaus (UTC−4), em ISO. */
export function inicioDoMesManaus(agora = new Date()): string {
  const manaus = new Date(agora.getTime() - 4 * 3600_000);
  return new Date(Date.UTC(manaus.getUTCFullYear(), manaus.getUTCMonth(), 1, 4, 0, 0)).toISOString();
}

/**
 * Tira do texto livre enviado à IA (problema, observações) o que parece celular, telefone,
 * CPF, CNPJ ou e-mail. Não usar em códigos de peça: código Bosch tem 10 dígitos seguidos.
 */
export function semDadosPessoais(texto: string): string {
  return String(texto ?? "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[e-mail]")
    .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b|\b\d{14}\b/g, "[documento]")
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, "[documento]")
    .replace(/(\+?55\s?)?\(\d{2}\)\s?9?\d{4}[-\s]?\d{4}\b/g, "[telefone]")
    .replace(/(\+?55\s?)?\b\d{2}[\s-]9?\d{4}[-\s]\d{4}\b/g, "[telefone]")
    .replace(/\b9\d{4}-\d{4}\b/g, "[telefone]")
    .replace(/\b(55)?\d{2}9\d{8}\b|\b\d{11}\b/g, "[telefone]");
}

export const dolar = (v: number) => `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const dolarFino = (v: number) => `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
