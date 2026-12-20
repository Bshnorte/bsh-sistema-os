"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { exigirGestor, usuarioAtual } from "@/lib/usuario";
import { aceitarConferencia, cancelarTesteNoBling, conferirTentativa, gravarNoBling, ligarAOsDoBling, reconferirGravacao } from "@/lib/bling-gravacao";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { semAcentoMaiusculo } from "@/lib/os-para-bling";
import { clienteDaSessao } from "@/lib/supabase/servidor";

const UUID = /^[0-9a-f-]{36}$/i;
const voltar = (p: Record<string, string>) => `/bling-gravar?${new URLSearchParams(p).toString()}`;

/** "Confirmar e gravar no Bling": qualquer usuário ativo, só com a prévia que ele viu. */
export async function confirmarGravacao(form: FormData) {
  const eu = await usuarioAtual();
  const id = String(form.get("id") ?? "");
  const corpo = String(form.get("corpo") ?? "");
  const vendedor = form.get("vendedor");
  const contato = String(form.get("contato") ?? "") || undefined;
  if (!UUID.test(id)) redirect(voltar({ erro: "Atendimento inválido." }));
  let destino: string;
  try {
    const r = await gravarNoBling(id, eu.id, corpo, vendedor, contato);
    const volta: Record<string, string> = { os: id, vendedor: String(vendedor ?? "") };
    if (contato) volta.contato = contato;
    destino = r.ok
      ? voltar({
          [r.conferencia === "confirmada" ? "ok" : "erro"]: `OS gravada no Bling: nº ${r.numero ?? "?"} (ID ${r.blingId}), situação ${r.situacao ?? "?"}. ${r.conferencia === "confirmada" ? "Conferida no Bling: tudo igual ao enviado." : r.aviso ?? ""} Boas-vindas e etiqueta continuam no botão do Make.`,
        })
      : voltar({ ...volta, erro: r.erro });
  } catch (e) {
    destino = voltar({ os: id, erro: mensagemErroBling(e) });
  }
  revalidatePath("/bling-gravar");
  redirect(destino);
}

/** Encerra no Bling uma OS de teste (situação Sucata; nunca apaga). Só o gestor. */
export async function cancelarTeste(form: FormData) {
  const eu = await exigirGestor();
  const id = String(form.get("id") ?? "");
  if (!UUID.test(id)) redirect(voltar({ erro: "Atendimento inválido." }));
  let destino: string;
  try {
    const r = await cancelarTesteNoBling(id, eu.id);
    destino = r.ok ? voltar({ ok: `OS de teste encerrada no Bling (situação ${r.situacao}).` }) : voltar({ erro: r.erro });
  } catch (e) {
    destino = voltar({ erro: mensagemErroBling(e) });
  }
  revalidatePath("/bling-gravar");
  redirect(destino);
}

/** Tabela de nomes do equipamento (tipo do catálogo -> nome da loja). Só o gestor. */
export async function salvarNomeEquipamento(form: FormData) {
  const eu = await exigirGestor();
  const de = semAcentoMaiusculo(String(form.get("de") ?? "")).trim().replace(/\s+/g, " ");
  const para = semAcentoMaiusculo(String(form.get("para") ?? "")).trim().replace(/\s+/g, " ");
  if (!de || !para || de.length > 80 || para.length > 80) redirect(voltar({ nomes: "1", erro: "Preencha o tipo do catálogo e o nome da loja (até 80 letras)." }));
  const supabase = await clienteDaSessao();
  const { error } = await supabase.from("nomes_equipamento_bling")
    .upsert({ de, para, atualizado_em: new Date().toISOString(), atualizado_por: eu.id });
  revalidatePath("/bling-gravar");
  redirect(voltar(error ? { nomes: "1", erro: "Não consegui salvar o nome." } : { nomes: "1", ok: `Salvo: ${de} → ${para}.` }));
}

export async function removerNomeEquipamento(form: FormData) {
  await exigirGestor();
  const de = String(form.get("de") ?? "");
  const supabase = await clienteDaSessao();
  const { error } = await supabase.from("nomes_equipamento_bling").delete().eq("de", de);
  revalidatePath("/bling-gravar");
  redirect(voltar(error ? { nomes: "1", erro: "Não consegui remover." } : { nomes: "1", ok: `Removido: ${de}.` }));
}

// ───────── quadro "Gravações para conferir" (20/12/2026): só o gestor resolve ─────────

async function noQuadro(acao: () => Promise<string>) {
  let destino: string;
  try {
    destino = voltar({ ok: await acao() });
  } catch (e) {
    destino = voltar({ erro: mensagemErroBling(e) });
  }
  revalidatePath("/bling-gravar");
  redirect(destino);
}

const idGravacao = (form: FormData) => {
  const n = Number(form.get("gravacao"));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

export async function conferirAgora(form: FormData) {
  const eu = await exigirGestor();
  const id = idGravacao(form);
  const liberar = form.get("liberar") === "1";
  await noQuadro(() => conferirTentativa(id, eu.id, liberar));
}

export async function eDestaOs(form: FormData) {
  const eu = await exigirGestor();
  const id = idGravacao(form);
  const numero = String(form.get("numero") ?? "").replace(/\D/g, "");
  if (!numero) redirect(voltar({ erro: "Digite o número da OS no Bling." }));
  await noQuadro(() => ligarAOsDoBling(id, numero, eu.id));
}

export async function aceitar(form: FormData) {
  const eu = await exigirGestor();
  const id = idGravacao(form);
  await noQuadro(async () => { await aceitarConferencia(id, eu.id); return "Anotado: você conferiu no Bling e está certo."; });
}

export async function reconferir(form: FormData) {
  const eu = await exigirGestor();
  const id = idGravacao(form);
  await noQuadro(() => reconferirGravacao(id, eu.id));
}
