import "server-only";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { orcamentoMudou, valorCombinado, type Combinado } from "@/lib/desconto";
import { momentoDa } from "@/lib/fechamento";
import { travaDoEnvio } from "@/lib/autorizacao-orcamento";
import { gerarPdfOrcamento, nomeDoArquivo } from "@/lib/orcamento";
import { LOJA_PADRAO, lerDadosOrcamento, logoDaLoja } from "@/lib/orcamento-servidor";
import { lerPagamento, situacaoDoPainel } from "@/lib/painel";
import { cobranca, codigoPix, conferirChavePix, textoDoPix, type ChavePix } from "@/lib/pix";
import { clienteAdmin } from "@/lib/supabase/admin";

// Etapa 4 da Central de Fechamento: o PDF e o Pix da OS, sempre com o que está no Bling AGORA. Só leitura.
export const CHAVE_PIX = "pix_loja";
/** null = a chave ainda não foi posta. Erro de leitura não vira "sem chave". */
export async function lerPixDaLoja(): Promise<ChavePix | null> {
  const { data, error } = await clienteAdmin().from("parametros_loja").select("valor").eq("chave", CHAVE_PIX).maybeSingle();
  if (error) throw new Error("Não consegui ler a chave Pix da loja.");
  const r = data ? conferirChavePix(data.valor as Record<string, unknown>) : null;
  return r?.ok ? r.pix : null;
}

/** O desconto ou o brinde que vale na OS. null = nenhum, ou falta rodar o SQL; erro de leitura não vira "nenhum". */
export async function lerCombinado(blingId: number): Promise<Combinado | null> {
  const { data, error } = await clienteAdmin().from("fechamento_combinados").select("id, tipo, cheio, desconto, brinde_nome").eq("bling_id", blingId).is("desfeito_em", null).maybeSingle();
  if (error && !["42P01", "PGRST205"].includes(error.code)) throw new Error("Não consegui ler o desconto combinado. Tente de novo.");
  return data ? { id: Number(data.id), tipo: data.tipo as Combinado["tipo"], cheio: Number(data.cheio), desconto: Number(data.desconto), brinde: data.brinde_nome } : null;
}

export type Falha = { ok: false; erro: string };
/** Lê a OS no Bling e só segue se ela está liberada para negociar. */
export async function lerNegociavel(blingId: number) {
  try {
    const [d, nossa] = await Promise.all([lerDadosOrcamento(blingId), clienteAdmin().from("os_bling").select("situacao_nome, observacoes_internas").eq("bling_id", blingId).maybeSingle()]);
    if (nossa.error || !nossa.data) return { ok: false as const, erro: "Não consegui ler a OS agora. Tente de novo." };
    const situacao = d.situacao || String(nossa.data.situacao_nome ?? "");
    if (momentoDa({ chave: situacaoDoPainel(situacao).chave, situacao }) !== "negociar") return { ok: false as const, erro: "Só dá para mandar valor de OS liberada para negociação." };
    const trava = await travaDoEnvio(blingId);
    if (trava) return { ok: false as const, erro: trava };
    return { ok: true as const, d, obs: String(nossa.data.observacoes_internas ?? "") };
  } catch (e) { return { ok: false as const, erro: `Não consegui ler a OS no Bling: ${mensagemErroBling(e)}` }; }
}

export async function pdfDaOs(blingId: number): Promise<{ ok: true; bytes: Uint8Array<ArrayBuffer>; nome: string } | Falha> {
  const o = await lerNegociavel(blingId);
  if (!o.ok) return o;
  if (!(o.d.total > 0)) return { ok: false, erro: "Esta OS está sem valor no Bling." };
  let c: Combinado | null;
  try { c = await lerCombinado(blingId); } catch (e) { return { ok: false, erro: (e as Error).message }; }
  // O PDF sai com o valor do Bling: com outro preço combinado, o cliente receberia dois valores.
  if (c && Math.abs(o.d.total - valorCombinado(c)) > 0.05) return { ok: false, erro: "O valor combinado ainda não está no Bling, e o PDF sai com o que está lá. Acerte a OS no Bling e mande de novo." };
  return { ok: true, bytes: new Uint8Array(await gerarPdfOrcamento(o.d, LOJA_PADRAO, await logoDaLoja())), nome: nomeDoArquivo(o.d.numero, o.d.remessa) };
}

export type PixDaOs = { ok: true; valor: number; cheio: number | null; pago: number; brinde: string | null; texto: string; codigo: string; recebe: ChavePix } | Falha & { semChave?: boolean };
export async function pixDaOs(blingId: number): Promise<PixDaOs> {
  let recebe: ChavePix | null;
  try { recebe = await lerPixDaLoja(); } catch (e) { return { ok: false, erro: (e as Error).message }; }
  if (!recebe) return { ok: false, semChave: true, erro: "Falta o gestor colocar a chave Pix da loja." };
  const o = await lerNegociavel(blingId);
  if (!o.ok) return o;
  const p = lerPagamento(o.obs);
  // Pagamento de várias OS juntas, ou anotado sem valor claro: a conta seria chute.
  if (p.conferir || p.osCitadas.some((n) => n !== o.d.numero)) return { ok: false, erro: "As observações desta OS falam de pagamento, ou de outra OS junto. Confira o saldo no Bling antes de cobrar." };
  let k: Combinado | null;
  try { k = await lerCombinado(blingId); } catch (e) { return { ok: false, erro: (e as Error).message }; }
  if (k && orcamentoMudou(k, o.d.total + o.d.desconto)) return { ok: false, erro: "O orçamento mudou no Bling depois do que foi combinado. Refaça o desconto ou o brinde antes de cobrar." };
  const c = cobranca({ total: o.d.total, desconto: o.d.desconto, pago: p.pago, combinado: k && valorCombinado(k) }), brinde = k?.brinde ?? null;
  if (!c) return { ok: false, erro: p.pago > 0 ? "Esta OS já está paga." : "Esta OS está sem valor no Bling." };
  return { ok: true, ...c, pago: p.pago, brinde, recebe, codigo: codigoPix(recebe, c.valor, `OS${o.d.numero}`), texto: textoDoPix({ numero: o.d.numero, maquina: o.d.equipamento, ...c, nome: recebe.nome, brinde, agora: Date.now() }) };
}
