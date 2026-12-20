"use server";

import { revalidatePath } from "next/cache";
import { exigirGestor } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { lerConfigIA, perguntarIA, salvarConfigIA } from "@/lib/ia-porta";
import { caso, contextoDoCaso, INSTRUCOES } from "@/lib/ia-casos";
import { normalizarConfig, TAREFAS, type Provedor } from "@/lib/ia-precos";
import { lerVersao, salvarVersao } from "@/lib/revisao-ia-documento";
import { salvarLinhasMaquina, salvarLimitesRisco, testarDocumentoMestre, usarDocumentoMestre, validarEnsinamento } from "@/lib/revisao-ia-servidor";
import { LIMITES_PADRAO } from "@/lib/riscos-revisao";
import { lerListaLinhas } from "@/lib/chance-fechar";

// Tela IA (só gestor). Nada aqui grava no Bling nem manda mensagem: só configura a
// porta de IA e roda/avalia o teste cego.

export async function salvarConfiguracao(form: FormData): Promise<{ erro?: string; ok?: string }> {
  const usuario = await exigirGestor();
  const atual = await lerConfigIA();
  const tarefas = { ...atual.tarefas };
  for (const t of TAREFAS) {
    const prov = String(form.get(`provedor_${t.chave}`) ?? "");
    tarefas[t.chave] = {
      provedor: prov === "openai" || prov === "anthropic" ? prov : null,
      modelo_openai: String(form.get(`openai_${t.chave}`) ?? atual.tarefas[t.chave].modelo_openai),
      modelo_anthropic: String(form.get(`anthropic_${t.chave}`) ?? atual.tarefas[t.chave].modelo_anthropic),
    };
  }
  const teto = Number(String(form.get("teto") ?? "").replace(",", "."));
  if (!Number.isFinite(teto) || teto < 0 || teto > 1000) return { erro: "Teto inválido (de 0 a 1.000 dólares)." };
  const erro = await salvarConfigIA(normalizarConfig({ teto_usd: teto, reserva: form.get("reserva") === "on", tarefas }), usuario.id);
  if (erro) return { erro: `Não consegui salvar: ${erro}` };
  revalidatePath("/ia");
  return { ok: "Configuração salva." };
}

export async function novaRodada(): Promise<{ erro?: string; rodada?: number }> {
  const usuario = await exigirGestor();
  const { data, error } = await clienteAdmin().from("ia_testes").insert({ criado_por: usuario.id }).select("rodada").single();
  if (error) return { erro: `Não consegui criar a rodada: ${error.message}` };
  revalidatePath("/ia");
  return { rodada: data.rodada };
}

/**
 * Roda um caso nos dois provedores ao mesmo tempo, com as mesmas instruções e dados.
 * Quem fica A ou B é sorteado aqui e só aparece depois de "Revelar".
 */
export async function rodarCaso(rodada: number, casoId: string): Promise<{ erro?: string }> {
  const usuario = await exigirGestor();
  const c = caso(casoId);
  if (!c || !Number.isSafeInteger(rodada)) return { erro: "Caso inválido." };
  const admin = clienteAdmin();
  const { data: teste } = await admin.from("ia_testes").select("revelado").eq("rodada", rodada).maybeSingle();
  if (!teste) return { erro: "Rodada não encontrada." };
  if (teste.revelado) return { erro: "Esta rodada já foi revelada. Comece uma nova." };

  const config = await lerConfigIA();
  const cfg = config.tarefas[c.tarefa];
  let texto: string;
  try {
    texto = await contextoDoCaso(c);
  } catch (e) {
    return { erro: `Não consegui juntar os dados do caso: ${e instanceof Error ? e.message : e}` };
  }
  const provedores: Provedor[] = Math.random() < 0.5 ? ["openai", "anthropic"] : ["anthropic", "openai"];
  const respostas = await Promise.all(provedores.map((prov) =>
    perguntarIA({
      tarefa: c.tarefa, instrucoes: INSTRUCOES[c.tarefa], texto, usuarioId: usuario.id, origem: "teste",
      provedor: prov, modelo: prov === "openai" ? cfg.modelo_openai : cfg.modelo_anthropic,
    }),
  ));
  const linhas = respostas.map((r, i) => ({
    rodada, caso: c.id, tarefa: c.tarefa, rotulo: i === 0 ? "A" : "B", provedor: provedores[i],
    modelo: r.modelo || (provedores[i] === "openai" ? cfg.modelo_openai : cfg.modelo_anthropic),
    resposta: r.texto || null, erro: r.ok ? null : (r.erro ?? "Erro"), custo_usd: r.custoUSD, ms: r.ms,
    nota: null, erro_grave: false, comentario: null, avaliado_em: null, criado_em: new Date().toISOString(),
  }));
  const { error } = await admin.from("ia_teste_respostas").upsert(linhas, { onConflict: "rodada,caso,rotulo" });
  if (error) return { erro: `Não consegui guardar as respostas: ${error.message}` };
  revalidatePath("/ia");
  return {};
}

export async function avaliar(id: string, nota: number | null, erroGrave: boolean, comentario: string): Promise<{ erro?: string }> {
  await exigirGestor();
  if (nota != null && !(Number.isInteger(nota) && nota >= 1 && nota <= 5)) return { erro: "Nota de 1 a 5." };
  const { error } = await clienteAdmin().from("ia_teste_respostas").update({
    nota, erro_grave: Boolean(erroGrave), comentario: String(comentario ?? "").trim().slice(0, 500) || null,
    avaliado_em: new Date().toISOString(),
  }).eq("id", id);
  if (error) return { erro: `Não consegui salvar a nota: ${error.message}` };
  revalidatePath("/ia");
  return {};
}

export async function revelar(rodada: number): Promise<{ erro?: string }> {
  await exigirGestor();
  const { error } = await clienteAdmin().from("ia_testes")
    .update({ revelado: true, revelado_em: new Date().toISOString() }).eq("rodada", rodada);
  if (error) return { erro: `Não consegui revelar: ${error.message}` };
  revalidatePath("/ia");
  return {};
}

// ───────────── Documento mestre da revisão da IA (gestor, 20/12/2026) ─────────────

export async function salvarDocumentoMestre(texto: string, nota: string): Promise<{ erro?: string; ok?: string }> {
  const usuario = await exigirGestor();
  const r = await salvarVersao(String(texto ?? ""), String(nota ?? ""), usuario.id);
  if (r.erro) return { erro: `Não consegui salvar: ${r.erro}` };
  revalidatePath("/ia");
  return { ok: r.igual ? `Nada mudou: o texto é igual à versão ${r.versao}.` : `Versão ${r.versao} salva.` };
}

export async function verVersaoDocumento(versao: number): Promise<{ erro?: string; texto?: string }> {
  await exigirGestor();
  if (!Number.isSafeInteger(versao)) return { erro: "Versão inválida." };
  const d = await lerVersao(versao);
  return d ? { texto: d.texto } : { erro: "Versão não encontrada." };
}

export async function usarDocumentoNasRevisoes(usar: boolean): Promise<{ erro?: string }> {
  const usuario = await exigirGestor();
  const erro = await usarDocumentoMestre(Boolean(usar), usuario.id);
  if (erro) return { erro: `Não consegui mudar: ${erro}` };
  revalidatePath("/ia");
  return {};
}

/** Teste do documento mestre numa OS já revisada: mesma OS, mesmos dados, só muda o documento. Nada é gravado. */
export async function testarDocumento(numero: string): Promise<Awaited<ReturnType<typeof testarDocumentoMestre>>> {
  const usuario = await exigirGestor();
  return testarDocumentoMestre(String(numero ?? ""), usuario.id);
}

/** Limites do radar de riscos (gestor): campos numéricos do formulário; vazio = padrão. */
export async function salvarLimites(form: FormData): Promise<void> {
  const usuario = await exigirGestor();
  const valores: Record<string, unknown> = {};
  for (const k of Object.keys(LIMITES_PADRAO)) {
    const v = String(form.get(k) ?? "").replace(",", ".").trim();
    if (v) valores[k] = Number(v);
  }
  if (form.get("padrao") === "1") for (const k of Object.keys(valores)) delete valores[k];
  await salvarLimitesRisco(valores, usuario.id);
  revalidatePath("/ia");
}

/** Linhas de máquina indústria/hobby da chance de fechar ("Voltar à proposta" = lista inicial). */
export async function salvarLinhas(form: FormData): Promise<void> {
  const usuario = await exigirGestor();
  const valor = form.get("padrao") === "1" ? null : { industria: lerListaLinhas(String(form.get("industria") ?? "")), hobby: lerListaLinhas(String(form.get("hobby") ?? "")) };
  await salvarLinhasMaquina(valor, usuario.id);
  revalidatePath("/ia");
}

/** Gestor valida (ou retira) um ensinamento: só os validados entram nas próximas revisões. */
export async function validarEnsino(form: FormData): Promise<void> {
  const usuario = await exigirGestor();
  const id = Number(form.get("id"));
  if (!Number.isSafeInteger(id) || id <= 0) return;
  await validarEnsinamento(id, form.get("validar") === "1", usuario.id);
  revalidatePath("/ia");
}
