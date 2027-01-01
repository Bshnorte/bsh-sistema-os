"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirGestor, exigirComercial } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { buscarEncerradas, carregarEncerradas, contarEncerradas, type OsPainel } from "./dados";
import { cartoesValidos, CARTOES_ESCOLHA } from "@/lib/painel";

/**
 * Nome de um código de vendedor do Bling (valor inicial 9) e, se quiser, o usuário
 * do sistema que é esse vendedor (para o chip "Minhas"). Só o gestor; nada vai ao Bling.
 * Nome vazio apaga o nome (volta a mostrar o código).
 */
export async function salvarVendedor(form: FormData): Promise<void> {
  const gestor = await exigirGestor();
  const codigo = Number(form.get("codigo"));
  const nome = String(form.get("nome") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const usuario = String(form.get("usuario_id") ?? "").trim();
  if (!Number.isSafeInteger(codigo) || codigo <= 0) redirect("/painel?erro=vendedor");
  const admin = clienteAdmin();
  if (!nome) {
    const { error } = await admin.from("vendedores_bling").delete().eq("codigo", codigo);
    if (error) redirect("/painel?erro=vendedor");
  } else {
    const usuario_id = /^[0-9a-f-]{36}$/i.test(usuario) ? usuario : null;
    // Um usuário só pode ser um vendedor: tira de outro código antes.
    if (usuario_id) await admin.from("vendedores_bling").update({ usuario_id: null }).eq("usuario_id", usuario_id).neq("codigo", codigo);
    const { error } = await admin
      .from("vendedores_bling")
      .upsert({ codigo, nome, usuario_id, atualizado_em: new Date().toISOString(), atualizado_por: gestor.id });
    if (error) redirect("/painel?erro=vendedor");
  }
  revalidatePath("/painel");
  redirect("/painel?ok=vendedor#vendedores");
}

/** Troca um dos 2 cartões que o usuário escolhe (posição 0 ou 1). Só para o próprio usuário. */
export async function salvarCartao(form: FormData): Promise<void> {
  const usuario = await exigirComercial();
  const pos = Number(form.get("posicao")) === 1 ? 1 : 0;
  const chave = String(form.get("cartao") ?? "");
  const volta = String(form.get("volta") ?? "/painel");
  const destino = volta.startsWith("/painel") ? volta : "/painel";
  if (!CARTOES_ESCOLHA.some((c) => c.chave === chave)) redirect(destino);
  const sessao = await clienteDaSessao();
  const { data } = await sessao.from("painel_preferencias").select("cartoes").eq("usuario_id", usuario.id).maybeSingle();
  const atuais = cartoesValidos(data?.cartoes);
  atuais[pos] = chave;
  await sessao.from("painel_preferencias").upsert({ usuario_id: usuario.id, cartoes: atuais, atualizado_em: new Date().toISOString() });
  revalidatePath("/painel");
  redirect(destino);
}

/** Guarda os filtros atuais com um nome (visão salva do próprio usuário). */
export async function salvarVisao(form: FormData): Promise<void> {
  await exigirComercial();
  const nome = String(form.get("nome") ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  const filtros = String(form.get("filtros") ?? "").replace(/^\?/, "").slice(0, 1500);
  if (!nome) redirect(`/painel?${filtros}`);
  const sessao = await clienteDaSessao();
  const { data: ja } = await sessao.from("painel_visoes").select("id").eq("nome", nome).maybeSingle();
  const { error } = ja
    ? await sessao.from("painel_visoes").update({ filtros }).eq("id", ja.id)
    : await sessao.from("painel_visoes").insert({ nome, filtros });
  revalidatePath("/painel");
  redirect(`/painel?${filtros}${filtros ? "&" : ""}${error ? "erro=visao" : "ok=visao"}`);
}

export async function apagarVisao(form: FormData): Promise<void> {
  await exigirComercial();
  const id = String(form.get("id") ?? "");
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    const sessao = await clienteDaSessao();
    await sessao.from("painel_visoes").delete().eq("id", id);
  }
  revalidatePath("/painel");
  redirect("/painel");
}

/** OS encerradas das situações marcadas, dentro do período (só quando alguém marca). Só leitura. */
export async function lerEncerradas(nomes: string[], periodo: { de: string; ate: string } | null): Promise<OsPainel[]> {
  await exigirComercial();
  const dia = /^\d{4}-\d{2}-\d{2}$/;
  if (!Array.isArray(nomes) || (periodo && !(dia.test(periodo.de) && dia.test(periodo.ate)))) return [];
  const ids = (await contarEncerradas()).filter((e) => nomes.includes(e.nome)).map((e) => e.id);
  return carregarEncerradas(ids, periodo);
}

/** "Procurar nas já entregues" (gestor, 01/01/2027): a busca do Painel nas OS encerradas. Só leitura. */
export async function procurarEncerradas(q: string): Promise<OsPainel[]> {
  await exigirComercial();
  return typeof q === "string" ? buscarEncerradas(q) : [];
}
