import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { supabaseUrl } from "@/lib/config";

// Ligação SOMENTE LEITURA com o Bling (API v3), pelo app próprio
// "BSH Painel OS" (separado do Make). Tokens ficam cifrados na tabela
// credenciais_integracao e nunca saem do servidor.
//
// Leitura: blingGet. Escrita (pedaço 5, autorizado pelo gestor em 16/12/2026
// para o teste de gravar OS): blingEscrever, usado só por src/lib/bling-gravacao.ts.

// Em teste local, um Bling simulado em 127.0.0.1 pode substituir a API real.
const SIMULADO = process.env.BLING_API_SIMULADO_LOCAL ?? "";
export const BLING_API = /^http:\/\/127\.0\.0\.1:\d+$/.test(SIMULADO) ? SIMULADO : "https://api.bling.com.br/Api/v3";
export const BLING_AUTORIZAR = "https://www.bling.com.br/Api/v3/oauth/authorize";
const BLING_TOKEN = `${BLING_API}/oauth/token`;

export function blingConfigurado(): boolean {
  return Boolean(process.env.BLING_CLIENT_ID && process.env.BLING_CLIENT_SECRET);
}

function credenciaisApp() {
  const id = process.env.BLING_CLIENT_ID;
  const segredo = process.env.BLING_CLIENT_SECRET;
  if (!id || !segredo) throw new ErroBling("SEM_APP", "Client ID/Secret do Bling não configurados.");
  return { id, segredo };
}

export class ErroBling extends Error {
  constructor(public codigo: string, mensagem: string, public status?: number) {
    super(mensagem);
  }
}

// Cliente com a chave secreta só para a tabela de credenciais. Cada
// leitura vai ao banco de verdade: sem o sinal próprio, o Next reaproveita
// a mesma leitura dentro de uma tela e o token renovado não seria visto.
export function clienteAdmin() {
  const url = supabaseUrl();
  const chave = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !chave) throw new ErroBling("BANCO", "Chave secreta do Supabase não configurada no servidor.");
  return createClient(url, chave, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: (entrada: RequestInfo | URL, init?: RequestInit) =>
        fetch(entrada, { ...init, cache: "no-store", signal: init?.signal ?? new AbortController().signal }),
    },
  });
}

// ---------- cifra dos tokens (AES-256-GCM, chave derivada do segredo do app) ----------

function chaveCifra(): Buffer {
  const { segredo } = credenciaisApp();
  return Buffer.from(hkdfSync("sha256", segredo, "bsh-sistema-os", "credenciais-bling-v1", 32));
}

type Tokens = { access_token: string; refresh_token: string };

function cifrar(t: Tokens): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chaveCifra(), iv);
  const corpo = Buffer.concat([c.update(JSON.stringify(t), "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), corpo.toString("base64")].join(".");
}

function decifrar(s: string): Tokens {
  const [v, iv, tag, corpo] = s.split(".");
  if (v !== "v1") throw new ErroBling("CIFRA", "Formato de credencial desconhecido.");
  const d = createDecipheriv("aes-256-gcm", chaveCifra(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  const texto = Buffer.concat([d.update(Buffer.from(corpo, "base64")), d.final()]).toString("utf8");
  return JSON.parse(texto) as Tokens;
}

// ---------- troca e renovação de tokens ----------

type RespostaToken = { access_token: string; refresh_token: string; expires_in?: number };

async function pedirToken(corpo: Record<string, string>): Promise<RespostaToken> {
  const { id, segredo } = credenciaisApp();
  const r = await fetch(BLING_TOKEN, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "1.0",
      Authorization: `Basic ${Buffer.from(`${id}:${segredo}`).toString("base64")}`,
    },
    body: new URLSearchParams(corpo).toString(),
    cache: "no-store",
  });
  const json = (await r.json().catch(() => ({}))) as Partial<RespostaToken> & { error?: unknown };
  if (!r.ok || !json.access_token || !json.refresh_token) {
    // Nunca repassa o corpo (pode conter dados sensíveis); só o código.
    throw new ErroBling(r.status === 400 || r.status === 401 ? "RECONECTAR" : "TOKEN", `Bling recusou o token (HTTP ${r.status}).`, r.status);
  }
  return json as RespostaToken;
}

async function gravar(t: RespostaToken, conectadoPor: string | null, versaoAnterior: number | null) {
  const admin = clienteAdmin();
  const agora = Date.now();
  const linha = {
    servico: "bling",
    dados_cifrados: cifrar({ access_token: t.access_token, refresh_token: t.refresh_token }),
    expira_em: new Date(agora + (t.expires_in ?? 21600) * 1000).toISOString(),
    renovacao_expira_em: new Date(agora + 30 * 86400 * 1000).toISOString(),
    ultimo_erro: null as string | null,
  };
  if (versaoAnterior === null) {
    const { error } = await admin.from("credenciais_integracao").upsert({
      ...linha,
      versao: 1,
      conectado_por: conectadoPor,
      conectado_em: new Date(agora).toISOString(),
      renovado_em: null,
    });
    if (error) throw new ErroBling("BANCO", "Não consegui guardar a conexão com o Bling.");
    return true;
  }
  // Renovação: só grava se ninguém renovou antes (versão igual).
  const { data, error } = await admin
    .from("credenciais_integracao")
    .update({ ...linha, versao: versaoAnterior + 1, renovado_em: new Date(agora).toISOString() })
    .eq("servico", "bling")
    .eq("versao", versaoAnterior)
    .select("versao");
  if (error) throw new ErroBling("BANCO", "Não consegui guardar a renovação do Bling.");
  return (data ?? []).length > 0;
}

/** Troca o código recebido no retorno do Bling pelos tokens e guarda. */
export async function conectarComCodigo(codigo: string, usuarioId: string) {
  const t = await pedirToken({ grant_type: "authorization_code", code: codigo });
  await gravar(t, usuarioId, null);
}

export type SituacaoConexao = {
  conectado: boolean;
  expiraEm?: string;
  renovacaoExpiraEm?: string;
  conectadoEm?: string;
  renovadoEm?: string | null;
  ultimoErro?: string | null;
};

export async function situacaoConexao(): Promise<SituacaoConexao> {
  const { data } = await clienteAdmin()
    .from("credenciais_integracao")
    .select("expira_em, renovacao_expira_em, conectado_em, renovado_em, ultimo_erro")
    .eq("servico", "bling")
    .maybeSingle();
  if (!data) return { conectado: false };
  return {
    conectado: true,
    expiraEm: data.expira_em,
    renovacaoExpiraEm: data.renovacao_expira_em,
    conectadoEm: data.conectado_em,
    renovadoEm: data.renovado_em,
    ultimoErro: data.ultimo_erro,
  };
}

async function anotarErro(texto: string) {
  await clienteAdmin().from("credenciais_integracao").update({ ultimo_erro: texto.slice(0, 200) }).eq("servico", "bling");
}

/** Token de acesso válido; renova sozinho quando faltam menos de 10 min. */
async function tokenDeAcesso(forcarRenovacao = false): Promise<string> {
  const admin = clienteAdmin();
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const { data } = await admin
      .from("credenciais_integracao")
      .select("dados_cifrados, expira_em, versao")
      .eq("servico", "bling")
      .maybeSingle();
    if (!data) throw new ErroBling("DESCONECTADO", "O sistema ainda não está conectado ao Bling.");
    const t = decifrar(data.dados_cifrados);
    const valido = new Date(data.expira_em).getTime() - Date.now() > 10 * 60 * 1000;
    if (valido && !forcarRenovacao) return t.access_token;
    try {
      const novo = await pedirToken({ grant_type: "refresh_token", refresh_token: t.refresh_token });
      if (await gravar(novo, null, data.versao)) return novo.access_token;
      // Outro acesso renovou ao mesmo tempo: lê de novo.
    } catch (e) {
      // Se outro acesso renovou primeiro, o refresh antigo pode ter caído: relê.
      const { data: atual } = await admin.from("credenciais_integracao").select("versao").eq("servico", "bling").maybeSingle();
      if (atual && atual.versao !== data.versao) {
        forcarRenovacao = false;
        continue;
      }
      if (e instanceof ErroBling) await anotarErro(e.message);
      throw e;
    }
    forcarRenovacao = false;
  }
  throw new ErroBling("TOKEN", "Não consegui renovar o acesso ao Bling.");
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Contagem de pedidos ao Bling (medição da importação). */
export const medidorBling = { chamadas: 0, limites429: 0 };

/**
 * GET na API do Bling (somente leitura). O limite do Bling é 3 pedidos
 * por segundo, dividido com o Make: em 429 (sinal de que o Make está rodando)
 * espera mais e tenta de novo, para deixar o Make terminar primeiro.
 */
export async function blingGet<T = unknown>(caminho: string, params?: Record<string, string | number | string[] | undefined>): Promise<T> {
  const url = new URL(`${BLING_API}${caminho}`);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v === undefined || v === "") continue;
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
    else url.searchParams.set(k, String(v));
  }
  let renovou = false;
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    const token = await tokenDeAcesso(renovou);
    medidorBling.chamadas++;
    const r = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (r.status === 429) {
      medidorBling.limites429++;
      await espera(2000 * (tentativa + 1));
      continue;
    }
    if (r.status === 401 && !renovou) {
      renovou = true;
      continue;
    }
    if (r.status === 404) throw new ErroBling("NAO_ENCONTRADO", "Não encontrado no Bling.", 404);
    if (!r.ok) throw new ErroBling("HTTP", `O Bling respondeu HTTP ${r.status}.`, r.status);
    return (await r.json()) as T;
  }
  await anotarOcupado("GET", caminho);
  throw new ErroBling("LIMITE", "O Bling está ocupado (limite de pedidos). Tente de novo em instantes.");
}

/** Tempo máximo de espera por uma escrita no Bling (depois disso o resultado é INCERTO). */
export const TEMPO_LIMITE_ESCRITA_MS = 25_000;

/**
 * POST/PATCH na API do Bling (pedaço 5). Diferente do GET, NUNCA repete às
 * cegas: só tenta de novo quando o Bling recusou sem fazer nada (429 limite ou
 * 401 token vencido). Erro de rede = resultado INCERTO (a OS pode ter sido
 * criada): quem chama precisa conferir no Bling antes de tentar de novo, para
 * não criar OS duplicada.
 */
export async function blingEscrever<T = unknown>(metodo: "POST" | "PATCH" | "PUT", caminho: string, corpo?: unknown, limiteMs = TEMPO_LIMITE_ESCRITA_MS): Promise<{ status: number; json: T | null }> {
  let renovou = false;
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    const token = await tokenDeAcesso(renovou);
    medidorBling.chamadas++;
    let r: Response;
    // Tempo limite (20/12/2026): sem ele, um Bling travado segurava a gravação até o servidor
    // derrubar a função no meio, deixando a tentativa pendurada.
    const parar = new AbortController();
    const relogio = setTimeout(() => parar.abort(), limiteMs);
    try {
      r = await fetch(`${BLING_API}${caminho}`, {
        method: metodo,
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        cache: "no-store",
        signal: parar.signal,
      });
    } catch {
      clearTimeout(relogio);
      throw new ErroBling("INCERTO", "A ligação com o Bling caiu ou demorou demais no meio do envio. O Bling pode ter gravado: confira antes de tentar de novo.");
    }
    if (r.status === 429) {
      clearTimeout(relogio);
      medidorBling.limites429++;
      await espera(2000 * (tentativa + 1));
      continue;
    }
    if (r.status === 401 && !renovou) {
      clearTimeout(relogio);
      renovou = true;
      continue;
    }
    let texto: string;
    try {
      texto = await r.text();
    } catch {
      throw new ErroBling("INCERTO", `O Bling respondeu (HTTP ${r.status}), mas a resposta chegou cortada. Confira no Bling antes de tentar de novo.`, r.status);
    } finally {
      clearTimeout(relogio);
    }
    // Erro do lado do Bling (500, 502, 503, 504) ou demora (408): o pedido pode ter sido gravado
    // mesmo assim. Nunca tratar como "não gravou" (auditoria de 20/12/2026).
    if (r.status >= 500 || r.status === 408) {
      throw new ErroBling("INCERTO", `O Bling deu erro do lado dele (HTTP ${r.status}). Pode ter gravado mesmo assim: confira antes de tentar de novo.`, r.status);
    }
    let json: T | null = null;
    try { json = texto ? (JSON.parse(texto) as T) : null; } catch { json = null; }
    if (r.status === 403) throw new ErroBling("SEM_PERMISSAO", "O Bling recusou: o aplicativo do sistema não tem permissão de escrita em Ordens de Serviço (escopo). Libere o escopo e conecte de novo no Diagnóstico.", 403);
    if (!r.ok) {
      const detalhe = mensagemErroApi(json);
      throw new ErroBling("HTTP", `O Bling recusou (HTTP ${r.status})${detalhe ? `: ${detalhe}` : "."}`, r.status);
    }
    await anotarEscrita(metodo, caminho, r.status, json);
    return { status: r.status, json };
  }
  await anotarOcupado(metodo, caminho);
  throw new ErroBling("LIMITE", "O Bling está ocupado (limite de pedidos). Nada foi gravado. Tente de novo em instantes.");
}

/** Anota com a hora cada "Bling ocupado" (gestor, 01/01/2027). Só o caminho, sem os filtros (podem ter celular ou nome). */
async function anotarOcupado(metodo: string, caminho: string): Promise<void> {
  try {
    const { error } = await clienteAdmin().from("bling_ocupado").insert({ metodo, caminho: caminho.split("?")[0].slice(0, 200) });
    if (error) console.error("bling_ocupado", metodo, error.message);
  } catch (e) {
    console.error("bling_ocupado", e instanceof Error ? e.message : e);
  }
}

/**
 * Memória da operação (fase 0, 17/12/2026): anota cada escrita do sistema numa OS do Bling,
 * para separar depois "mudou pelo sistema" de "mudou direto no Bling". Nunca derruba a escrita.
 */
async function anotarEscrita(metodo: string, caminho: string, status: number, json: unknown): Promise<void> {
  try {
    const m = /^\/ordens\/servico\/(\d+)/.exec(caminho);
    const criada = /^\/ordens\/servico\/?$/.test(caminho) ? (json as { data?: { id?: number } } | null)?.data?.id : undefined;
    const blingId = m ? Number(m[1]) : criada ?? null;
    if (blingId == null && !caminho.startsWith("/ordens/servico")) return;
    const { error } = await clienteAdmin().from("escritas_bling").insert({ bling_id: blingId, metodo, caminho: caminho.slice(0, 200), status });
    if (error) console.error("escritas_bling", error.message);
  } catch (e) {
    console.error("escritas_bling", e instanceof Error ? e.message : e);
  }
}

/** Texto do erro de validação do Bling (sem dados do token). */
function mensagemErroApi(json: unknown): string {
  const e = (json as { error?: { message?: string; description?: string; fields?: { msg?: string; element?: string }[] } } | null)?.error;
  if (!e) return "";
  const campos = (e.fields ?? []).map((f) => [f.element, f.msg].filter(Boolean).join(": ")).filter(Boolean);
  return [e.description || e.message, ...campos].filter(Boolean).join(" | ").slice(0, 400);
}

/** Estado anti-falsificação do retorno do OAuth. */
export function novoEstado(): string {
  return randomBytes(24).toString("base64url");
}
