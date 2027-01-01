"use server";

import { revalidatePath } from "next/cache";
import { exigirGestor } from "@/lib/usuario";
import { exigirHunter } from "@/lib/hunter-acesso";
import { clienteAdmin } from "@/lib/supabase/admin";
import { anotarDoacao } from "@/lib/doadora-servidor";
import { lerCopiaDeLocais } from "@/lib/hunter";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { buscarOs, buscarPeca, detalharMaquina, type BuscaOs, type BuscaPeca, type DetalheMaquina } from "./dados";

/** "Usei esta peça" (ou desfazer): marca no nosso banco e anota na OS doadora do Bling (ou devolve o texto para anotar à mão). Não dá baixa. */
export async function marcarPecaUsada(os: number, codigo: string, usada: boolean, destino: number | null = null): Promise<{ erro?: string; anotar?: string }> {
  const eu = await exigirHunter();
  if (!Number.isSafeInteger(os) || !String(codigo ?? "").trim()) return { erro: "Peça inválida." };
  const supabase = await clienteDaSessao();
  // "Não serve" nunca foi anotado na OS doadora: desfazer também não anota.
  const { data: antes } = usada ? { data: null } : await clienteAdmin().from("hunter_pecas_usadas").select("nao_serve").eq("os_bling_id", os).eq("codigo", String(codigo).trim().slice(0, 60)).maybeSingle();
  const { error } = await supabase.rpc("marcar_peca_usada", {
    p_os: os, p_codigo: String(codigo).trim().slice(0, 60), p_usada: Boolean(usada),
    p_destino: Number.isSafeInteger(destino) ? destino : null,
  });
  if (error) return { erro: `Não consegui marcar: ${error.message}` };
  const anotar = antes?.nao_serve ? null : await anotarDoacao({ doadora: os, codigo: String(codigo).trim().slice(0, 60), destino: Number.isSafeInteger(destino) ? destino : null, quem: eu.nome, desfazer: !usada });
  revalidatePath("/hunter");
  return anotar ? { anotar } : {};
}

/** Máquinas da loja que usam a peça (só leitura). */
export async function procurarPeca(codigo: string): Promise<BuscaPeca> {
  await exigirHunter();
  return buscarPeca(String(codigo ?? ""));
}

/** A máquina de uma OS, as peças que ela pede e as doadoras (só leitura). */
export async function procurarOs(numero: string): Promise<BuscaOs | null> {
  await exigirHunter();
  return buscarOs(String(numero ?? ""));
}

/** Peças pedidas e boas prováveis de uma máquina (só leitura). */
export async function verMaquina(os: number, modelo: string, tensao: string): Promise<DetalheMaquina | null> {
  await exigirHunter();
  return Number.isSafeInteger(os) ? detalharMaquina(os, String(modelo ?? "").slice(0, 80), String(tensao ?? "").slice(0, 20)) : null;
}

/** Grava a cópia das localizações do Bling (só no nosso banco). Número de OS repetido fica de fora: não dá para saber de qual é. */
export async function gravarLocais(_: unknown, dados: FormData): Promise<{ erro?: string; gravadas?: number; fora?: number }> {
  await exigirGestor();
  const copia = lerCopiaDeLocais(String(dados.get("copia") ?? ""));
  if (!copia.size) return { erro: "Não achei nenhuma localização no texto." };
  const admin = clienteAdmin();
  const ids = new Map<string, number | null>();
  for (let de = 0; ; de += 1000) {
    const { data, error } = await admin.from("os_bling").select("bling_id, numero").order("bling_id").range(de, de + 999);
    if (error) return { erro: `Não consegui ler as OS: ${error.message}` };
    for (const o of data ?? []) if (copia.has(o.numero)) ids.set(o.numero, ids.has(o.numero) ? null : o.bling_id);
    if (!data || data.length < 1000) break;
  }
  const agora = new Date().toISOString();
  const linhas = [...ids].flatMap(([numero, id]) => (id == null ? [] : [{ os_bling_id: id, local: copia.get(numero)!, copiado_em: agora }]));
  for (let i = 0; i < linhas.length; i += 500) {
    const { error } = await admin.from("os_bling_localizacao").upsert(linhas.slice(i, i + 500));
    if (error) return { erro: `Parei depois de ${i} OS: ${error.message}` };
  }
  revalidatePath("/hunter");
  return { gravadas: linhas.length, fora: copia.size - linhas.length };
}
