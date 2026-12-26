"use server";

import { redirect } from "next/navigation";
import { exigirGestor } from "@/lib/usuario";
import { importarOsDoBling } from "@/lib/bling-importacao";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { clienteAdmin } from "@/lib/bling";
import { atualizarAgora } from "@/lib/bling-situacoes";
import { avisarAprovadasSemData, avisarEstoqueNaoBate } from "@/lib/oficina-servidor";
import { recalcularEstimativas } from "@/lib/estimativa-servidor";

/** Teste de importação (gestor, 08/12): 10 OS do Bling, só leitura, com medição. */
export async function importarTesteOs() {
  const eu = await exigirGestor();
  let destino: string;
  try {
    const r = await importarOsDoBling(10, eu.id);
    destino = `/diagnostico?importacao=${r.id}#importacao`;
  } catch (e) {
    destino = `/diagnostico?erro_importacao=${encodeURIComponent(mensagemErroBling(e))}#importacao`;
  }
  redirect(destino);
}

// ---------------- carga completa (OK do gestor em 08/12) ----------------

type TipoCarga = "os" | "clientes";
const ROTA: Record<TipoCarga, string> = { os: "/api/importacao/lote", clientes: "/api/importacao/clientes" };
const ANCORA: Record<TipoCarga, string> = { os: "carga", clientes: "carga-clientes" };

/** Endereço que a rotina do banco chama. Só o endereço PRINCIPAL (produção) serve. */
function urlDaCarga(tipo: TipoCarga): string | null {
  const base = process.env.CARGA_URL_BASE
    || (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return base ? `${base.replace(/\/$/, "")}${ROTA[tipo]}` : null;
}

async function iniciar(tipo: TipoCarga) {
  const eu = await exigirGestor();
  const url = urlDaCarga(tipo);
  const volta = `#${ANCORA[tipo]}`;
  if (!url) {
    redirect(`/diagnostico?erro_carga=${encodeURIComponent("A carga só pode ser iniciada no endereço principal do sistema (depois do merge).")}${volta}`);
  }
  const { error } = await clienteAdmin().rpc("iniciar_carga_bling", { p_tipo: tipo, p_url: url, p_usuario: eu.id });
  if (error) redirect(`/diagnostico?erro_carga=${encodeURIComponent("Não consegui iniciar: " + error.message)}${volta}`);
  redirect(`/diagnostico?carga=iniciada${volta}`);
}

export async function iniciarCargaCompleta() {
  await iniciar("os");
}

export async function iniciarCargaClientes() {
  await iniciar("clientes");
}

async function mudarCarga(tipo: TipoCarga, de: string[], para: string) {
  await exigirGestor();
  const admin = clienteAdmin();
  if (para === "rodando") {
    // Uma carga por vez: a outra que estiver rodando fica pausada.
    await admin.from("carga_os_bling").update({ situacao: "pausada", atualizado_em: new Date().toISOString() })
      .eq("situacao", "rodando").neq("tipo", tipo);
  }
  const { data: ultima } = await admin.from("carga_os_bling").select("id").eq("tipo", tipo)
    .order("iniciado_em", { ascending: false }).limit(1).maybeSingle();
  if (ultima) {
    await admin.from("carga_os_bling")
      .update({ situacao: para, atualizado_em: new Date().toISOString(), ...(para === "rodando" ? { ultimo_erro: null } : {}) })
      .eq("id", ultima.id).in("situacao", de);
  }
  if (para === "rodando") {
    // A rotina pode ter se desligado: liga de novo (mesmo agendamento).
    await admin.rpc("religar_rotina_carga");
  }
  redirect(`/diagnostico#${ANCORA[tipo]}`);
}

export async function pausarCarga(tipo: TipoCarga = "os") {
  await mudarCarga(tipo, ["rodando"], "pausada");
}

export async function continuarCarga(tipo: TipoCarga = "os") {
  await mudarCarga(tipo, ["pausada", "erro"], "rodando");
}

// ---------------- atualização da situação das OS (OK do gestor em 09/12) ----------------

function urlDaAtualizacao(): string | null {
  const base = process.env.CARGA_URL_BASE
    || (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return base ? `${base.replace(/\/$/, "")}/api/importacao/situacoes` : null;
}

export async function ligarAtualizacao() {
  const eu = await exigirGestor();
  const url = urlDaAtualizacao();
  if (!url) redirect(`/diagnostico?erro_atualizacao=${encodeURIComponent("A atualização automática só pode ser ligada no endereço principal do sistema.")}#atualizacao`);
  const { error } = await clienteAdmin().rpc("ligar_atualizacao_os_bling", { p_url: url, p_usuario: eu.id });
  if (error) redirect(`/diagnostico?erro_atualizacao=${encodeURIComponent("Não consegui ligar: " + error.message)}#atualizacao`);
  redirect("/diagnostico?atualizacao=ligada#atualizacao");
}

export async function desligarAtualizacao() {
  await exigirGestor();
  await clienteAdmin().rpc("desligar_atualizacao_os_bling");
  redirect("/diagnostico#atualizacao");
}

export async function atualizarSituacoesAgora() {
  await exigirGestor();
  let destino = "/diagnostico?atualizacao=feita#atualizacao";
  try {
    const r = await atualizarAgora();
    if (r) { await avisarAprovadasSemData(); await avisarEstoqueNaoBate(); }
    if (!r) destino = "/diagnostico?atualizacao=andamento#atualizacao";
  } catch (e) {
    destino = `/diagnostico?erro_atualizacao=${encodeURIComponent(mensagemErroBling(e))}#atualizacao`;
  }
  redirect(destino);
}

/** Estimativa de gasto por modelo (gestor, 16/12): recalcula agora, sem esperar a madrugada. Só lê o nosso banco. */
export async function recalcularEstimativasAgora() {
  await exigirGestor();
  let destino: string;
  try {
    const r = await recalcularEstimativas();
    destino = `/diagnostico?estimativas=${encodeURIComponent(`${r.comEstimativa} modelo(s) com estimativa, de ${r.modelos} reconhecidos em ${r.os} OS (${Math.round(r.ms / 1000)} s)`)}#estimativas`;
  } catch (e) {
    destino = `/diagnostico?erro_estimativas=${encodeURIComponent(e instanceof Error ? e.message : "erro")}#estimativas`;
  }
  redirect(destino);
}
