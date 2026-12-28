import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI, { toFile } from "openai";
import { clienteAdmin } from "@/lib/supabase/admin";
import {
  custoAudioUSD, custoUSD, MODELO_AUDIO, inicioDoMesManaus, normalizarConfig, situacaoTeto,
  type ConfigIA, type Provedor, type Tarefa,
} from "@/lib/ia-precos";

// Porta de IA (gestor, 16/12/2026): toda chamada à IA do sistema passa por aqui.
// - Chaves PRÓPRIAS do sistema, só na Vercel: OPENAI_API_KEY e ANTHROPIC_API_KEY
//   (separadas da chave que o Make usa).
// - Teto do mês (os dois provedores juntos): ao chegar ao teto, para de chamar.
// - Cada chamada é anotada em ia_chamadas (tokens, custo, tempo), sem o texto.
// - SÓ LEITURA: a porta só devolve texto. Nada aqui grava no Bling nem manda mensagem.

/** Foto para a IA ler. `rotulo` vai escrito antes dela, para a resposta dizer de qual foto veio. */
export type ImagemIA = { rotulo: string; tipo: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; base64: string };

export type PedidoIA = {
  tarefa: Tarefa;
  instrucoes: string;
  texto: string;
  imagens?: ImagemIA[];
  usuarioId?: string | null;
  origem?: "uso" | "teste";
  /** Para o teste cego: força provedor e modelo. No uso normal vem da configuração. */
  provedor?: Provedor;
  modelo?: string;
  /**
   * Provedor e modelo usados quando o gestor ainda não escolheu o desta tarefa na tela IA
   * (revisão automática das OS orçadas, 17/12/2026). Não desliga a reserva.
   */
  padrao?: { provedor: Provedor; modelo: string };
  /** Tempo máximo de espera, sem repetir a chamada (conversa ao vivo). Sem isso: 2 minutos. */
  tempoMs?: number;
};

export type RespostaIA = {
  ok: boolean;
  texto: string;
  erro?: string;
  provedor: Provedor | null;
  modelo: string;
  custoUSD: number;
  ms: number;
};

export const chaveDoProvedor = (p: Provedor) =>
  Boolean(p === "openai" ? process.env.OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY);

export async function lerConfigIA(): Promise<ConfigIA> {
  const { data } = await clienteAdmin().from("parametros_loja").select("valor").eq("chave", "ia").maybeSingle();
  return normalizarConfig(data?.valor);
}

export async function salvarConfigIA(config: ConfigIA, usuarioId: string): Promise<string | null> {
  const { error } = await clienteAdmin().from("parametros_loja").upsert({
    chave: "ia", valor: normalizarConfig(config), atualizado_em: new Date().toISOString(), atualizado_por: usuarioId,
  });
  return error ? error.message : null;
}

export type LinhaGasto = { tarefa: string; provedor: string; modelo: string; origem: string; chamadas: number; custo: number; erros: number };

/** Gasto do mês corrente (fuso de Manaus), total e por tarefa/provedor/modelo. */
export async function gastoDoMes(): Promise<{ total: number; chamadas: number; linhas: LinhaGasto[] }> {
  const admin = clienteAdmin();
  const desde = inicioDoMesManaus();
  const linhas = new Map<string, LinhaGasto>();
  let total = 0;
  let chamadas = 0;
  for (let de = 0; ; de += 1000) {
    const { data, error } = await admin.from("ia_chamadas")
      .select("tarefa, provedor, modelo, origem, custo_usd, ok")
      .gte("criado_em", desde).order("id").range(de, de + 999);
    if (error) throw new Error(`Não consegui ler o gasto com IA: ${error.message}`);
    for (const c of data ?? []) {
      const custo = Number(c.custo_usd) || 0;
      total += custo;
      chamadas += 1;
      const k = `${c.tarefa}|${c.provedor}|${c.modelo}|${c.origem}`;
      const l = linhas.get(k) ?? { tarefa: c.tarefa, provedor: c.provedor, modelo: c.modelo, origem: c.origem, chamadas: 0, custo: 0, erros: 0 };
      l.chamadas += 1;
      l.custo += custo;
      if (!c.ok) l.erros += 1;
      linhas.set(k, l);
    }
    if (!data || data.length < 1000) break;
  }
  return { total, chamadas, linhas: [...linhas.values()].sort((a, b) => b.custo - a.custo) };
}

async function anotar(p: PedidoIA, provedor: Provedor, modelo: string, r: { entrada: number; saida: number; custo: number; ms: number; erro?: string }) {
  await clienteAdmin().from("ia_chamadas").insert({
    usuario_id: p.usuarioId ?? null, tarefa: p.tarefa, provedor, modelo, origem: p.origem ?? "uso",
    tokens_entrada: r.entrada, tokens_saida: r.saida, custo_usd: r.custo, ms: r.ms,
    ok: !r.erro, erro: r.erro ? r.erro.slice(0, 500) : null,
  });
}

const MAX_SAIDA = 8000;

const espera = (tempoMs?: number) => (tempoMs ? { timeout: tempoMs, maxRetries: 0 } : { timeout: 120_000 });

async function chamarAnthropic(modelo: string, instrucoes: string, texto: string, tempoMs?: number, imagens: ImagemIA[] = []) {
  const cliente = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, ...espera(tempoMs) });
  // Opus 5.5 e Sonnet 5.5: se o filtro de segurança recusar, o próprio servidor da
  // Anthropic tenta de novo num modelo reserva (fallbacks "default"). Haiku não tem.
  const comReserva = modelo === "claude-opus-5-5" || modelo === "claude-sonnet-5-5";
  const r = await cliente.beta.messages.create({
    model: modelo,
    max_tokens: MAX_SAIDA,
    system: instrucoes,
    messages: [{ role: "user", content: imagens.length ? [
      ...imagens.flatMap((i) => [{ type: "text" as const, text: `${i.rotulo}:` }, { type: "image" as const, source: { type: "base64" as const, media_type: i.tipo, data: i.base64 } }]),
      { type: "text" as const, text: texto },
    ] : texto }],
    ...(comReserva ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  });
  if (r.stop_reason === "refusal") {
    return { texto: "", entrada: r.usage.input_tokens, saida: r.usage.output_tokens, erro: "A IA recusou responder." };
  }
  const saida = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
  return {
    texto: saida, entrada: r.usage.input_tokens + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0),
    saida: r.usage.output_tokens,
    erro: saida ? undefined : (r.stop_reason === "max_tokens" ? "A resposta passou do tamanho máximo." : "Resposta vazia."),
  };
}

async function chamarOpenAI(modelo: string, instrucoes: string, texto: string, tempoMs?: number, imagens: ImagemIA[] = []) {
  const cliente = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, ...espera(tempoMs) });
  const r = await cliente.responses.create({ model: modelo, instructions: instrucoes,
    input: imagens.length ? [{ role: "user", content: [
      ...imagens.flatMap((i) => [{ type: "input_text" as const, text: `${i.rotulo}:` }, { type: "input_image" as const, detail: "high" as const, image_url: `data:${i.tipo};base64,${i.base64}` }]),
      { type: "input_text", text: texto },
    ] }] : texto,
    max_output_tokens: MAX_SAIDA });
  const saida = (r.output_text ?? "").trim();
  return {
    texto: saida, entrada: r.usage?.input_tokens ?? 0, saida: r.usage?.output_tokens ?? 0,
    erro: saida ? undefined : (r.status === "incomplete" ? "A resposta passou do tamanho máximo." : "Resposta vazia."),
  };
}

function mensagemErro(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/401|invalid.*key|authentication/i.test(m)) return "Chave da IA recusada pelo provedor (confira a variável na Vercel).";
  if (/429|rate limit|quota|insufficient/i.test(m)) return "Provedor sem crédito ou com limite atingido.";
  if (/timeout|timed out/i.test(m)) return "A IA demorou demais para responder.";
  return m.slice(0, 300);
}

/** Uma chamada à IA, respeitando o teto do mês. Nunca lança erro: devolve ok=false com o motivo. */
export async function perguntarIA(p: PedidoIA): Promise<RespostaIA> {
  const config = await lerConfigIA();
  const cfg = config.tarefas[p.tarefa];
  const provedor = p.provedor ?? cfg.provedor ?? p.padrao?.provedor ?? null;
  const vazio = (erro: string, prov: Provedor | null = provedor ?? null, mod = ""): RespostaIA =>
    ({ ok: false, texto: "", erro, provedor: prov, modelo: mod, custoUSD: 0, ms: 0 });
  if (!provedor) return vazio("Escolha o provedor desta tarefa na tela IA (depois do teste cego).");

  const { total } = await gastoDoMes();
  if (situacaoTeto(total, config.teto_usd) === "parado") {
    return vazio(`Limite do mês atingido (US$ ${config.teto_usd}). Só o gestor aumenta, na tela IA.`);
  }

  const tentar = async (prov: Provedor, mod: string): Promise<RespostaIA> => {
    if (!chaveDoProvedor(prov)) return vazio(`Chave do provedor ${prov} ausente na Vercel.`, prov, mod);
    const inicio = Date.now();
    try {
      const r = prov === "openai" ? await chamarOpenAI(mod, p.instrucoes, p.texto, p.tempoMs, p.imagens) : await chamarAnthropic(mod, p.instrucoes, p.texto, p.tempoMs, p.imagens);
      const ms = Date.now() - inicio;
      const custo = custoUSD(mod, r.entrada, r.saida);
      await anotar(p, prov, mod, { entrada: r.entrada, saida: r.saida, custo, ms, erro: r.erro });
      return { ok: !r.erro, texto: r.texto, erro: r.erro, provedor: prov, modelo: mod, custoUSD: custo, ms };
    } catch (e) {
      const ms = Date.now() - inicio;
      const erro = mensagemErro(e);
      await anotar(p, prov, mod, { entrada: 0, saida: 0, custo: 0, ms, erro });
      return { ...vazio(erro, prov, mod), ms };
    }
  };

  const usaPadrao = !p.provedor && !cfg.provedor && p.padrao;
  const primeira = await tentar(provedor, p.modelo ?? (usaPadrao ? p.padrao!.modelo : provedor === "openai" ? cfg.modelo_openai : cfg.modelo_anthropic));
  // Reserva: só no uso normal, e só se o gestor ligou. O teste cego nunca troca de provedor.
  if (primeira.ok || p.provedor || !config.reserva) return primeira;
  const outro: Provedor = provedor === "openai" ? "anthropic" : "openai";
  const segunda = await tentar(outro, outro === "openai" ? cfg.modelo_openai : cfg.modelo_anthropic);
  return segunda.ok ? segunda : primeira;
}

/** Áudio em texto (só a OpenAI transcreve). Mesmo teto do mês e mesmo registro das outras chamadas, sem guardar o que foi dito. */
export async function transcreverAudio(p: { tarefa: Tarefa; bytes: Uint8Array; nome: string; palavras: string[]; usuarioId?: string | null; tempoMs?: number }): Promise<{ ok: true; texto: string } | { ok: false; erro: string }> {
  const { teto_usd } = await lerConfigIA(), { total } = await gastoDoMes();
  if (situacaoTeto(total, teto_usd) === "parado") return { ok: false, erro: `Limite do mês atingido (US$ ${teto_usd}).` };
  if (!chaveDoProvedor("openai")) return { ok: false, erro: "Chave do provedor openai ausente na Vercel." };
  const inicio = Date.now(), pedido: PedidoIA = { tarefa: p.tarefa, instrucoes: "", texto: "", usuarioId: p.usuarioId };
  try {
    const cliente = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, ...espera(p.tempoMs) });
    const r = await cliente.audio.transcriptions.create({ model: MODELO_AUDIO, file: await toFile(p.bytes, p.nome), languages: ["pt"], keywords: p.palavras, response_format: "json" });
    const segundos = r.usage?.type === "duration" ? r.usage.seconds : null, texto = r.text.trim(), erro = texto ? undefined : "Áudio sem fala.";
    await anotar(pedido, "openai", MODELO_AUDIO, { entrada: r.usage?.type === "tokens" ? r.usage.input_tokens : 0, saida: r.usage?.type === "tokens" ? r.usage.output_tokens : 0, custo: custoAudioUSD(segundos, p.bytes.length), ms: Date.now() - inicio, erro });
    return erro ? { ok: false, erro } : { ok: true, texto };
  } catch (e) {
    const erro = mensagemErro(e);
    await anotar(pedido, "openai", MODELO_AUDIO, { entrada: 0, saida: 0, custo: 0, ms: Date.now() - inicio, erro });
    return { ok: false, erro };
  }
}
