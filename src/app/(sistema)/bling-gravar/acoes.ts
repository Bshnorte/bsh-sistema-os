"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { exigirGestor, usuarioAtual } from "@/lib/usuario";
import { aceitarConferencia, cancelarTesteNoBling, conferirTentativa, gravarNoBling, ligarAOsDoBling, reconferirGravacao } from "@/lib/bling-gravacao";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { semAcentoMaiusculo } from "@/lib/os-para-bling";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { avisarEntrada, conferirLuzes, marcarAvisadoAMao, reenviarMensagem, reimprimirDoEnvio, type EnvioOs } from "@/lib/entrada-envio";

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
    if (!r.ok) {
      destino = voltar({ ...volta, erro: r.erro });
    } else if (r.conferencia !== "confirmada") {
      // Gravação não conferida: nada é impresso nem enviado pelo sistema.
      destino = voltar({ erro: `OS gravada no Bling: nº ${r.numero ?? "?"} (ID ${r.blingId}), situação ${r.situacao ?? "?"}. ${r.aviso ?? ""} Etiqueta e boas-vindas NÃO saíram: confira e use o botão do Make.` });
    } else {
      // Pedaço 1 (21/12/2026): conferida -> etiqueta + boas-vindas pelo sistema (até a virada, só TESTE BSH).
      const aviso = await avisarEntrada(id, r.blingId, r.numero ?? "", eu.id);
      const base = `OS gravada no Bling: nº ${r.numero ?? "?"} (ID ${r.blingId}), conferida: tudo igual ao enviado.`;
      destino = aviso.envioId
        ? voltar({ ok: `${base} ${aviso.texto}`, envio: aviso.envioId })
        : voltar({ ok: `${base} ${aviso.texto}` });
    }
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

// ───────────── luzes da entrada (pedaço 1, 21/12/2026) ─────────────

const ID_ENVIO = /^[0-9a-f-]{36}$/i;

/** A tela chama de tempos em tempos até etiqueta e entrega terminarem. */
export async function luzesDoEnvio(id: string): Promise<EnvioOs | null> {
  await usuarioAtual();
  if (!ID_ENVIO.test(id)) return null;
  return conferirLuzes(id);
}

/** Reenviar só a mensagem (não reimprime nem regrava). Qualquer usuário ativo. */
export async function reenviarDoEnvio(id: string, confirmado: boolean): Promise<{ ok: boolean; texto: string }> {
  await usuarioAtual();
  if (!ID_ENVIO.test(id)) return { ok: false, texto: "Envio inválido." };
  try {
    return await reenviarMensagem(id, confirmado);
  } catch (e) {
    return { ok: false, texto: e instanceof Error ? e.message : "erro inesperado" };
  }
}

export async function reimprimirEtiquetaDoEnvio(id: string): Promise<void> {
  await usuarioAtual();
  if (ID_ENVIO.test(id)) await reimprimirDoEnvio(id);
}

export async function avisadoAMao(id: string): Promise<void> {
  const eu = await usuarioAtual();
  if (ID_ENVIO.test(id)) await marcarAvisadoAMao(id, eu.nome);
  revalidatePath("/bling-gravar");
}
