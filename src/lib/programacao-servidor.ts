import "server-only";
import type { Feito } from "@/lib/andamento";
import { cache } from "react";
import { clienteAdmin } from "@/lib/supabase/admin";
import { nomesDosClientes } from "@/lib/nomes-clientes";
import type { Pronta } from "@/lib/busca-pcp";
import { tarefas, type Compras, type Passo } from "@/lib/conducao";
import { porPrevisao } from "@/lib/conducao";
import { lerCompras, lerPassos } from "@/lib/conducao-servidor";
import { lerLocais } from "@/lib/local-maquina";
import { diaDe, minutoManaus, paraIso, type Tipo } from "@/lib/oficina";
import { quadroDaOficina } from "@/lib/oficina-servidor";
import { primeiraLinha } from "@/lib/padronizacao";
import type { FeitaHoje } from "@/lib/programacao";

// Leitura da Programação nova (gestor, 26/12/2026). As contas estão em programacao.ts e busca-pcp.ts.

/** O quadro com a chegada prevista de cada peça comprada. */
export const quadroProgramacao = cache(async () => {
  const { of, q } = await quadroDaOficina();
  if (of.semSql || of.erro) return { of, q, passos: [] as Passo[], compras: null as Compras | null };
  const [passos, compras] = await Promise.all([lerPassos().catch(() => null), lerCompras(of).catch(() => null)]);
  if (compras) porPrevisao(q, compras, passos ?? []);
  return { of, q, passos: passos ?? [], compras };
});
export const ordemDoDia = async (): Promise<string[]> => { const { of, q, passos, compras } = await quadroProgramacao(); return compras ? tarefas(q, compras, passos, new Set(of.avisadas)).map((t) => t.titulo) : []; };
export const locaisDaOficina = cache(async () => new Map([...(await lerLocais(clienteAdmin(), (await quadroDaOficina()).q.x.os.map((o) => o.id)))].map(([id, l]) => [id, l.toUpperCase()])));

/** O que a oficina já terminou hoje, para a linha do tempo. */
export async function feitasHoje(agora: number): Promise<FeitaHoje[]> {
  const admin = clienteAdmin(), { data } = await admin.from("oficina_trabalhos").select("bling_id, tipo, pessoa, inicio, fim, os_bling(numero)").gte("fim", paraIso(diaDe(agora) * 1440)).order("inicio").limit(200);
  return ((data ?? []) as unknown as { bling_id: number; tipo: Tipo; pessoa: string; inicio: string; fim: string; os_bling: { numero: string } | null }[])
    .map((t) => ({ n: String(t.os_bling?.numero ?? ""), t: t.tipo, q: t.pessoa, de: Math.max(minutoManaus(t.inicio), diaDe(agora) * 1440), ate: minutoManaus(t.fim) }));
}

/** O que já foi terminado nas OS da oficina, para a busca separar o feito do programado. */
export const feitosDaOficina = cache(async (): Promise<Feito[]> => {
  const ids = (await quadroDaOficina()).q.x.os.map((o) => o.id);
  if (!ids.length) return [];
  const { data, error } = await clienteAdmin().from("oficina_trabalhos").select("bling_id, tipo, pessoa, fim").in("bling_id", ids).eq("resultado", "terminou").not("fim", "is", null).order("fim", { ascending: false }).limit(1000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((t) => ({ id: Number(t.bling_id), t: t.tipo as Tipo, q: String(t.pessoa), fim: String(t.fim) }));
});

/** Serviço concluído no Bling: pronta, esperando o cliente retirar. */
export async function prontasNaLoja(agora: number): Promise<Pronta[]> {
  const admin = clienteAdmin(), { data } = await admin.from("os_bling").select("bling_id, numero, equipamento, cliente_id, contato_bling_id").ilike("situacao_nome", "servi_o conclu%").order("bling_id", { ascending: false }).limit(300);
  const l = data ?? [], ids = l.map((o) => Number(o.bling_id));
  if (!l.length) return [];
  const [sit, nomeDe, locais] = await Promise.all([
    admin.from("os_bling_situacoes").select("bling_id, visto_em").in("bling_id", ids).ilike("situacao_nome", "servi_o conclu%").neq("origem", "inicio_registro").order("visto_em", { ascending: false }).limit(1000),
    nomesDosClientes(admin, l), lerLocais(admin, ids),
  ]);
  const desde = new Map<number, string>();
  for (const s of sit.data ?? []) if (!desde.has(Number(s.bling_id))) desde.set(Number(s.bling_id), String(s.visto_em));
  return l.map((o): Pronta => { const id = Number(o.bling_id), d = desde.get(id); return { id, n: String(o.numero), maq: primeiraLinha(o.equipamento as string) || "Máquina sem nome", cli: nomeDe(o), local: locais.get(id) ?? "", dias: d ? diaDe(agora) - diaDe(minutoManaus(d)) : null }; })
    .sort((a, b) => (b.dias ?? 999) - (a.dias ?? 999));
}

export type Pedido = { id: number; titulo: string; situacao: "espera" | "sim" | "outro" | "nao"; resposta: string; quem: string; meu: boolean };
/** O gestor vê os que esperam decisão; quem pediu vê os seus até tocar em "Entendi". */
export async function lerPedidos(eu: { id: string; perfil: string }): Promise<Pedido[]> {
  const { data, error } = await clienteAdmin().from("programacao_pedidos").select("id, titulo, situacao, resposta, por, usuarios!programacao_pedidos_por_fkey(nome)").is("visto_em", null).neq("situacao", "cancelado").order("em").limit(100);
  if (error) return [];
  return (data as unknown as { id: number; titulo: string; situacao: Pedido["situacao"]; resposta: string; por: string | null; usuarios: { nome: string } | null }[])
    .map((p) => ({ id: Number(p.id), titulo: p.titulo, situacao: p.situacao, resposta: p.resposta, quem: (p.usuarios?.nome ?? "PCP").trim().split(" ")[0], meu: p.por === eu.id }))
    .filter((p) => p.meu || (p.situacao === "espera" && eu.perfil === "gestor"));
}
