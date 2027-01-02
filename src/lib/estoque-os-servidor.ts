import "server-only";
import { blingEscrever, blingGet, ErroBling } from "@/lib/bling";
import { clienteAdmin } from "@/lib/supabase/admin";
import { type ItemOs, naoBate, pecasParaBaixar, pecaTexto, separarPorSaldo } from "@/lib/estoque-os";

// Saída e devolução de peça direto no estoque do Bling (POST /estoques), só quando a troca de situação pela
// API não baixa. Cada lançamento é anotado em oficina_estoque ANTES do envio: o índice único barra o segundo
// clique, e o envio que caiu no meio fica "incerto" e nunca é repetido sozinho.

type Admin = ReturnType<typeof clienteAdmin>;
type Linha = { id: number; bling_id: number; produto_id: number; deposito_id: number; codigo: string; nome: string; quantidade: number; situacao: string };
type Alvo = { id: number; n: string };
type Envio = Pick<Linha, "produto_id" | "deposito_id" | "codigo" | "nome" | "quantidade"> & { operacao: "S" | "E"; devolve?: number };

export type ResultadoEstoque = { feitos: string[]; pendentes: string[] };

/** Saídas desta OS que ainda não voltaram, inclusive as que ninguém confirmou. */
async function saidasAbertas(admin: Admin, id: number): Promise<Linha[]> {
  const { data, error } = await admin.from("oficina_estoque").select("id, bling_id, produto_id, deposito_id, codigo, nome, quantidade, situacao")
    .eq("bling_id", id).eq("operacao", "S").neq("situacao", "recusado").is("devolvida_em", null);
  if (error) throw new Error(error.message);
  return (data ?? []).map((l) => ({ ...l, id: Number(l.id), bling_id: Number(l.bling_id), produto_id: Number(l.produto_id), deposito_id: Number(l.deposito_id), quantidade: Number(l.quantidade) })) as Linha[];
}

async function lancar(admin: Admin, o: Alvo, autor: string, e: Envio): Promise<{ ok: boolean; motivo: string }> {
  const { data, error } = await admin.from("oficina_estoque").insert({ bling_id: o.id, autor, ...e }).select("id").single();
  if (error) {
    if (error.code === "23505") return { ok: false, motivo: "já estava sendo lançada" };
    throw new Error(error.message);
  }
  const fim = async (campos: Record<string, unknown>) => {
    const r = await admin.from("oficina_estoque").update({ ...campos, terminado_em: new Date().toISOString() }).eq("id", data.id);
    // Sem este registro a linha fica "enviando", que também bloqueia o segundo lançamento.
    if (r.error) console.error("oficina_estoque", data.id, r.error.message);
  };
  try {
    const r = await blingEscrever<{ data?: { id?: number } }>("POST", "/estoques", {
      produto: { id: e.produto_id }, deposito: { id: e.deposito_id }, operacao: e.operacao, quantidade: e.quantidade,
      observacoes: `${e.operacao === "S" ? "Saída" : "Devolução"} da OS ${o.n} pelo sistema`,
    });
    await fim({ situacao: "feito", estoque_id: r.json?.data?.id ?? null });
    return { ok: true, motivo: "" };
  } catch (x) {
    const incerto = !(x instanceof ErroBling) || x.codigo === "INCERTO";
    const motivo = x instanceof ErroBling && x.codigo === "SEM_PERMISSAO" ? "o Bling não deixou o sistema lançar estoque" : incerto ? "não tive a confirmação do Bling" : x.message;
    await fim({ situacao: incerto ? "incerto" : "recusado", motivo: motivo.slice(0, 300) });
    return { ok: false, motivo };
  }
}

export async function depositoPadrao(): Promise<{ id: number; nome: string }> {
  const r = await blingGet<{ data?: { id: number; descricao?: string; situacao?: number; padrao?: boolean }[] }>("/depositos", { limite: 100, pagina: 1 });
  const d = (r.data ?? []).find((x) => x.padrao);
  if (!d) throw new Error("Não achei o depósito padrão no Bling.");
  return { id: Number(d.id), nome: String(d.descricao ?? "").trim() };
}

/** Saldo físico de cada produto no depósito, lido do Bling na hora. */
export async function lerSaldos(produtos: number[], deposito: number): Promise<Map<number, number>> {
  const saldo = new Map<number, number>();
  for (let i = 0; i < produtos.length; i += 50) {
    const s = await blingGet<{ data?: { produto?: { id: number }; depositos?: { id: number; saldoFisico?: number }[] }[] }>("/estoques/saldos", { "idsProdutos[]": produtos.slice(i, i + 50).map(String) });
    for (const x of s.data ?? []) if (x.produto) saldo.set(Number(x.produto.id), Number(x.depositos?.find((d) => Number(d.id) === deposito)?.saldoFisico ?? 0));
  }
  return saldo;
}

/** Tira do estoque as peças da OS, lidas do Bling na hora. */
export async function darSaida(o: Alvo, autor: string): Promise<ResultadoEstoque> {
  const admin = clienteAdmin();
  const abertas = await saidasAbertas(admin, o.id);
  const os = (await blingGet<{ data?: { pecas?: ItemOs[] } }>(`/ordens/servico/${o.id}`)).data;
  const { pecas, semCadastro } = pecasParaBaixar(os?.pecas ?? []);
  const r: ResultadoEstoque = { feitos: [], pendentes: semCadastro.map((c) => `${c}: sem cadastro no Bling`) };
  for (const a of abertas) if (a.situacao !== "feito") r.pendentes.push(`${pecaTexto({ ...a, qtd: a.quantidade })}: lançamento anterior sem confirmação`);
  const jaSaiu = new Set(abertas.map((a) => a.produto_id));
  const novas = pecas.filter((p) => !jaSaiu.has(p.produto));
  if (!novas.length) return r;

  const { id: deposito } = await depositoPadrao();
  const saldo = await lerSaldos(novas.map((p) => p.produto), deposito);
  const { lancar: vao, semSaldo } = separarPorSaldo(pecas, saldo, jaSaiu);
  for (const p of semSaldo) r.pendentes.push(`${pecaTexto(p)}: saldo no Bling é ${saldo.get(p.produto) ?? 0}`);
  for (const p of vao) {
    const x = await lancar(admin, o, autor, { produto_id: p.produto, deposito_id: deposito, codigo: p.codigo, nome: p.nome, quantidade: p.qtd, operacao: "S" });
    if (x.ok) r.feitos.push(pecaTexto(p)); else r.pendentes.push(`${pecaTexto(p)}: ${x.motivo}`);
  }
  return r;
}

/** Devolve ao estoque só o que o sistema tirou por esta OS. */
export async function devolverSaida(o: Alvo, autor: string): Promise<ResultadoEstoque> {
  const admin = clienteAdmin(), r: ResultadoEstoque = { feitos: [], pendentes: [] };
  for (const a of await saidasAbertas(admin, o.id)) {
    const texto = pecaTexto({ ...a, qtd: a.quantidade });
    if (a.situacao !== "feito") { r.pendentes.push(`${texto}: a saída ficou sem confirmação`); continue; }
    const x = await lancar(admin, o, autor, { produto_id: a.produto_id, deposito_id: a.deposito_id, codigo: a.codigo, nome: a.nome, quantidade: a.quantidade, operacao: "E", devolve: a.id });
    if (!x.ok) { r.pendentes.push(`${texto}: ${x.motivo}`); continue; }
    const { error } = await admin.from("oficina_estoque").update({ devolvida_em: new Date().toISOString() }).eq("id", a.id);
    if (error) console.error("oficina_estoque devolvida", a.id, error.message);
    r.feitos.push(texto);
  }
  return r;
}

export type Desencontro = { chave: string; id: number; n: string; situacao: string; pecas: string[] };

/** OS com peça tirada pelo sistema que voltou, no Bling, para antes do conserto. */
export async function desencontros(): Promise<Desencontro[]> {
  const admin = clienteAdmin();
  const { data, error } = await admin.from("oficina_estoque").select("id, bling_id, codigo, nome, quantidade, os_bling(numero, situacao_nome)")
    .eq("operacao", "S").in("situacao", ["feito", "incerto"]).is("devolvida_em", null).order("id", { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  const m = new Map<number, Desencontro>();
  for (const l of (data ?? []) as unknown as { id: number; bling_id: number; codigo: string; nome: string; quantidade: number; os_bling: { numero: string; situacao_nome: string | null } | null }[]) {
    const situacao = l.os_bling?.situacao_nome ?? "", id = Number(l.bling_id);
    if (!naoBate(situacao)) continue;
    const d = m.get(id) ?? { chave: `estoque:${l.id}:${situacao}`.slice(0, 120), id, n: String(l.os_bling?.numero ?? ""), situacao, pecas: [] };
    d.pecas.push(pecaTexto({ codigo: l.codigo, nome: l.nome, qtd: Number(l.quantidade) }));
    m.set(id, d);
  }
  return [...m.values()];
}
