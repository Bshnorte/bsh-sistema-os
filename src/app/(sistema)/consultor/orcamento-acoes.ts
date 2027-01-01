"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { autorizarJaLiberadas, podeLiberarOrc } from "@/lib/autorizacao-orcamento";
import { AvisoOrc, ficarComOBling, gravarDeNovo, lerConfigOrc, processarFila, resolverPendencia, type ConfigOrc } from "@/lib/orcamento-tecnico-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirGestor, usuarioAtual } from "@/lib/usuario";

export type RetornoOrc = { ok?: string; erro?: string };
async function decidir(form: FormData, fn: (id: number, nome: string) => Promise<string>): Promise<RetornoOrc> {
  const u = await usuarioAtual(), id = Number(form.get("bling_id"));
  try {
    if (!podeLiberarOrc({ ...(await lerConfigOrc()), protecao: true }, u)) return { erro: "Só o gestor e o consultor resolvem isto." };
    if (!Number.isSafeInteger(id) || id <= 0) return { erro: "OS inválida." };
    const ok = await fn(id, u.nome);
    revalidatePath("/consultor");
    return { ok };
  } catch (e) {
    if (e instanceof AvisoOrc) return { erro: e.message };
    console.error("consultor, orçamento", e instanceof Error ? e.message : e);
    return { erro: "Não consegui agora. Tente de novo." };
  }
}
export async function resolver(_: RetornoOrc, form: FormData): Promise<RetornoOrc> {
  return decidir(form, async (id, nome) => { await resolverPendencia(id, String(form.get("uid") ?? ""), String(form.get("como") ?? ""), { nome }); after(() => processarFila(id).catch((e) => console.error("fila das OS", e instanceof Error ? e.message : e))); return "Pendência resolvida."; });
}
export async function gravarDeNovoNoBling(_: RetornoOrc, form: FormData): Promise<RetornoOrc> {
  return decidir(form, async (id, nome) => { await gravarDeNovo(id, { nome }); after(() => processarFila(id).catch((e) => console.error("fila das OS", e instanceof Error ? e.message : e))); return "Mandei gravar de novo. Atualize a tela em um minuto para conferir."; });
}
export async function ficarComBling(_: RetornoOrc, form: FormData): Promise<RetornoOrc> {
  return decidir(form, async (id, nome) => { await ficarComOBling(id, { nome }); return "Vale o que está no Bling. O orçamento do técnico continua guardado."; });
}
export async function configurarOrcamento(_: RetornoOrc, form: FormData): Promise<RetornoOrc> {
  const u = await exigirGestor(), admin = clienteAdmin(), modo = String(form.get("modo"));
  const novo: ConfigOrc = {
    modo: modo === "escolhidas" || modo === "todas" ? modo : "desligado", so_os: [...new Set(String(form.get("so_os") ?? "").match(/\d{3,8}/g) ?? [])].slice(0, 200),
    protecao: form.get("protecao") === "on", consultores: form.getAll("consultor").map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)),
  };
  try {
    const antes = await lerConfigOrc(admin);
    // Ao ligar: o que já foi liberado antes continua podendo ser reenviado, do jeito que está hoje.
    const herdadas = novo.protecao && !antes.protecao ? await autorizarJaLiberadas(u) : 0;
    const { error } = await admin.from("parametros_loja").upsert({ chave: "orcamento_tecnico", valor: novo });
    if (error) throw new Error(error.message);
    revalidatePath("/consultor"); revalidatePath("/oficina", "layout");
    return { ok: `Salvo.${herdadas ? ` ${herdadas} OS já liberadas continuam valendo.` : ""}` };
  } catch (e) { console.error("configurar orçamento", e instanceof Error ? e.message : e); return { erro: "Não consegui salvar. Nada mudou." }; }
}
