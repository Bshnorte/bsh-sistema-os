"use server";

import { exigirComercial } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { blingGet } from "@/lib/bling";
import { relerSeAntiga } from "@/lib/bling-situacoes";
import { SITUACOES_FINAIS } from "@/lib/bling-situacoes";
import { semAcento } from "@/lib/painel";
import { nomeDoArquivo, remessaDoTexto } from "@/lib/orcamento";
import { listaExcecao } from "@/lib/orcamento-servidor";

// Quadro "Orçamento PDF" do Painel (pedaço 1: gerar, imprimir, baixar; sem envio).
// Lê a cópia do Bling para montar a lista; o PDF em si é lido do Bling na hora.

export type OsDoQuadro = { blingId: number; numero: string; maquina: string; situacao: string; total: number | null; remessa: string; arquivo: string; marcada: boolean };
export type EmailOrc = { email: string; papel: "para" | "copia" };
export type Quadro =
  | { ok: true; contatoId: number; cliente: string; celular: string; excecao: boolean; lista: OsDoQuadro[]; emails: EmailOrc[]; emailsSalvos: boolean; semTabela: boolean; aviso?: string | null }
  | { ok: false; mensagem: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ehOrcada = (s: string | null) => semAcento(String(s ?? "")).toLowerCase().trim() === "orcada";

export async function abrirQuadroOrcamento(blingId: number): Promise<Quadro> {
  await exigirComercial();
  if (!Number.isSafeInteger(blingId)) return { ok: false, mensagem: "OS inválida." };
  const admin = clienteAdmin();
  const { data: base } = await admin.from("os_bling").select("contato_bling_id, cliente_id").eq("bling_id", blingId).maybeSingle();
  if (!base?.contato_bling_id) return { ok: false, mensagem: "Esta OS não tem cliente ligado no Bling." };
  const contatoId = Number(base.contato_bling_id);
  // Ao abrir (gestor, 15/12/2026): relê do Bling a OS clicada e as Orçadas do cliente
  // lidas há mais de 1 minuto, para o PDF sair igual ao Bling. Falhou: usa a cópia e avisa.
  const { data: candidatas } = await admin
    .from("os_bling").select("bling_id, situacao_nome")
    .eq("contato_bling_id", contatoId)
    .or(`situacao_id.is.null,situacao_id.not.in.(${SITUACOES_FINAIS.join(",")})`)
    .limit(60);
  const reler = [blingId, ...(candidatas ?? []).filter((o) => ehOrcada(o.situacao_nome) && Number(o.bling_id) !== blingId).map((o) => Number(o.bling_id))].slice(0, 10);
  let aviso: string | null = null;
  for (const id of reler) {
    const r = await relerSeAntiga(id);
    if (r.erro) { aviso = `Não consegui atualizar do Bling agora: ${r.erro} Mostrando a última cópia.`; break; }
  }
  const { data: linhas } = await admin
    .from("os_bling")
    .select("bling_id, numero, equipamento, situacao_id, situacao_nome, total, observacoes_internas, observacoes_servico, serie:bruto->>numeroSerieEquipamento")
    .eq("contato_bling_id", contatoId)
    .or(`situacao_id.is.null,situacao_id.not.in.(${SITUACOES_FINAIS.join(",")})`)
    .order("bling_id", { ascending: true })
    .limit(60);
  const abertas = (linhas ?? []).filter((o) => Number(o.total ?? 0) > 0 || Number(o.bling_id) === blingId);
  const ids = abertas.map((o) => Number(o.bling_id));
  const { data: nossas } = ids.length ? await admin.from("ordens_servico").select("bling_os_id, nota_fiscal").in("bling_os_id", ids) : { data: [] };
  const remessa = new Map((nossas ?? []).map((x) => [Number(x.bling_os_id), String(x.nota_fiscal ?? "").trim()]));
  const lista: OsDoQuadro[] = abertas.map((o) => {
    const r = remessa.get(Number(o.bling_id)) || remessaDoTexto(o.equipamento, o.serie as string | null, o.observacoes_internas, o.observacoes_servico);
    return {
      blingId: Number(o.bling_id), numero: String(o.numero), maquina: String(o.equipamento ?? "").split(/\r?\n/)[0],
      situacao: String(o.situacao_nome ?? ""), total: o.total == null ? null : Number(o.total), remessa: r,
      arquivo: nomeDoArquivo(String(o.numero), r), marcada: ehOrcada(o.situacao_nome),
    };
  });
  // Sem nenhuma em Orçada: deixa marcada ao menos a OS clicada.
  if (!lista.some((o) => o.marcada)) lista.forEach((o) => { if (o.blingId === blingId) o.marcada = true; });

  let cliente = "";
  let celular = "";
  if (base.cliente_id) {
    const { data: c } = await admin.from("clientes").select("nome, celular").eq("id", base.cliente_id).maybeSingle();
    cliente = c?.nome ?? "";
    celular = c?.celular ?? "";
  }
  const excecao = (await listaExcecao()).has(contatoId);

  let emails: EmailOrc[] = [];
  let emailsSalvos = false;
  let semTabela = false;
  const { data: salvos, error } = await admin.from("orcamento_emails").select("email, papel").eq("contato_bling_id", contatoId).order("criado_em");
  if (error) semTabela = true;
  else if (salvos?.length) {
    emails = salvos.map((s) => ({ email: s.email, papel: s.papel === "copia" ? "copia" : "para" }));
    emailsSalvos = true;
  }
  if (!emails.length || !cliente) {
    // Sugestão: e-mail e nome do cadastro do Bling (só leitura; não grava).
    try {
      const c = (await blingGet<{ data?: { nome?: string; email?: string; emailNotaFiscal?: string; celular?: string } }>(`/contatos/${contatoId}`)).data;
      if (!cliente) cliente = c?.nome ?? "";
      if (!celular) celular = c?.celular ?? "";
      if (!emails.length) {
        const sug = [c?.email, c?.emailNotaFiscal].flatMap((e) => String(e ?? "").split(/[\s,;]+/)).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL.test(e));
        emails = [...new Set(sug)].map((email) => ({ email, papel: "para" as const }));
      }
    } catch { /* sem Bling: segue sem sugestão */ }
  }
  return { ok: true, contatoId, cliente: cliente || "(sem nome)", celular, excecao, lista, emails, emailsSalvos, semTabela, aviso };
}

/** Guarda a lista de e-mails da empresa (substitui a anterior). */
export async function salvarEmailsOrcamento(contatoId: number, emails: EmailOrc[]): Promise<{ ok: boolean; mensagem?: string }> {
  const u = await exigirComercial();
  if (!Number.isSafeInteger(contatoId)) return { ok: false, mensagem: "Cliente inválido." };
  const limpos = [...new Map(emails
    .map((e) => ({ email: String(e.email).trim().toLowerCase(), papel: e.papel === "copia" ? "copia" : "para" }))
    .filter((e) => EMAIL.test(e.email) && e.email.length <= 120)
    .map((e) => [e.email, e])).values()].slice(0, 30);
  const admin = clienteAdmin();
  const { error: e1 } = await admin.from("orcamento_emails").delete().eq("contato_bling_id", contatoId);
  if (e1) return { ok: false, mensagem: "Falta rodar a migração do orçamento em PDF no banco." };
  if (limpos.length) {
    const { error: e2 } = await admin.from("orcamento_emails").insert(limpos.map((e) => ({ contato_bling_id: contatoId, ...e, criado_por: u.id })));
    if (e2) return { ok: false, mensagem: "Não consegui guardar os e-mails." };
  }
  return { ok: true };
}

/** Anota no histórico de cada OS que o orçamento foi gerado, impresso ou baixado. */
export async function registrarOrcamento(blingIds: number[], acao: "impresso" | "baixado"): Promise<void> {
  const u = await exigirComercial();
  const ids = blingIds.filter(Number.isSafeInteger).slice(0, 60);
  if (!ids.length) return;
  await clienteAdmin().from("orcamento_eventos").insert(ids.map((id) => ({ os_bling_id: id, acao, usuario_id: u.id })));
}
