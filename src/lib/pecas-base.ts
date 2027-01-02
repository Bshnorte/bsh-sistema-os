import "server-only";
import { blingGet } from "@/lib/bling";
import { codigosAtuais, produtosPorCodigo, produtosPorNome } from "@/lib/cotacao-servidor";
import { chaveDePara } from "@/lib/de-para";
import { chaveCodigo } from "@/lib/makita";
import { chaveDaPeca } from "@/lib/oficina-servidor";
import { disponivel, type Disponivel } from "@/lib/orcamento-tecnico";
import { carregarReservas } from "@/lib/reservas-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";

// Cópia local das peças do Bling para o orçamento técnico (gestor, 01/01/2027): avisos do Bling a cada mudança e uma
// conferência completa por dia. Só consulta: aqui não há reserva, baixa nem compra. Quem chama confere o acesso.

export type PecaLida = { id: number; codigo?: string; nome?: string; preco?: number | null; fisico?: number; virtual?: number; ativo?: boolean };
export async function gravarPecas(l: PecaLida[], em: Date, completa = false): Promise<void> {
  const admin = clienteAdmin(), itens = [...new Map(l.map((p) => [p.id, { ...p, ...(p.codigo == null ? {} : { chave: chaveCodigo(p.codigo) }) }])).values()];
  for (let i = 0; i < itens.length; i += 1000) {
    const { error } = await admin.rpc("pecas_base_gravar", { p_itens: itens.slice(i, i + 1000), p_em: em.toISOString(), p_completa: completa && i + 1000 >= itens.length });
    if (error) throw new Error(error.message);
  }
}

export type PecaAchada = { produtoId: number; codigo: string; nome: string; preco: number | null; disp: Disponivel | null; /** O código pedido virou este. */ no_lugar_de?: string };
type Linha = { produto_id: number; codigo: string; chave: string; nome: string; preco: number | null; fisico: number | null; virtual: number | null };
const daBase = (x: Linha) => ({ produtoId: Number(x.produto_id), codigo: x.codigo, nome: x.nome, preco: Number(x.preco) > 0 ? Number(x.preco) : null, fisico: x.fisico == null ? null : Number(x.fisico), virtual: x.virtual == null ? null : Number(x.virtual) });
type Crua = ReturnType<typeof daBase>;
const COLUNAS = "produto_id, codigo, chave, nome, preco, fisico, virtual";

/** Saldo lido na hora. Sem o Bling, vale o da cópia. */
async function saldosDeAgora(l: Crua[]): Promise<void> {
  const ids = l.map((p) => p.produtoId), em = new Date(), novos: PecaLida[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await blingGet<{ data?: { produto?: { id?: number }; saldoFisicoTotal?: number; saldoVirtualTotal?: number }[] }>("/estoques/saldos", { "idsProdutos[]": ids.slice(i, i + 50).map(String) });
    for (const s of r.data ?? []) {
      const p = l.find((x) => x.produtoId === s.produto?.id);
      if (!p) continue;
      p.fisico = Number(s.saldoFisicoTotal ?? 0); p.virtual = Number(s.saldoVirtualTotal ?? 0);
      novos.push({ id: p.produtoId, fisico: p.fisico, virtual: p.virtual });
    }
  }
  await gravarPecas(novos, em).catch(() => {});
}

/** Peças que OS aprovadas pedem e ninguém separou ainda, por código do Bling. */
async function comprometidas(codigos: string[], destaOs: number): Promise<Map<string, number>> {
  const admin = clienteAdmin(), m = new Map<string, number>(), cs = [...new Set(codigos.filter(Boolean))];
  if (!cs.length) return m;
  const { data, error } = await admin.from("os_bling_itens").select("os_bling_id, codigo, nome, quantidade, os_bling!inner(situacao_nome)").eq("tipo", "peca").in("codigo", cs).neq("os_bling_id", destaOs)
    .or("situacao_nome.ilike.aprovad%,situacao_nome.ilike.aguardando componente%,situacao_nome.ilike.%picking%", { referencedTable: "os_bling" }).limit(500);
  if (error) throw new Error(error.message);
  const ids = [...new Set(data.map((x) => Number(x.os_bling_id)))];
  const { data: sep } = ids.length ? await admin.from("oficina_pecas").select("bling_id, chave, situacao, guardada").in("bling_id", ids) : { data: [] };
  const separada = new Map((sep ?? []).filter((x) => x.situacao === "ok").map((x) => [`${x.bling_id}|${x.chave}`, x.guardada == null ? Infinity : Number(x.guardada)]));
  for (const x of data) m.set(chaveCodigo(x.codigo), (m.get(chaveCodigo(x.codigo)) ?? 0) + Math.max(0, Number(x.quantidade) - (separada.get(`${x.os_bling_id}|${chaveDaPeca(String(x.codigo), String(x.nome ?? ""))}`) ?? 0)));
  return m;
}

async function completar(l: Crua[], os: { id: number; n: string }, aoVivo: boolean): Promise<PecaAchada[]> {
  if (aoVivo) await saldosDeAgora(l).catch(() => {});
  const [reservas, comp] = await Promise.all([carregarReservas().catch(() => null), comprometidas(l.map((p) => p.codigo), os.id).catch(() => null)]);
  return l.map(({ fisico, virtual, ...p }) => ({ ...p, disp: reservas && comp ? disponivel({ fisico, virtual, reservas: reservas[chaveCodigo(p.codigo)], comprometidas: comp.get(chaveCodigo(p.codigo)) ?? 0, n: os.n }) : null }));
}

/** Procura pelos códigos exatos, com o de/para. Devolve só o que tem cadastro. */
export async function pecasPorCodigo(codigos: string[], os: { id: number; n: string }): Promise<Map<string, PecaAchada>> {
  const pedidos = [...new Set(codigos.map((c) => c.trim()).filter(Boolean))].slice(0, 60), admin = clienteAdmin(), saida = new Map<string, PecaAchada>();
  if (!pedidos.length) return saida;
  const novos = await codigosAtuais(pedidos), querem = pedidos.map((c) => ({ c, tentar: [novos.get(chaveDePara(c)), c].filter((x): x is string => Boolean(x)) }));
  const chaves = [...new Set(querem.flatMap((q) => q.tentar.map(chaveCodigo)))], achadas = new Map<string, Crua>();
  const { data } = await admin.from("pecas_base").select(COLUNAS).in("chave", chaves).eq("ativo", true);
  for (const x of (data ?? []) as Linha[]) { const ja = achadas.get(x.chave); if (!ja || (!ja.preco && x.preco)) achadas.set(x.chave, daBase(x)); }
  // O que a cópia não tem pode ser cadastro de agora há pouco: pergunta ao Bling.
  const faltam = querem.filter((q) => !q.tentar.some((c) => achadas.has(chaveCodigo(c)))).flatMap((q) => q.tentar);
  if (faltam.length) {
    try {
      const em = new Date(), r = await produtosPorCodigo(faltam);
      for (const [k, p] of r) if (!p.servico) achadas.set(k, { produtoId: p.id, codigo: p.codigo, nome: p.nome, preco: p.preco > 0 ? p.preco : null, fisico: null, virtual: p.saldo });
      await gravarPecas([...r.values()].filter((p) => !p.servico).map((p) => ({ id: p.id, codigo: p.codigo, nome: p.nome, preco: p.preco, virtual: p.saldo })), em).catch(() => {});
    } catch { /* Bling fora do ar: fica como sem cadastro, e o consultor resolve */ }
  }
  const prontas = new Map((await completar([...new Map([...achadas.values()].map((p) => [p.produtoId, p])).values()], os, true)).map((p) => [chaveCodigo(p.codigo), p]));
  for (const q of querem) {
    const c = q.tentar.find((x) => prontas.has(chaveCodigo(x)));
    if (c) saida.set(q.c, { ...prontas.get(chaveCodigo(c))!, ...(chaveCodigo(c) === chaveCodigo(q.c) ? {} : { no_lugar_de: q.c }) });
  }
  return saida;
}

/** Busca do técnico: código ou pedaços do nome. */
export async function buscarPecas(texto: string, os: { id: number; n: string }): Promise<PecaAchada[]> {
  const t = texto.trim().slice(0, 80), admin = clienteAdmin(), chave = chaveCodigo(t);
  if (t.length < 3) return [];
  const temNumero = /\d/.test(t) && !/\s/.test(t), palavras = t.split(/\s+/).map((p) => p.replace(/[%_,()\\"]/g, "")).filter(Boolean).slice(0, 5);
  let q = admin.from("pecas_base").select(COLUNAS).eq("ativo", true).limit(20);
  if (temNumero && chave) q = q.like("chave", `${chave}%`); else for (const p of palavras) q = q.ilike("nome", `%${p}%`);
  const { data } = await q.order("nome");
  let l = ((data ?? []) as Linha[]).map(daBase);
  // A cópia pode não ter tudo (antes da primeira conferência do dia, ou cadastro novo): completa com o Bling.
  // Sem o Bling, valem as que a cópia achou; sem nenhuma, a tela avisa.
  if (l.length < 20) {
    try {
      const r = temNumero ? [...(await produtosPorCodigo([t])).values()] : await produtosPorNome(t), ja = new Set(l.map((p) => p.produtoId));
      l = [...l, ...r.filter((p) => !p.servico && !ja.has(p.id)).map((p) => ({ produtoId: p.id, codigo: p.codigo, nome: p.nome, preco: p.preco > 0 ? p.preco : null, fisico: null, virtual: p.saldo }))].slice(0, 20);
    } catch (e) { if (!l.length) throw e; }
  }
  return completar(l, os, false);
}

/** Aviso do Bling (produto ou estoque). Sem o valor no aviso, a conferência do dia acerta. */
export async function avisoDoBling(a: { event?: string; date?: string; data?: Record<string, unknown> }): Promise<void> {
  const [recurso, acao] = String(a.event ?? "").split("."), d = a.data ?? {}, em = new Date(String(a.date ?? "")), quando = Number.isNaN(em.getTime()) || em.getTime() > Date.now() ? new Date() : em;
  const n = (v: unknown) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
  if (recurso === "product") {
    const id = n(d.id);
    if (!id) return;
    if (acao === "deleted") return gravarPecas([{ id, codigo: "", nome: "", ativo: false }], quando);
    if (typeof d.codigo !== "string" && typeof d.nome !== "string") return;
    return gravarPecas([{ id, codigo: String(d.codigo ?? ""), nome: String(d.nome ?? ""), ...(n(d.preco) == null ? {} : { preco: n(d.preco) }), ativo: (d.situacao == null || d.situacao === "A") && d.tipo !== "S" }], quando);
  }
  if (recurso === "stock" || recurso === "virtual_stock") {
    const id = n((d.produto as { id?: unknown } | undefined)?.id), fisico = n(d.saldoFisicoTotal), virtual = n(d.saldoVirtualTotal);
    if (id && (fisico != null || virtual != null)) await gravarPecas([{ id, ...(fisico == null ? {} : { fisico }), ...(virtual == null ? {} : { virtual }) }], quando);
    // Prova a mais da baixa nativa da OS. Sem a tabela (SQL não rodado), segue como antes.
    if (id && fisico != null && recurso === "stock") await clienteAdmin().rpc("baixa_aviso", { p_produto: id, p_saldo: fisico, p_em: quando.toISOString() });
  }
}
