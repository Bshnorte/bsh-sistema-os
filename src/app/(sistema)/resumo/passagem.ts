"use server";

import { randomUUID } from "node:crypto";
import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { relerUmaOs } from "@/lib/bling-situacoes";
import { escreveObs, lerRegras } from "@/lib/oficina";
import { linhaPassagem, MARCA_PASSAGEM } from "@/lib/painel";
import { gravarObs } from "@/lib/revisao-ia-servidor";

// Máquina que passa para a BSH (aprovado pelo gestor em 25/12/2026): só com justificativa e foto da
// conversa. A troca do nome do cliente no Bling continua à mão. Tabela maquinas_bsh (SQL 20261225020000).

const BALDE = "maquinas-bsh";
const TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export type Passagem = { dono: string; justificativa: string; quem: string; quando: string; fotos: string[]; podeDesfazer: boolean };
/** null = o SQL ainda não rodou ou a pessoa não pode ver; feita null = a OS ainda não passou. */
export async function lerPassagem(blingId: number): Promise<{ feita: Passagem | null } | null> {
  const eu = await usuarioAtual();
  if (eu.perfil === "pcp" || !Number.isSafeInteger(blingId)) return null;
  const admin = clienteAdmin();
  const { data, error } = await admin.from("maquinas_bsh").select("dono_anterior, justificativa, provas, por, em").eq("bling_id", blingId).is("desfeita_em", null).maybeSingle();
  if (error) return null;
  if (!data) return { feita: null };
  const [quem, fotos] = await Promise.all([
    admin.from("usuarios").select("nome").eq("id", data.por).maybeSingle(),
    admin.storage.from(BALDE).createSignedUrls(data.provas as string[], 3600),
  ]);
  return {
    feita: {
      dono: data.dono_anterior, justificativa: data.justificativa, quem: quem.data?.nome ?? "",
      quando: new Date(data.em).toLocaleString("pt-BR", { timeZone: "America/Manaus", dateStyle: "short", timeStyle: "short" }),
      fotos: (fotos.data ?? []).flatMap((f) => (f.signedUrl ? [f.signedUrl] : [])), podeDesfazer: eu.perfil === "gestor",
    },
  };
}

/** Campos: os, justificativa e foto (1 a 5). Devolve o texto para copiar enquanto o Bling não é escrito sozinho. */
export async function passarParaBsh(fd: FormData): Promise<{ erro?: string; copiar?: string }> {
  const eu = await usuarioAtual();
  if (eu.perfil === "pcp") return { erro: "Só o vendedor ou o gestor faz esta passagem." };
  const blingId = Number(fd.get("os")), justificativa = String(fd.get("justificativa") ?? "").replace(/\s+/g, " ").trim().slice(0, 1000);
  const fotos = fd.getAll("foto").filter((f): f is File => f instanceof File && f.size > 0);
  if (!Number.isSafeInteger(blingId) || blingId <= 0) return { erro: "OS inválida." };
  if (justificativa.length < 10) return { erro: "Escreva a justificativa da mudança." };
  if (!fotos.length) return { erro: "Ponha a foto da conversa que confirma a mudança." };
  if (fotos.length > 5 || fotos.some((f) => !TIPOS[f.type] || f.size > 5 * 1024 * 1024)) return { erro: "Use até 5 fotos em JPG, PNG ou WEBP." };
  const admin = clienteAdmin();
  const { data: os } = await admin.from("os_bling").select("numero, contato, cliente_id").eq("bling_id", blingId).maybeSingle();
  if (!os) return { erro: "Não achei esta OS." };
  const { data: cli } = os.cliente_id ? await admin.from("clientes").select("nome").eq("id", os.cliente_id).maybeSingle() : { data: null };

  const provas: string[] = [];
  const limpar = async () => { if (provas.length) await admin.storage.from(BALDE).remove(provas); };
  for (const f of fotos) {
    const caminho = `${blingId}/${randomUUID()}.${TIPOS[f.type]}`;
    const { error } = await admin.storage.from(BALDE).upload(caminho, Buffer.from(await f.arrayBuffer()), { contentType: f.type, upsert: false });
    if (error) { await limpar(); return { erro: "Não consegui guardar a foto. Nada foi registrado." }; }
    provas.push(caminho);
  }
  const { error } = await admin.from("maquinas_bsh").insert({ bling_id: blingId, dono_anterior: cli?.nome || os.contato || "Cliente não ligado", justificativa, provas, por: eu.id });
  if (error) { await limpar(); return { erro: error.code === "23505" ? "Esta máquina já passou para a PP Olympio." : "Não consegui registrar. Tente de novo." }; }

  const linha = linhaPassagem(eu.nome, new Date().toLocaleDateString("pt-BR", { timeZone: "America/Manaus" }));
  const { data: par } = await admin.from("parametros_loja").select("valor").eq("chave", "oficina").maybeSingle();
  if (!escreveObs(lerRegras(par?.valor), "bsh", String(os.numero))) return { copiar: linha };
  const falha = await gravarObs(blingId, (a) => (a.trim() ? `${a.replace(/\s+$/, "")}\n${linha}` : linha), linha);
  if (falha) return { copiar: linha };
  await relerUmaOs(blingId).catch(() => false);
  return {};
}

/** Só o gestor. O registro e as fotos ficam guardados. */
export async function desfazerPassagem(blingId: number): Promise<{ erro?: string; copiar?: string }> {
  const eu = await usuarioAtual();
  if (eu.perfil !== "gestor") return { erro: "Só o gestor desfaz." };
  const { error } = await clienteAdmin().from("maquinas_bsh").update({ desfeita_em: new Date().toISOString(), desfeita_por: eu.id }).eq("bling_id", blingId).is("desfeita_em", null);
  return error ? { erro: "Não consegui desfazer." } : { copiar: `apague a linha "${MARCA_PASSAGEM}"` };
}
