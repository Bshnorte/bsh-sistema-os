import "server-only";
import { blingGet } from "@/lib/bling";
import { situacoesOs } from "@/lib/bling-gravacao";
import { hojeManaus } from "@/lib/atendimento";
import { CONTATO_TESTE, MARCA, PRODUTOS, type Lida, type Transicao } from "@/lib/teste-gravacao";

export const pausa = () => new Promise((r) => setTimeout(r, 400));
export const ler = async (id: number): Promise<Lida> => {
  await pausa();
  const d = (await blingGet<{ data?: Lida }>(`/ordens/servico/${id}`)).data;
  if (!d) throw new Error("O Bling não devolveu a OS.");
  return d;
};
/** Trava: qualquer OS que não seja a deste teste é recusada. */
export const daqui = (o: Lida, marca = MARCA) => Number(o.contato?.id) === CONTATO_TESTE && String(o.observacoesInternas ?? "").includes(marca);

export async function procurar(marca = MARCA): Promise<{ id: number; os: Lida } | null> {
  const hoje = hojeManaus();
  const l = (await blingGet<{ data?: { id: number; contato?: { id?: number } }[] }>("/ordens/servico", { idContato: CONTATO_TESTE, dataInicial: hoje, dataFinal: hoje, limite: 100, pagina: 1 })).data ?? [];
  for (const o of l.filter((x) => Number(x.contato?.id) === CONTATO_TESTE).slice(0, 10)) {
    const os = await ler(o.id);
    if (daqui(os, marca)) return { id: o.id, os };
  }
  return null;
}

export async function saldos() {
  await pausa();
  const r = await blingGet<{ data?: { produto?: { id: number }; saldoFisicoTotal?: number; saldoVirtualTotal?: number }[] }>("/estoques/saldos", { "idsProdutos[]": PRODUTOS.map((p) => String(p.id)) });
  return PRODUTOS.map((p) => { const s = (r.data ?? []).find((x) => Number(x.produto?.id) === p.id); return { codigo: p.codigo, fisico: s?.saldoFisicoTotal ?? null, virtual: s?.saldoVirtualTotal ?? null }; });
}

export async function rota() {
  const sits = await situacoesOs();
  const mods = (await blingGet<{ data?: { id: number; nome: string }[] }>("/situacoes/modulos")).data ?? [];
  const mod = mods.find((m) => /ordens?\s*de\s*servi|ordemservico/i.test(m.nome));
  if (!mod) throw new Error("Não achei o módulo de OS.");
  await pausa();
  const ts = (await blingGet<{ data?: Transicao[] }>(`/situacoes/modulos/${mod.id}/transicoes`)).data ?? [];
  const id = (nome: string) => { const s = sits.find((x) => x.nome.trim().toLowerCase() === nome.toLowerCase()); if (!s) throw new Error(`Não achei a situação ${nome}.`); return s.id; };
  return { ts, id, nome: (n: number) => sits.find((s) => s.id === n)?.nome ?? String(n) };
}

export const resumo = (o: Lida) => ({ numero: o.numero, situacao: o.situacao, total: o.total, totalPecas: o.totalPecas, totalServicos: o.totalServicos, desconto: o.desconto, pecas: o.pecas, servicos: o.servicos, laudoLetras: String(o.observacoesServico ?? "").length });
