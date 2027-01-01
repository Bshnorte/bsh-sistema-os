import "server-only";
import { relerUmaOs } from "@/lib/bling-situacoes";
import { canonicoDaOs, diferencas, somaConfere, type Canonico, type OsDoBling } from "@/lib/orcamento-tecnico";
import { avisarResponsaveis, conciliarOs, impressao, lerConfigOrc, lerOrc, lerOs, type ConfigOrc } from "@/lib/orcamento-tecnico-servidor";
import { SITUACAO_LIBERADO_NEGOCIACAO } from "@/lib/revisao-ia";
import { clienteAdmin } from "@/lib/supabase/admin";

// Autorização para mandar o orçamento ao cliente (gestor, 01/01/2027): dada por consultor ou gestor no BSH Flow e presa
// ao conteúdo revisado. O Make, o PDF e a Central de Fechamento perguntam aqui antes de enviar. Na dúvida, a resposta é NÃO.

export const podeLiberarOrc = (c: ConfigOrc, u: { id: string; perfil?: string }): boolean => !c.protecao || u.perfil === "gestor" || c.consultores.includes(u.id);

/** O que impede a liberação agora. `os` é a OS recém-lida do Bling; `revisada` é a impressão do conteúdo que a IA revisou. */
export async function bloqueiosDaLiberacao(blingId: number, os: OsDoBling, rev: { impressao: string | null } | null): Promise<string[]> {
  const admin = clienteAdmin(), antes = await lerOrc(admin, blingId), b: string[] = [];
  if (antes) await conciliarOs(admin, antes, os);
  const o = antes && (await lerOrc(admin, blingId)), agora = impressao(canonicoDaOs(os));
  if (o) {
    if (o.estado === "rascunho") b.push("O técnico ainda não concluiu o orçamento.");
    else if (o.envio === "fila") b.push("O orçamento ainda não foi confirmado no Bling.");
    else if (o.envio === "divergente") b.push("O orçamento do técnico e o Bling estão diferentes.");
    if (o.pendencias) b.push(`Falta resolver ${o.pendencias === 1 ? "1 peça pendente" : `${o.pendencias} pendências`}: ${o.pendentes.filter((p) => !p.resolvida).map((p) => p.texto).join("; ")}.`);
  }
  if (!somaConfere(os)) b.push("A soma das peças e do serviço não bate com o total da OS no Bling.");
  if (!rev) b.push("Falta a Revisão IA.");
  else if (rev.impressao !== agora) b.push("O orçamento mudou depois da Revisão IA. Peça uma nova revisão.");
  return b;
}

export async function autorizar(blingId: number, os: OsDoBling, revisaoId: number | null, quem: { id: string; nome: string }): Promise<void> {
  const c = canonicoDaOs(os);
  const { error } = await clienteAdmin().rpc("os_autorizar", { p_bling: blingId, p_revisao: revisaoId, p_impressao: impressao(c), p_total: Number(os.total ?? 0), p_canonico: c, p_usuario: quem.id, p_nome: quem.nome });
  if (error) throw new Error(`Não consegui registrar a autorização: ${error.message}`);
}
export async function anular(blingId: number, motivo: string): Promise<void> {
  await clienteAdmin().from("os_autorizacoes").update({ anulada_em: new Date().toISOString(), anulada_motivo: motivo.slice(0, 300) }).eq("bling_id", blingId).is("anulada_em", null);
}

export type Veredito = { autorizado: true; total: number; responsavel: string; em: string; autorizacao: number } | { autorizado: false; motivo: string };
/** Relê a OS no Bling e compara com o que foi autorizado. `paraEnviar` = o Make, que só envia em Liberado para negociação. */
export async function verificarAutorizacao(blingId: number, paraEnviar = false, lida?: OsDoBling): Promise<Veredito> {
  const admin = clienteAdmin(), os = lida ?? (await lerOs(blingId)), numero = String(os.numero ?? blingId);
  const { data: a, error } = await admin.from("os_autorizacoes").select("id, impressao, canonico, total, responsavel, em").eq("bling_id", blingId).is("anulada_em", null).maybeSingle();
  if (error) throw new Error(error.message);
  const negar = async (motivo: string, chave: string): Promise<Veredito> => {
    // Quem pediu o PDF ou o Pix já lê o motivo na tela. O robô não tem quem leia: aí vai o aviso.
    if (!paraEnviar && chave === "sem") return { autorizado: false, motivo };
    // Um aviso por motivo e por dia: o robô pergunta de novo a cada rodada.
    const { data: nova } = await admin.from("oficina_sugestoes").upsert({ chave: `autorizacao:${blingId}:${chave}:${new Date().toISOString().slice(0, 10)}`, avisada_em: new Date().toISOString() }, { onConflict: "chave", ignoreDuplicates: true }).select("chave");
    if (nova?.length) await avisarResponsaveis(`OS ${numero}: o envio do orçamento ao cliente foi bloqueado. ${motivo}`, numero, blingId);
    return { autorizado: false, motivo };
  };
  if (paraEnviar && Number(os.situacao?.id) !== SITUACAO_LIBERADO_NEGOCIACAO) return { autorizado: false, motivo: "A OS não está em Liberado para negociação." };
  if (!a) return negar("Ela não foi liberada pelo BSH Flow, ou a liberação foi anulada porque o orçamento mudou.", "sem");
  const difs = diferencas(a.canonico as Canonico, canonicoDaOs(os));
  if (difs.length) {
    await anular(blingId, `Mudou depois da liberação: ${difs.map((d) => d.campo).join(", ")}.`);
    await relerUmaOs(blingId).catch(() => false);
    return negar(`O orçamento mudou depois da liberação (${difs.map((d) => d.campo).join(", ")}). Revise e libere de novo.`, "mudou");
  }
  return { autorizado: true, total: Number(a.total), responsavel: String(a.responsavel), em: String(a.em), autorizacao: Number(a.id) };
}

/** Para PDF, Pix e Central de Fechamento: null = pode. Com a proteção desligada, segue como hoje. */
export async function travaDoEnvio(blingId: number): Promise<string | null> {
  if (!(await lerConfigOrc()).protecao) return null;
  try { const v = await verificarAutorizacao(blingId); return v.autorizado ? null : v.motivo; } catch { return "Não consegui confirmar a liberação deste orçamento agora. Tente de novo em instantes."; }
}

/** No dia de ligar a proteção: as OS que já tinham sido liberadas recebem a autorização do jeito que estão. */
export async function autorizarJaLiberadas(quem: { id: string; nome: string }): Promise<number> {
  const admin = clienteAdmin(), { data, error } = await admin.from("os_bling").select("bling_id, bruto").or(`situacao_id.eq.${SITUACAO_LIBERADO_NEGOCIACAO},situacao_id.eq.42609`).not("bruto", "is", null).limit(500);
  if (error) throw new Error(error.message);
  const { data: tem } = await admin.from("os_autorizacoes").select("bling_id").is("anulada_em", null).limit(5000), ja = new Set((tem ?? []).map((x) => Number(x.bling_id)));
  let n = 0;
  for (const l of data.filter((x) => !ja.has(Number(x.bling_id)))) { await autorizar(Number(l.bling_id), l.bruto as OsDoBling, null, { ...quem, nome: `${quem.nome} (já liberada antes)` }); n++; }
  return n;
}
