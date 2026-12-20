import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";

// Documento mestre da revisão da IA (gestor, 20/12/2026). Cada "Salvar" cria uma versão nova
// em revisao_ia_documentos (nada é sobrescrito); a maior versão é a atual. A revisão só o usa
// quando parametros_loja.revisao_ia.documento_mestre está ligado (começa desligado).

type Admin = ReturnType<typeof clienteAdmin>;

export const TAMANHO_MAXIMO = 80000;

export type DocumentoMestre = { versao: number; texto: string; nota: string | null; criadoEm: string; criadoPor: string | null };
export type VersaoResumo = { versao: number; nota: string | null; criadoEm: string; criadoPor: string | null; caracteres: number };

/** Versão atual (a maior). null = nenhuma salva. erro = tabela ausente (SQL não rodado) ou falha. */
export async function lerDocumentoAtual(admin: Admin = clienteAdmin()): Promise<{ doc: DocumentoMestre | null; erro?: string }> {
  const { data, error } = await admin.from("revisao_ia_documentos")
    .select("versao, texto, nota, criado_em, usuarios(nome)").order("versao", { ascending: false }).limit(1).maybeSingle();
  if (error) return { doc: null, erro: error.message };
  if (!data) return { doc: null };
  return { doc: { versao: Number(data.versao), texto: String(data.texto), nota: (data.nota as string | null) ?? null, criadoEm: String(data.criado_em), criadoPor: nomeDe(data.usuarios) } };
}

export async function lerVersao(versao: number, admin: Admin = clienteAdmin()): Promise<DocumentoMestre | null> {
  const { data } = await admin.from("revisao_ia_documentos")
    .select("versao, texto, nota, criado_em, usuarios(nome)").eq("versao", versao).maybeSingle();
  if (!data) return null;
  return { versao: Number(data.versao), texto: String(data.texto), nota: (data.nota as string | null) ?? null, criadoEm: String(data.criado_em), criadoPor: nomeDe(data.usuarios) };
}

export async function listarVersoes(admin: Admin = clienteAdmin()): Promise<VersaoResumo[]> {
  const { data } = await admin.from("revisao_ia_documentos")
    .select("versao, texto, nota, criado_em, usuarios(nome)").order("versao", { ascending: false }).limit(30);
  return (data ?? []).map((d) => ({
    versao: Number(d.versao), nota: (d.nota as string | null) ?? null, criadoEm: String(d.criado_em),
    criadoPor: nomeDe(d.usuarios), caracteres: String(d.texto ?? "").length,
  }));
}

/** Grava uma versão nova. Texto igual ao atual não cria versão. */
export async function salvarVersao(texto: string, nota: string | null, usuarioId: string): Promise<{ versao?: number; igual?: boolean; erro?: string }> {
  const t = texto.replace(/\r\n/g, "\n").trim();
  if (!t) return { erro: "O texto está vazio." };
  if (t.length > TAMANHO_MAXIMO) return { erro: `Texto grande demais (${t.length.toLocaleString("pt-BR")} caracteres; máximo ${TAMANHO_MAXIMO.toLocaleString("pt-BR")}).` };
  const admin = clienteAdmin();
  const atual = await lerDocumentoAtual(admin);
  if (atual.erro) return { erro: atual.erro };
  if (atual.doc && atual.doc.texto === t) return { igual: true, versao: atual.doc.versao };
  const { data, error } = await admin.from("revisao_ia_documentos")
    .insert({ texto: t, nota: nota?.trim().slice(0, 200) || null, criado_por: usuarioId }).select("versao").single();
  if (error || !data) return { erro: error?.message ?? "Não gravou." };
  return { versao: Number(data.versao) };
}

function nomeDe(u: unknown): string | null {
  const x = Array.isArray(u) ? u[0] : u;
  return x && typeof x === "object" && "nome" in x ? String((x as { nome: unknown }).nome ?? "") || null : null;
}
