import "server-only";
import { lerNegociavel, type Falha } from "@/lib/cobranca-servidor";
import { conferirCombinado, margemQueSobra, type Brinde, type PedidoCombinado } from "@/lib/desconto";
import { mensagemErroBling } from "@/lib/bling-leitura";
import { custosDasPecas } from "@/lib/revisao-ia-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";

// Etapa 4 da Central de Fechamento, parte 2: o desconto ou o brinde da OS, com os valores do Bling lidos na hora.
// Grava só o nosso registro: o vendedor põe o desconto no Bling à mão.
const cent = (v: number) => Math.round(v * 100) / 100;
/** null = falta rodar o SQL (ou não deu para ler). */
export async function lerBrindes(): Promise<Brinde[] | null> {
  const { data, error } = await clienteAdmin().from("fechamento_brindes").select("id, nome, custo, venda").is("tirado_em", null).order("nome").limit(100);
  if (error) { console.error("[desconto] brindes:", error.message); return null; }
  return data.map((b) => ({ id: Number(b.id), nome: b.nome, custo: Number(b.custo), venda: Number(b.venda) }));
}

export type MesaDeDesconto = { ok: true; numero: string; maquina: string; cheio: number; /** O desconto que já está na OS do Bling. */ desconto: number; /** null = tem peça sem custo. */ custo: number | null; semCusto: string[]; brindes: Brinde[] } | Falha;
export async function mesaDeDesconto(blingId: number): Promise<MesaDeDesconto> {
  const [o, brindes] = await Promise.all([lerNegociavel(blingId), lerBrindes()]);
  if (!brindes) return { ok: false, erro: "Falta rodar no banco o SQL dos descontos e brindes (fechamento_combinados)." };
  if (!o.ok) return o;
  const { pecas, equipamento, numero, desconto } = o.d, cheio = cent(o.d.total + desconto);
  if (!(o.d.total > 0)) return { ok: false, erro: "Esta OS está sem valor no Bling." };
  let custos: (number | null)[];
  try { custos = pecas.length ? await custosDasPecas(clienteAdmin(), pecas.map((p) => p.codigo), equipamento) : []; }
  catch (e) { return { ok: false, erro: `Não consegui ler o custo das peças: ${mensagemErroBling(e)}` }; }
  const semCusto = pecas.filter((_, i) => custos[i] == null).map((p) => p.nome || p.codigo || "Peça sem nome");
  return { ok: true, numero, maquina: equipamento, cheio, desconto, brindes, semCusto, custo: semCusto.length ? null : cent(pecas.reduce((s, p, i) => s + p.quantidade * custos[i]!, 0)) };
}

export async function combinar(blingId: number, p: PedidoCombinado, por: string): Promise<{ ok: true } | Falha> {
  const m = await mesaDeDesconto(blingId);
  if (!m.ok) return m;
  const c = conferirCombinado(p, m.cheio, m.brindes);
  if (!c.ok) return c;
  const b = c.brinde, margem = m.custo == null ? null : Math.max(-9999, margemQueSobra(m.cheio - c.desconto, m.custo + (b?.custo ?? 0)));
  const { error } = await clienteAdmin().rpc("fechamento_combinar", {
    p_usuario: por,
    p: { bling_id: blingId, numero: m.numero, tipo: b ? "brinde" : "desconto", cheio: m.cheio, desconto: c.desconto, brinde_id: b?.id ?? null, brinde_nome: b?.nome ?? null, brinde_custo: b?.custo ?? null, custo_pecas: m.custo, margem },
  });
  if (!error) return { ok: true };
  if (error.code !== "23505") console.error("[desconto] combinar:", error.message);
  return { ok: false, erro: error.code === "23505" ? "Outra pessoa acabou de combinar nesta OS. Feche e abra de novo." : "Não consegui salvar. Tente de novo." };
}
