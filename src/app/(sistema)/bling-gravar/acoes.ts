"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { exigirGestor } from "@/lib/usuario";
import { cancelarTesteNoBling, gravarNoBling } from "@/lib/bling-gravacao";
import { mensagemErroBling } from "@/lib/bling-leitura";

const UUID = /^[0-9a-f-]{36}$/i;
const voltar = (p: Record<string, string>) => `/bling-gravar?${new URLSearchParams(p).toString()}`;

/** "Confirmar e gravar no Bling": só o gestor, só com a prévia que ele viu. */
export async function confirmarGravacao(form: FormData) {
  const eu = await exigirGestor();
  const id = String(form.get("id") ?? "");
  const corpo = String(form.get("corpo") ?? "");
  const vendedor = form.get("vendedor");
  if (!UUID.test(id)) redirect(voltar({ erro: "Atendimento inválido." }));
  let destino: string;
  try {
    const r = await gravarNoBling(id, eu.id, corpo, vendedor);
    destino = r.ok
      ? voltar({ ok: `OS gravada no Bling: nº ${r.numero ?? "?"} (ID ${r.blingId}), situação ${r.situacao ?? "?"}.${r.aviso ? " " + r.aviso : ""}` })
      : voltar({ os: id, vendedor: String(vendedor ?? ""), erro: r.erro });
  } catch (e) {
    destino = voltar({ os: id, erro: mensagemErroBling(e) });
  }
  revalidatePath("/bling-gravar");
  redirect(destino);
}

/** Encerra no Bling uma OS de teste (situação Sucata; nunca apaga). */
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
