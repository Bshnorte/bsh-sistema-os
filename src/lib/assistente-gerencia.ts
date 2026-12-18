// Assistente da Gerência, pedaço 2 (gestor, 18/12/2026): conversa livre na tela Assistente.
// Só contas e textos, sem banco, para testar. Como funciona (desenho v0.1 aprovado em 17/12/2026):
//  1. A IA lê a pergunta e ESCOLHE até 3 consultas prontas (não calcula nada).
//  2. O sistema roda as consultas (mesmo cálculo do Painel e da revisão da IA).
//  3. A IA escreve a resposta curta só com o resultado.
//  4. TRAVA: frase com número que não veio das consultas (nem da pergunta) é apagada.
// Só leitura: nenhuma ação, nada vai ao Bling, nenhuma mensagem sai.
// Uso nos testes: node --experimental-strip-types testes/assistente-gerencia.mts

import { CONSULTAS, consulta, type Resultado } from "./consultas-gerencia.ts";

/** Limite próprio do assistente no mês (gestor, 17/12/2026). Ao chegar, passa para o Sonnet 5.5. */
export const LIMITE_GERENCIA_USD = 15;
export const MODELO_PRINCIPAL = "claude-opus-5-5";
export const MODELO_ECONOMICO = "claude-sonnet-5-5";
export const modeloDoMes = (gastoGerenciaUSD: number) => (gastoGerenciaUSD >= LIMITE_GERENCIA_USD ? MODELO_ECONOMICO : MODELO_PRINCIPAL);

export type Turno = { quem: "gestor" | "assistente"; texto: string };
export type PedidoConsulta = { chave: string; dias?: number; texto?: string; os?: string };
export type Escolha = { consultas: PedidoConsulta[]; esclarecer: string | null; semConsulta: boolean };

// ───────────────────────── Etapa 1: escolher as consultas ─────────────────────────

const PARAM: Record<string, string> = {
  dias: '"dias": número inteiro (padrão 5)',
  os: '"os": número da OS, só dígitos',
  texto: '"texto": nome da pessoa ou do cliente',
};

export const INSTRUCOES_ESCOLHA = [
  "Você é o assistente da gerência de uma assistência técnica de ferramentas elétricas (BSH Norte, Manaus).",
  "Sua ÚNICA tarefa nesta etapa é escolher quais consultas prontas do sistema respondem à pergunta do gestor. Você NÃO responde a pergunta e NÃO calcula nada.",
  "Consultas disponíveis (chave: o que responde; parâmetros):",
  ...CONSULTAS.map((c) => `- ${c.chave}: ${c.nome}. Ex.: "${c.exemplo}"${c.parametros.length ? `; ${c.parametros.map((p) => PARAM[p]).join("; ")}` : ""}`),
  "Regras:",
  "- Escolha de 1 a 3 consultas. Use a conversa anterior para entender referências (\"e a do Neto?\", \"e dessas, quais são da Bertolini?\").",
  "- \"semana\" = 7 dias; \"quinze dias\" = 15; \"mês\" = 30. Sem número de dias, use 5.",
  "- Pessoas: Patricia e Neto são vendedores; Henrique é o PCP (peças). Para \"o que está com o Henrique\" use texto \"PCP\".",
  "- Se faltar o número da OS ou o nome necessário e a conversa não disser, peça em \"esclarecer\" (uma pergunta curta) e não escolha consulta.",
  "- Se nenhuma consulta responde (ex.: energia, salário, previsão do tempo, mandar mensagem, mudar algo no Bling), use \"sem_consulta\": true.",
  "Responda SOMENTE um JSON, sem texto antes ou depois, no formato:",
  '{"consultas":[{"chave":"paradas","dias":7}],"esclarecer":null,"sem_consulta":false}',
].join("\n");

export function textoParaEscolha(pergunta: string, historico: Turno[]): string {
  const ant = historico.slice(-6).map((t) => `${t.quem === "gestor" ? "Gestor" : "Assistente"}: ${t.texto.slice(0, 400)}`).join("\n");
  return `${ant ? `Conversa anterior:\n${ant}\n\n` : ""}Pergunta do gestor agora: ${pergunta.slice(0, 600)}`;
}

/** Lê o JSON da IA com cuidado: ignora o que não for consulta conhecida, limita parâmetros. */
export function lerEscolha(bruto: string): Escolha {
  const inicio = bruto.indexOf("{");
  const fim = bruto.lastIndexOf("}");
  let j: Record<string, unknown> = {};
  try {
    j = inicio >= 0 && fim > inicio ? JSON.parse(bruto.slice(inicio, fim + 1)) : {};
  } catch {
    j = {};
  }
  const lista = Array.isArray(j.consultas) ? j.consultas : [];
  const consultas: PedidoConsulta[] = [];
  for (const item of lista) {
    if (!item || typeof item !== "object") continue;
    const it = item as Record<string, unknown>;
    const c = consulta(String(it.chave ?? ""));
    if (!c) continue;
    const pedido: PedidoConsulta = { chave: c.chave };
    if (c.parametros.includes("dias")) {
      const d = Math.round(Number(it.dias));
      pedido.dias = Number.isFinite(d) && d >= 0 && d <= 365 ? d : 5;
    }
    if (c.parametros.includes("os")) {
      const os = String(it.os ?? "").replace(/\D/g, "").slice(0, 7);
      if (!os) continue;
      pedido.os = os;
    }
    if (c.parametros.includes("texto")) {
      const t = String(it.texto ?? "").replace(/[^\p{L}\p{N} .&-]/gu, "").trim().slice(0, 60);
      if (!t) continue;
      pedido.texto = t;
    }
    if (!consultas.some((x) => JSON.stringify(x) === JSON.stringify(pedido))) consultas.push(pedido);
    if (consultas.length === 3) break;
  }
  const esclarecer = typeof j.esclarecer === "string" && j.esclarecer.trim() ? j.esclarecer.trim().slice(0, 200) : null;
  return { consultas, esclarecer: consultas.length ? null : esclarecer, semConsulta: !consultas.length && !esclarecer };
}

// ───────────────────────── Etapa 2: escrever a resposta ─────────────────────────

export const INSTRUCOES_RESPOSTA = [
  "Você é o assistente da gerência da BSH Norte (assistência técnica de ferramentas, Manaus). Fale em português do Brasil, simples e direto, como um colega.",
  "Responda à pergunta do gestor usando SOMENTE os resultados das consultas enviados abaixo.",
  "Regras de ouro:",
  "- Nunca invente número, OS, valor, nome ou data. Todo número que você escrever tem que estar nos resultados.",
  "- Não refaça contas: use os totais que já vêm prontos no resumo de cada consulta.",
  "- Comece pela resposta direta (1 frase). Depois, no máximo 3 frases ou 5 itens curtos com o que importa (as OS mais urgentes, o maior valor, quem é o dono).",
  "- Cite OS pelo número (ex.: OS 95018). Valores em R$ como vieram.",
  "- Se os resultados não respondem, diga com franqueza o que falta. Não chute.",
  "- Você não faz ações (mensagem a cliente, mudar situação no Bling, valores). Se pedirem, diga que isso fica com a equipe.",
  "- Sem markdown pesado: texto corrido ou lista com hífen. Sem títulos.",
].join("\n");

/** Resultados num texto compacto para a IA (no máximo 25 linhas por consulta). */
export function textoDosResultados(resultados: Resultado[]): string {
  return resultados.map((r, i) => {
    const linhas = r.linhas.slice(0, 25).map((l) => "  - " + r.colunas.map((c) => `${c.rotulo}: ${formatarValor(l[c.chave] ?? null, c.tipo)}`).join(" | "));
    const mais = r.linhas.length > 25 ? `\n  (mais ${r.linhas.length - 25} linhas não mostradas)` : "";
    return `Consulta ${i + 1}: ${r.titulo}\nResumo do sistema: ${r.resumo}\n${linhas.join("\n")}${mais}\nFonte: ${r.fonte}`;
  }).join("\n\n");
}

function formatarValor(v: string | number | null, tipo?: string): string {
  if (v == null || v === "") return "—";
  if (tipo === "reais" && typeof v === "number") return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return String(v);
}

export function textoParaResposta(pergunta: string, resultados: Resultado[], historico: Turno[]): string {
  const ant = historico.slice(-4).map((t) => `${t.quem === "gestor" ? "Gestor" : "Assistente"}: ${t.texto.slice(0, 300)}`).join("\n");
  return `${ant ? `Conversa anterior:\n${ant}\n\n` : ""}Pergunta do gestor: ${pergunta.slice(0, 600)}\n\nResultados das consultas do sistema:\n\n${textoDosResultados(resultados)}`;
}

// ───────────────────────── Trava contra número inventado ─────────────────────────

const RE_NUMERO = /\d+(?:[.,]\d+)*/g;

/** Forma comparável de um número: "1.180,00" → "1180", "67%" → "67", "R$ 300,50" → "300.5". */
export function normalizarNumero(t: string): string {
  let s = t;
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  else s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : t;
}

export function numerosDe(texto: string): Set<string> {
  const r = new Set<string>();
  for (const m of texto.matchAll(RE_NUMERO)) {
    r.add(normalizarNumero(m[0]));
    // Datas "14/12" e horas "15:20" também valem por partes.
    for (const p of m[0].split(/[.,]/)) r.add(normalizarNumero(p));
  }
  return r;
}

/**
 * Apaga as frases (ou itens) com número que não está nos dados permitidos.
 * Números de 0 a 10 passam (contagens como "3 delas").
 */
export function travarNumeros(texto: string, permitidos: string): { texto: string; removidas: string[] } {
  const ok = numerosDe(permitidos);
  const pedacos = texto.split(/(?<=[.!?])\s+|\n+/).map((p) => p.trim()).filter(Boolean);
  const ficam: string[] = [];
  const removidas: string[] = [];
  for (const p of pedacos) {
    const nums = [...p.matchAll(RE_NUMERO)].map((m) => normalizarNumero(m[0]));
    const ruim = nums.some((n) => !ok.has(n) && !(Number(n) >= 0 && Number(n) <= 10 && Number.isInteger(Number(n))));
    (ruim ? removidas : ficam).push(p);
  }
  const quebraLinha = /\n/.test(texto);
  return { texto: ficam.join(quebraLinha ? "\n" : " "), removidas };
}

/** Resposta sem IA (quando a IA falha ou a trava apaga tudo): os resumos fixos das consultas. */
export const respostaFixa = (resultados: Resultado[]) => resultados.map((r) => r.resumo).join("\n");

export const RESPOSTA_SEM_CONSULTA =
  "Ainda não tenho esse dado no sistema, então não vou chutar. Anotei a pergunta na lista de perguntas sem resposta para você decidir se vale criar.";
