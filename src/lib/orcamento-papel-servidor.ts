import "server-only";
import { montarPapel, type PapelOrc } from "@/lib/orcamento-papel";
import { lerOrc } from "@/lib/orcamento-tecnico-servidor";
import type { ConteudoOrc } from "@/lib/orcamento-tecnico";
import { clienteAdmin } from "@/lib/supabase/admin";

/** O que sai no papel: o rascunho salvo, ou a última versão do técnico quando já concluiu. Quem chama confere o acesso. */
export async function papelDoOrcamento(id: number): Promise<PapelOrc | null> {
  const admin = clienteAdmin(), o = await lerOrc(admin, id);
  if (!o) return null;
  const [os, v, t, local] = await Promise.all([
    admin.from("os_bling").select("equipamento").eq("bling_id", id).maybeSingle(),
    o.estado === "concluido" ? admin.from("orcamento_versoes").select("conteudo, autor, em").eq("bling_id", id).eq("tipo", "tecnica").order("versao", { ascending: false }).limit(1).maybeSingle() : { data: null },
    admin.from("oficina_trabalhos").select("oficina_equipe(nome)").eq("bling_id", id).eq("tipo", "o").order("inicio", { ascending: false }).limit(1).maybeSingle(),
    admin.from("os_localizacoes").select("local").eq("bling_id", id).is("saiu_em", null).maybeSingle(),
  ]);
  const conteudo = (v.data?.conteudo as ConteudoOrc | undefined) ?? o.conteudo;
  return montarPapel({
    n: o.numero, maquina: String(os.data?.equipamento ?? "").split(/\r?\n/)[0].trim(), concluido: o.estado === "concluido",
    tecnico: String(v.data?.autor ?? (t.data?.oficina_equipe as unknown as { nome: string } | null)?.nome ?? o.editor_nome ?? ""),
    data: new Date(v.data?.em ?? o.atualizado_em).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }),
    conteudo: o.estado === "concluido" && local.data ? { ...conteudo, local: String(local.data.local) } : conteudo, ...(o.estado === "concluido" ? { abertas: o.pendentes.filter((p) => !p.resolvida).map((p) => p.uid) } : {}),
  });
}
