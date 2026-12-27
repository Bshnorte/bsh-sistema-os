import "server-only";
import { roboId } from "@/lib/chavinha-aviso";
import { produtosPorCodigo } from "@/lib/cotacao-servidor";
import { deveCobrar, diasDesde, emConserto, jaBaixou, lerSaldos, textoCobrar, textoEntrada, textoSaidaBling, type Estado, type ItemEntrada } from "@/lib/entradas";
import { chaveCodigo } from "@/lib/makita";
import { avisarEquipeIds, registrar } from "@/lib/oficina-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";

// Nota, entrada e saída das peças compradas (compras_entradas). No Bling, só leitura de saldo.

type Admin = ReturnType<typeof clienteAdmin>;
type Linha = {
  id: number; situacao: "a_caminho" | "sem_nota" | "falta" | "feita"; base: number | null; visto: number | null; semCadastro: boolean; caiu: string | null; chegou: string; nota: string | null;
  entrada: string | null; saida: "falta" | "feita" | null; cobrada: string | null; avisos: string[];
  os: number | null; n: string | null; chave: string; codigo: string; nome: string; qtd: number; preco: number | null; fornecedor: string; sit: string; sacola: number | null; oficina: string | null;
};
const COLUNAS = "*, compras_itens!inner(bling_id, chave, codigo, codigo_usado, nome, qtd, preco, fornecedor, situacao, os_bling(numero, situacao_nome, oficina_os(sacola, na_oficina_em)))";
const checar = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
const um = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
const num = (x: unknown) => (x == null ? null : Number(x));

function linha(x: Record<string, unknown>): Linha {
  const i = x.compras_itens as Record<string, unknown>, o = um<Record<string, unknown>>(i.os_bling as Record<string, unknown>), of = um<Record<string, unknown>>(o?.oficina_os as Record<string, unknown>);
  return {
    id: Number(x.item_id), situacao: x.situacao as Linha["situacao"], base: num(x.saldo_base), visto: num(x.saldo_visto), semCadastro: Boolean(x.sem_cadastro), caiu: x.caiu_em as string | null,
    chegou: String(x.chegou_em ?? x.criado_em), nota: x.nota_em as string | null, entrada: x.entrada_em as string | null, saida: x.saida as Linha["saida"], cobrada: x.cobrada_em as string | null, avisos: (x.avisos ?? []) as string[],
    os: num(i.bling_id), n: o ? String(o.numero) : null, chave: String(i.chave), codigo: String(i.codigo_usado || i.codigo), nome: String(i.nome), qtd: Number(i.qtd), preco: num(i.preco), fornecedor: String(i.fornecedor ?? ""),
    sit: String(o?.situacao_nome ?? ""), sacola: num(of?.sacola), oficina: (of?.na_oficina_em ?? null) as string | null,
  };
}
/** O que ainda depende de alguém, na ordem em que chegou; e as entradas vistas de `desde` em diante. */
async function abertas(admin: Admin, desde?: string): Promise<Linha[]> {
  const { data, error } = await admin.from("compras_entradas").select(COLUNAS)
    .or(`situacao.in.(sem_nota,falta),saida.eq.falta${desde ? `,entrada_em.gte.${desde}` : ""}`).order("chegou_em").order("item_id").limit(500);
  checar(error);
  return (data ?? []).map(linha);
}
async function porIds(admin: Admin, ids: number[]): Promise<Linha[]> {
  if (!ids.length) return [];
  const { data, error } = await admin.from("compras_entradas").select(COLUNAS).in("item_id", ids).order("item_id");
  checar(error);
  return (data ?? []).map(linha);
}
/** Saldo por código. null = o Bling não respondeu. Código sem cadastro fica fora do mapa. */
async function saldos(codigos: string[]): Promise<Map<string, number> | null> {
  try {
    return new Map([...await produtosPorCodigo(codigos)].map(([k, p]) => [k, p.saldo]));
  } catch (e) {
    console.error("entradas saldo", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Troca os avisos das peças e encerra os antigos que não servem a mais nenhuma. */
async function trocarAvisos(admin: Admin, pecas: Linha[], novos: string[]): Promise<void> {
  if (!pecas.length) return;
  checar((await admin.from("compras_entradas").update({ avisos: novos }).in("item_id", pecas.map((p) => p.id))).error);
  const velhos = [...new Set(pecas.flatMap((p) => p.avisos))], livres: string[] = [];
  for (const v of velhos) {
    const { count, error } = await admin.from("compras_entradas").select("item_id", { count: "exact", head: true }).contains("avisos", [v]);
    checar(error);
    if (!count) livres.push(v);
  }
  if (livres.length) checar((await admin.rpc("chavinha_encerrar_sistema", { p_robo: await roboId(admin), p_ids: livres })).error);
}
const porFornecedor = (l: Linha[]) => [...new Set(l.map((p) => p.fornecedor))].map((f) => [f, l.filter((p) => p.fornecedor === f)] as const);

async function avisarEntrada(admin: Admin, l: Linha[]): Promise<void> {
  for (const [f, pecas] of porFornecedor(l)) await trocarAvisos(admin, pecas, (await avisarEquipeIds("patricia", textoEntrada(f, pecas), { tela: "/entradas" })).map((x) => x.id));
}

/** Marca a entrada. Se a máquina já está em conserto e o Bling não baixou, pede a saída. */
async function entrou(admin: Admin, l: Linha[], por: { id: string; nome: string } | null): Promise<void> {
  const agora = new Date().toISOString();
  for (const p of l) {
    let saida: Linha["saida"] = null;
    if (p.os && emConserto(p.sit)) {
      const { data } = await admin.from("oficina_estoque").select("codigo").eq("bling_id", p.os).eq("operacao", "S").eq("situacao", "feito").is("devolvida_em", null);
      if (!jaBaixou({ lancada: (data ?? []).some((x) => chaveCodigo(x.codigo) === chaveCodigo(p.codigo)), visto: p.base, caiu: p.caiu, oficina: p.oficina })) saida = "falta";
    }
    // Quem muda a situação primeiro avisa: a rotina e a tela podem ver a mesma entrada ao mesmo tempo.
    const { data: minha, error } = await admin.from("compras_entradas").update({ situacao: "feita", entrada_em: agora, entrada_por: por?.id ?? null, saida, caiu_em: null })
      .eq("item_id", p.id).in("situacao", ["sem_nota", "falta"]).select("item_id");
    checar(error);
    if (!minha?.length) continue;
    if (p.os) await registrar(admin, por?.nome ?? "BSH Flow", `Entrada no Bling: ${p.nome}, ${p.fornecedor}${por ? "" : ", vista pelo saldo"}`, { id: p.os, chave: p.chave }).catch(() => {});
    await trocarAvisos(admin, [p], saida ? (await avisarEquipeIds("patricia", textoSaidaBling(p), { os: p.n, tela: "/entradas" })).map((x) => x.id) : []);
  }
}
async function saiu(admin: Admin, l: Linha[]): Promise<void> {
  for (const p of l) {
    const { data: minha, error } = await admin.from("compras_entradas").update({ saida: "feita", saida_em: new Date().toISOString() }).eq("item_id", p.id).eq("saida", "falta").select("item_id");
    checar(error);
    if (minha?.length) await trocarAvisos(admin, [p], []);
  }
}

/** Compra liberada: guarda o saldo de agora, para reconhecer a entrada que vier antes da peça. Melhor esforço. */
export async function comprou(itens: { id: number; codigo: string }[]): Promise<void> {
  if (!itens.length) return;
  try {
    const s = await saldos(itens.map((i) => i.codigo));
    const v = (c: string) => (s ? s.get(chaveCodigo(c)) ?? 0 : null);
    checar((await clienteAdmin().from("compras_entradas").upsert(itens.map((i) => ({ item_id: i.id, saldo_base: v(i.codigo), saldo_visto: v(i.codigo) })), { onConflict: "item_id", ignoreDuplicates: true })).error);
  } catch (e) {
    console.error("entradas compra", e instanceof Error ? e.message : e);
  }
}

/**
 * A compra chegou. Com nota: se o saldo já subiu desde a compra, nada a fazer; senão a Patricia recebe o aviso.
 * Sem nota: ninguém é avisado agora, o PCP cobra. false = não consegui guardar.
 */
export async function chegou(ids: number[], nota: boolean, por: string): Promise<boolean> {
  if (!ids.length) return true;
  try {
    const admin = clienteAdmin(), agora = new Date().toISOString();
    checar((await admin.from("compras_entradas").upsert(ids.map((id) => ({
      item_id: id, situacao: nota ? "falta" : "sem_nota", chegou_em: agora, ...(nota ? { nota_em: agora, nota_por: por } : {}),
    })), { onConflict: "item_id" })).error);
    if (nota) await conferir(admin, await porIds(admin, ids), true);
    // Sem nota: a entrada só pode vir depois de agora.
    else checar((await admin.from("compras_entradas").update({ saldo_base: null, saldo_visto: null }).in("item_id", ids)).error);
    if (nota) await avisarEntrada(admin, (await porIds(admin, ids)).filter((p) => p.situacao === "falta"));
    else await conferir(admin, await porIds(admin, ids), false);
    return true;
  } catch (e) {
    console.error("entradas chegada", e instanceof Error ? e.message : e);
    return false;
  }
}

/** Lê o saldo das peças abertas e fecha o que entrou ou saiu. */
async function conferir(admin: Admin, pedidas: Linha[], conta = true): Promise<void> {
  if (!pedidas.length) return;
  // As outras compras da mesma peça entram juntas: a entrada de uma não pode contar para a outra.
  const tem = new Set(pedidas.map((p) => p.id)), chaves = new Set(pedidas.map((p) => chaveCodigo(p.codigo)));
  const { data, error } = await admin.from("compras_entradas").select(COLUNAS).in("situacao", ["sem_nota", "falta", "a_caminho"]).order("chegou_em").order("item_id").limit(1000);
  checar(error);
  const l = [...pedidas, ...(data ?? []).map(linha).filter((p) => !tem.has(p.id) && chaves.has(chaveCodigo(p.codigo)))].sort((a, b) => Number(a.situacao === "a_caminho") - Number(b.situacao === "a_caminho") || Date.parse(a.chegou) - Date.parse(b.chegou) || a.id - b.id);
  const s = await saldos(l.map((p) => p.codigo));
  if (!s) return;
  const agora = new Date().toISOString();
  const lidas = lerSaldos(l.map((p) => ({ id: p.id, chave: chaveCodigo(p.codigo), qtd: p.qtd, base: p.base, visto: p.visto, conta: (conta || !tem.has(p.id)) && (p.situacao === "falta" || p.situacao === "sem_nota") })), s);
  const feitas: Linha[] = [], sairam: Linha[] = [];
  for (const [i, x] of lidas.entries()) {
    const p = l[i], semCadastro = !s.has(chaveCodigo(p.codigo));
    if (x.feita) feitas.push({ ...p, visto: x.visto });
    if (p.saida === "falta" && x.caiu) sairam.push(p);
    if (p.visto === x.visto && p.base === x.base && p.semCadastro === semCadastro) continue;
    checar((await admin.from("compras_entradas").update({ saldo_base: x.base, saldo_visto: x.visto, sem_cadastro: semCadastro, ...(x.caiu ? { caiu_em: agora } : {}) }).eq("item_id", p.id)).error);
  }
  await entrou(admin, feitas, null);
  await saiu(admin, sairam);
}

/** Depois de cada leitura do Bling: vê as entradas pelo saldo e cobra do PCP a nota que não vem. */
export async function rodadaDasEntradas(): Promise<void> {
  try {
    const admin = clienteAdmin();
    const { data: caminho, error } = await admin.from("compras_entradas").select(COLUNAS).eq("situacao", "a_caminho").eq("compras_itens.situacao", "comprada").limit(300);
    checar(error);
    await conferir(admin, [...await abertas(admin), ...(caminho ?? []).map(linha)]);
    const agora = Date.now(), cobrar = (await abertas(admin)).filter((p) => p.situacao === "sem_nota" && deveCobrar(p.chegou, p.cobrada, agora));
    for (const [f, pecas] of porFornecedor(cobrar)) {
      const foi = await avisarEquipeIds("pcp", textoCobrar(f, pecas, Math.max(...pecas.map((p) => diasDesde(p.chegou, agora)))), { tela: "/entradas" });
      if (!foi.length) continue;
      checar((await admin.from("compras_entradas").update({ cobrada_em: new Date(agora).toISOString() }).in("item_id", pecas.map((p) => p.id))).error);
      await trocarAvisos(admin, pecas, foi.map((x) => x.id));
    }
  } catch (e) {
    console.error("entradas rodada", e instanceof Error ? e.message : e);
  }
}

export async function listarEntradas(comValor: boolean, conferirAgora: boolean): Promise<ItemEntrada[]> {
  const admin = clienteAdmin(), agora = Date.now();
  if (conferirAgora) await conferir(admin, await abertas(admin));
  const hoje = `${new Date(agora - 4 * 3600000).toISOString().slice(0, 10)}T04:00:00Z`;
  return (await abertas(admin, hoje)).map((p) => ({
    id: p.id, codigo: p.codigo, nome: p.nome, qtd: p.qtd, preco: comValor ? p.preco : null, fornecedor: p.fornecedor, n: p.n, dias: diasDesde(p.chegou, agora), semCadastro: p.semCadastro, avisos: p.avisos,
    estado: (p.situacao === "sem_nota" ? "nota" : p.situacao === "falta" ? "entrada" : p.saida === "falta" ? "saida" : "feita") as Estado,
    onde: !p.os ? "para o estoque" : emConserto(p.sit) ? "máquina já em conserto" : p.sacola != null ? `sacola S${p.sacola}` : p.oficina ? "já na oficina" : "",
  }));
}

/** O que a pessoa marca à mão. Só mexe no que ainda está na fase certa. */
export async function marcar(ids: number[], o: "nota" | "entrada" | "saida" | "voltar", eu: { id: string; nome: string }): Promise<void> {
  const admin = clienteAdmin(), l = await porIds(admin, ids), agora = new Date().toISOString();
  if (o === "nota") {
    const { data, error } = await admin.from("compras_entradas").update({ situacao: "falta", nota_em: agora, nota_por: eu.id }).in("item_id", ids).eq("situacao", "sem_nota").select("item_id");
    checar(error);
    const meus = new Set((data ?? []).map((x) => Number(x.item_id)));
    await avisarEntrada(admin, l.filter((p) => meus.has(p.id)));
  } else if (o === "entrada") await entrou(admin, l.filter((p) => p.situacao === "falta" || p.situacao === "sem_nota"), eu);
  else if (o === "saida") await saiu(admin, l.filter((p) => p.saida === "falta"));
  else for (const p of l.filter((x) => x.situacao === "feita")) {
    const { error } = await admin.from("compras_entradas").update({ situacao: p.nota ? "falta" : "sem_nota", entrada_em: null, entrada_por: null, saida: null, saida_em: null, saldo_base: p.visto }).eq("item_id", p.id).eq("situacao", "feita");
    checar(error);
    await trocarAvisos(admin, [p], []);
    if (p.nota) await avisarEntrada(admin, [{ ...p, avisos: [] }]);
  }
}
