"use server";

import { redirect } from "next/navigation";
import { exigirGestor } from "@/lib/usuario";
import { importarOsDoBling } from "@/lib/bling-importacao";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { clienteAdmin } from "@/lib/bling";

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

/** Endereço que a rotina do banco chama. Só o endereço PRINCIPAL (produção) serve. */
function urlDaCarga(): string | null {
  const base = process.env.CARGA_URL_BASE
    || (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return base ? `${base.replace(/\/$/, "")}/api/importacao/lote` : null;
}

export async function iniciarCargaCompleta() {
  const eu = await exigirGestor();
  const url = urlDaCarga();
  if (!url) {
    redirect(`/diagnostico?erro_carga=${encodeURIComponent("A carga completa só pode ser iniciada no endereço principal do sistema (depois do merge).")}#carga`);
  }
  const { error } = await clienteAdmin().rpc("iniciar_carga_os_bling", { p_url: url, p_usuario: eu.id });
  if (error) redirect(`/diagnostico?erro_carga=${encodeURIComponent("Não consegui iniciar: " + error.message)}#carga`);
  redirect("/diagnostico?carga=iniciada#carga");
}

async function mudarCarga(de: string[], para: string) {
  await exigirGestor();
  await clienteAdmin().from("carga_os_bling")
    .update({ situacao: para, atualizado_em: new Date().toISOString(), ...(para === "rodando" ? { ultimo_erro: null } : {}) })
    .in("situacao", de);
  redirect("/diagnostico#carga");
}

export async function pausarCarga() {
  await mudarCarga(["rodando"], "pausada");
}

export async function continuarCarga() {
  await mudarCarga(["pausada", "erro"], "rodando");
}
