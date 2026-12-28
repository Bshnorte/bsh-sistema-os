"use server";

import { exigirComercial } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { relerSeAntiga } from "@/lib/bling-situacoes";
import { montarPecas, montarSacola, type SacolaDaOs } from "@/lib/pecas-da-os";

// Documentos da OS que abrem por cima do painel (coluna Documentos). Só leitura.
export type ItemOrcamento = { tipo: "peca" | "servico"; codigo: string | null; nome: string | null; quantidade: number; valor_unitario: number; desconto: number };
export type Documento =
  | { tipo: "orcamento"; numero: string; situacao: string | null; equipamento: string | null; problema: string | null; data: string | null; total: number | null; desconto: unknown; itens: ItemOrcamento[]; aviso: string | null }
  | { tipo: "obs"; numero: string; texto: string; aviso: string | null }
  | { tipo: "tecnico"; numero: string; texto: string; aviso: string | null }
  | { tipo: "nf"; numero: string; nota: string | null; garantia: string | null; linha: string | null; compra: string | null; atendimento: string; fotos: string[] }
  | { tipo: "sacola"; numero: string; dados: SacolaDaOs; aviso: string | null }
  | { tipo: "erro"; mensagem: string };

export async function lerDocumento(blingId: number, tipo: string): Promise<Documento> {
  await exigirComercial();
  if (!Number.isSafeInteger(blingId)) return { tipo: "erro", mensagem: "OS inválida." };
  // Ao abrir (gestor, 15/12/2026): relê do Bling se a cópia tem mais de 1 minuto.
  const releitura = tipo === "nf" ? { erro: null } : await relerSeAntiga(blingId);
  const aviso = releitura.erro ? `Não consegui atualizar do Bling agora: ${releitura.erro} Mostrando a última cópia.` : null;
  const admin = clienteAdmin();
  const { data: os, error } = await admin
    .from("os_bling")
    .select("numero, situacao_nome, equipamento, problema, data, total, observacoes_internas, observacoes_servico, desconto:bruto->desconto")
    .eq("bling_id", blingId)
    .maybeSingle();
  if (error || !os) return { tipo: "erro", mensagem: "Não achei a OS." };
  if (tipo === "obs") return { tipo: "obs", numero: os.numero, texto: os.observacoes_internas ?? "", aviso };
  if (tipo === "tecnico") return { tipo: "tecnico", numero: os.numero, texto: os.observacoes_servico ?? "", aviso };
  if (tipo === "sacola") {
    const [nossa, itens, estados, compras] = await Promise.all([
      admin.from("oficina_os").select("sacola").eq("bling_id", blingId).maybeSingle(),
      admin.from("os_bling_itens").select("os_bling_id, codigo, nome, quantidade").eq("tipo", "peca").eq("os_bling_id", blingId).order("ordem"),
      admin.from("oficina_pecas").select("*").eq("bling_id", blingId),
      admin.from("compras_itens").select("bling_id, chave, situacao, lote_id, prazo, codigo_usado, qtd").eq("bling_id", blingId).in("situacao", ["cotando", "marcus", "comprada"]),
    ]);
    if (nossa.error || itens.error || estados.error || compras.error) return { tipo: "erro", mensagem: "Não consegui ler a sacola agora. Tente de novo." };
    const pecas = [...(montarPecas(itens.data, estados.data, compras.data).get(blingId)?.values() ?? [])];
    return { tipo: "sacola", numero: os.numero, dados: montarSacola(nossa.data?.sacola == null ? null : Number(nossa.data.sacola), pecas, estados.data), aviso };
  }
  if (tipo === "nf") {
    const sessao = await clienteDaSessao();
    const { data: o } = await sessao
      .from("ordens_servico")
      .select("id, codigo, nota_fiscal, garantia_fabricante, garantia_linha, garantia_data_compra")
      .eq("bling_os_id", blingId)
      .maybeSingle();
    if (!o) return { tipo: "erro", mensagem: "Esta OS não foi aberta pelo sistema novo: não tem nota fiscal nem garantia guardadas." };
    const { data: fotos } = await sessao.from("fotos").select("caminho").eq("ordem_id", o.id).eq("categoria", "nota_fiscal");
    const caminhos = (fotos ?? []).map((f) => f.caminho);
    const { data: assinadas } = caminhos.length ? await sessao.storage.from("fotos-os").createSignedUrls(caminhos, 3600) : { data: [] };
    return {
      tipo: "nf", numero: os.numero, nota: o.nota_fiscal, garantia: o.garantia_fabricante, linha: o.garantia_linha,
      compra: o.garantia_data_compra, atendimento: o.codigo, fotos: (assinadas ?? []).map((a) => a.signedUrl).filter(Boolean) as string[],
    };
  }
  const { data: itens } = await admin
    .from("os_bling_itens")
    .select("tipo, codigo, nome, quantidade, valor_unitario, desconto")
    .eq("os_bling_id", blingId)
    .order("tipo", { ascending: false })
    .order("ordem");
  return {
    tipo: "orcamento", numero: os.numero, situacao: os.situacao_nome, equipamento: os.equipamento, problema: os.problema, data: os.data,
    total: os.total == null ? null : Number(os.total), desconto: os.desconto, aviso,
    itens: (itens ?? []).map((i) => ({
      tipo: i.tipo as "peca" | "servico", codigo: i.codigo, nome: i.nome, quantidade: Number(i.quantidade ?? 0),
      valor_unitario: Number(i.valor_unitario ?? 0), desconto: Number(i.desconto ?? 0),
    })),
  };
}
