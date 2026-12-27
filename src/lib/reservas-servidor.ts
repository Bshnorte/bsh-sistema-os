import "server-only";
import { cache } from "react";
import { chaveCodigo } from "@/lib/makita";
import { chaveDaPeca } from "@/lib/oficina-servidor";
import { unidadesNaSacola } from "@/lib/oficina";
import { primeiraLinha } from "@/lib/padronizacao";
import { maisPrazoAntes, noSaldo, type Reservas } from "@/lib/reservas";
import { clienteAdmin } from "@/lib/supabase/admin";

type Linha = Record<string, unknown>;
const COLUNAS = "bling_id, numero, situacao_nome, equipamento, data_prevista";
/** Situações em que a peça separada ainda não teve baixa no Bling. As demais só entram se ainda houver sacola. */
const ANTES_DA_BAIXA = ["aberto", "aprovad", "aguardando", "picking", "garantia", "negocia", "impedid", "montar", "remontad", "sem conserto", "sucata", "cancel"]
  .map((s) => `situacao_nome.ilike.%${s}%`).join(",");

async function porPartes(ids: number[], ler: (l: number[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Linha[]> {
  const partes: number[][] = [];
  for (let i = 0; i < ids.length; i += 100) partes.push(ids.slice(i, i + 100));
  return (await Promise.all(partes.map(async (l) => {
    const r = await ler(l);
    if (r.error) throw new Error(r.error.message);
    return (r.data ?? []) as Linha[];
  }))).flat();
}

/** Todas as peças guardadas em sacola ou já entregues na oficina, por código. Só leitura; quem chama confere o acesso. */
export const carregarReservas = cache(async (): Promise<Reservas> => {
  const admin = clienteAdmin();
  const [comSacola, semBaixa, semSaida] = await Promise.all([
    admin.from("oficina_os").select(`bling_id, os_bling!inner(${COLUNAS})`).not("sacola", "is", null).limit(1000),
    admin.from("os_bling").select(`${COLUNAS}, oficina_pecas!inner(chave)`).eq("oficina_pecas.situacao", "ok").or(ANTES_DA_BAIXA).order("bling_id", { ascending: false }).limit(1000),
    // Entrada lançada com a máquina já em conserto: a peça está no saldo até a saída.
    admin.from("compras_itens").select(`os_bling!inner(${COLUNAS}), compras_entradas!inner(saida)`).eq("compras_entradas.saida", "falta").limit(500),
  ]);
  const erro = comSacola.error ?? semBaixa.error;
  if (erro) throw new Error(erro.message);
  const os = new Map<number, Linha>();
  for (const l of semBaixa.data as unknown as Linha[]) os.set(Number(l.bling_id), l);
  for (const l of comSacola.data as unknown as { bling_id: number; os_bling: Linha }[]) os.set(Number(l.bling_id), l.os_bling);
  for (const l of (semSaida.data ?? []) as unknown as { os_bling: Linha }[]) os.set(Number(l.os_bling.bling_id), l.os_bling);
  const ids = [...os.keys()];
  const [pecas, itens, nossas, compradas] = await Promise.all([
    porPartes(ids, (l) => admin.from("oficina_pecas").select("*").eq("situacao", "ok").in("bling_id", l)),
    porPartes(ids, (l) => admin.from("os_bling_itens").select("os_bling_id, codigo, nome, quantidade").eq("tipo", "peca").in("os_bling_id", l)),
    porPartes(ids, (l) => admin.from("oficina_os").select("bling_id, sacola").in("bling_id", l)),
    // Sem a tabela (SQL ainda não rodado), a busca segue como antes.
    semSaida.error ? [] : porPartes(ids, (l) => admin.from("compras_itens").select("bling_id, chave, compras_entradas!inner(situacao, saida)").eq("situacao", "chegou").in("bling_id", l)),
  ]);
  const sacola = new Map(nossas.map((x) => [Number(x.bling_id), x.sacola == null ? null : Number(x.sacola)]));
  const pedida = new Map<string, number>();
  for (const i of itens) {
    const k = `${i.os_bling_id}|${chaveDaPeca(i.codigo as string, i.nome as string)}`;
    pedida.set(k, (pedida.get(k) ?? 0) + (Number(i.quantidade ?? 1) || 1));
  }
  const entrada = new Map(compradas.map((c) => [`${c.bling_id}|${c.chave}`, (Array.isArray(c.compras_entradas) ? c.compras_entradas[0] : c.compras_entradas) as { situacao: string; saida: string | null }]));
  const r: Reservas = {};
  for (const p of pecas) {
    const id = Number(p.bling_id), l = os.get(id)!, origem = String(p.origem ?? "Estoque");
    const qtd = unidadesNaSacola(p, pedida.get(`${id}|${p.chave}`) ?? Number(p.guardada ?? 1));
    if (!(qtd > 0)) continue;
    const e = origem.startsWith("Compra") ? entrada.get(`${id}|${p.chave}`) : undefined;
    const chave = chaveCodigo(String(p.codigo_usado ?? "")) || String(p.chave), data = String(l.data_prevista ?? "");
    (r[chave] ??= []).push({
      sacola: sacola.get(id) ?? null, n: String(l.numero), maq: primeiraLinha(l.equipamento as string) || "Máquina sem nome",
      saida: data && !data.startsWith("0000") ? data.slice(0, 10) : null, qtd, origem,
      // Sem entrada no Bling, a peça ainda não está no saldo: aparece, mas não desconta.
      conta: e && e.situacao !== "feita" ? false : e?.saida === "falta" || noSaldo(String(l.situacao_nome ?? ""), origem),
      ...(e ? { entrada: e.situacao === "sem_nota" ? "nota" as const : e.situacao === "falta" ? "falta" as const : "feita" as const } : {}),
    });
  }
  for (const l of Object.values(r)) l.sort(maisPrazoAntes);
  return r;
});
