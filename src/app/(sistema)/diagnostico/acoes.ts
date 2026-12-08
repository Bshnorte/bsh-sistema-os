"use server";

import { redirect } from "next/navigation";
import { exigirGestor } from "@/lib/usuario";
import { importarOsDoBling } from "@/lib/bling-importacao";
import { mensagemErroBling } from "@/lib/bling-leitura";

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
