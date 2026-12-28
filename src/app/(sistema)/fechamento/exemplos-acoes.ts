"use server";

import { randomUUID } from "node:crypto";
import { conferirArquivo, conferirExemplo, TIPOS_ARQUIVO, type Exemplo, type NovoExemplo } from "@/lib/exemplos-problemas";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirComercial } from "@/lib/usuario";

// Exemplos de problemas: gestor e vendedor põem; o do vendedor espera o gestor liberar. Nada é enviado ao cliente.
const BALDE = "exemplos-problemas";
const CAMINHO = /^[0-9a-f-]{36}\.(jpg|png|webp|mp4)$/;

/** null = falta rodar o SQL. */
export async function lerExemplos(): Promise<Exemplo[] | null> {
  const eu = await exigirComercial();
  const admin = clienteAdmin();
  const { data, error } = await admin.from("exemplos_problemas").select("id, titulo, explicacao, modelos, tipo, caminho, posto_por, liberado_em").is("tirado_em", null).order("id", { ascending: false }).limit(500);
  if (error) { console.error("[exemplos] ler:", error.message); return null; }
  // O que ainda espera o gestor só aparece para ele e para quem pôs.
  const l = data.filter((e) => e.liberado_em || eu.perfil === "gestor" || e.posto_por === eu.id);
  if (!l.length) return [];
  const [{ data: links }, { data: pessoas }] = await Promise.all([
    admin.storage.from(BALDE).createSignedUrls(l.map((e) => e.caminho), 3600),
    admin.from("usuarios").select("id, nome").in("id", [...new Set(l.map((e) => e.posto_por))]),
  ]);
  const url = new Map((links ?? []).flatMap((x) => (x.path && x.signedUrl ? [[x.path, x.signedUrl] as const] : [])));
  return l.flatMap((e) => (url.has(e.caminho) ? [{
    id: Number(e.id), titulo: e.titulo, explicacao: e.explicacao, modelos: e.modelos, tipo: e.tipo as Exemplo["tipo"], url: url.get(e.caminho)!, liberado: Boolean(e.liberado_em),
    quem: pessoas?.find((p) => p.id === e.posto_por)?.nome ?? "Usuário", meu: e.posto_por === eu.id,
  }] : []));
}

/** Endereço de uso único para o navegador mandar o arquivo direto ao armazenamento (o vídeo não cabe numa ação de tela). */
export async function prepararArquivo(a: { type: string; size: number }): Promise<{ caminho: string; endereco: string } | { erro: string }> {
  await exigirComercial();
  const erro = conferirArquivo({ type: String(a?.type), size: Number(a?.size) });
  if (erro) return { erro };
  const { data, error } = await clienteAdmin().storage.from(BALDE).createSignedUploadUrl(`${randomUUID()}.${TIPOS_ARQUIVO[a.type].ext}`);
  if (error || !data) { console.error("[exemplos] endereço:", error?.message); return { erro: "Não consegui preparar o envio. Tente de novo." }; }
  return { caminho: data.path, endereco: data.signedUrl };
}

export async function salvarExemplo(caminho: string, p: NovoExemplo): Promise<{ erro?: string }> {
  const eu = await exigirComercial();
  if (!CAMINHO.test(String(caminho))) return { erro: "Arquivo inválido." };
  const c = conferirExemplo(p);
  if (!c.ok) return { erro: c.erro };
  const admin = clienteAdmin();
  // O arquivo chegou mesmo, e é do tipo e tamanho aceitos?
  const { data: info, error: eInfo } = await admin.storage.from(BALDE).info(caminho);
  const tipo = info?.contentType ?? "";
  if (eInfo || !info || conferirArquivo({ type: tipo, size: Number(info.size) })) return { erro: "O arquivo não chegou inteiro. Mande de novo." };
  const agora = new Date().toISOString();
  const { error } = await admin.from("exemplos_problemas").insert({ ...c.exemplo, tipo: TIPOS_ARQUIVO[tipo].tipo, caminho, posto_por: eu.id, ...(eu.perfil === "gestor" ? { liberado_em: agora, liberado_por: eu.id } : {}) });
  if (error) { console.error("[exemplos] salvar:", error.message); return { erro: "Não consegui salvar. Tente de novo." }; }
  return {};
}

export async function liberarExemplo(id: number): Promise<{ erro?: string }> {
  const eu = await exigirComercial();
  if (eu.perfil !== "gestor") return { erro: "Só o gestor libera." };
  if (!Number.isSafeInteger(id)) return { erro: "Exemplo inválido." };
  const { error } = await clienteAdmin().from("exemplos_problemas").update({ liberado_em: new Date().toISOString(), liberado_por: eu.id }).eq("id", id).is("liberado_em", null).is("tirado_em", null);
  return error ? { erro: "Não consegui liberar. Tente de novo." } : {};
}

/** O gestor tira qualquer um; o vendedor, só o dele que ainda não foi liberado. O arquivo fica guardado. */
export async function tirarExemplo(id: number): Promise<{ erro?: string }> {
  const eu = await exigirComercial();
  if (!Number.isSafeInteger(id)) return { erro: "Exemplo inválido." };
  let q = clienteAdmin().from("exemplos_problemas").update({ tirado_em: new Date().toISOString(), tirado_por: eu.id }).eq("id", id).is("tirado_em", null);
  if (eu.perfil !== "gestor") q = q.eq("posto_por", eu.id).is("liberado_em", null);
  const { data, error } = await q.select("id");
  return error ? { erro: "Não consegui tirar. Tente de novo." } : data.length ? {} : { erro: "Só o gestor tira um exemplo já liberado." };
}
