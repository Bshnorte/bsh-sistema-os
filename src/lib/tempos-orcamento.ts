import "server-only";
import { ddmm, demolidorGrande, diaDe, duracao, hora, type Plano, porteDaMaquina, tempoDe, type RegrasOficina } from "@/lib/oficina";
import { PESSOA_TESTE } from "@/lib/os-teste";
import { segundosDoTrecho, somar, type LinhaRelogio } from "@/lib/relogio-orcamento";
import { primeiraLinha } from "@/lib/padronizacao";
import { clienteAdmin } from "@/lib/supabase/admin";

// Tempo de cada orçamento técnico para o PCP e para a IA (gestor, 01/01/2027): os mesmos apontamentos do cronômetro,
// sem segunda programação. OS de teste ficam de fora.

export type TempoOrc = { id: number; n: string; maq: string; pessoa: string; estado: "fazendo" | "pausado" | "terminado"; min: number; previsto: number; comecou: string; terminou: string | null; pausas: string[]; pendencias: number; /** Horário programado quando começou, e a previsão de agora. */ planejado: string; previsao: string };
const quando = (m: number) => `${ddmm(diaDe(m))} ${hora(m)}`;
const DIAS = 7;
/** Começados e não finalizados, e os terminados nos últimos 7 dias. */
export async function temposDosOrcamentos(agora: number, regras: RegrasOficina, equipe: { id: string; nome: string }[], plano?: Plano): Promise<TempoOrc[]> {
  const admin = clienteAdmin(), desde = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { data, error } = await admin.from("oficina_trabalhos").select("bling_id, pessoa, inicio, fim, motivo, resultado, texto, os_bling(numero, equipamento, situacao_nome)").eq("tipo", "o").neq("pessoa", PESSOA_TESTE).gte("inicio", desde).order("inicio", { ascending: false }).limit(1000);
  if (error) throw new Error(error.message);
  type L = LinhaRelogio & { os_bling: { numero: string; equipamento: string | null; situacao_nome: string | null } | null };
  const por = new Map<number, L[]>(); for (const x of data as unknown as L[]) por.set(Number(x.bling_id), [...(por.get(Number(x.bling_id)) ?? []), x]);
  const ids = [...por.keys()], pend = new Map<number, number>();
  for (let i = 0; i < ids.length; i += 150) for (const o of (await admin.from("orcamentos_tecnicos").select("bling_id, pendencias").in("bling_id", ids.slice(i, i + 150))).data ?? []) pend.set(Number(o.bling_id), Number(o.pendencias ?? 0));
  const corte = new Date(Date.now() - DIAS * 86400_000).toISOString();
  return [...por].flatMap(([id, l]): TempoOrc[] => {
    const r = somar(l)!, os = l[0].os_bling, ultimo = [...l].sort((a, b) => a.inicio.localeCompare(b.inicio)).at(-1)!, acabou = !r.desde && Boolean(ultimo.resultado);
    // Parado sem cronômetro e a OS já andou no Bling: não é mais um orçamento em andamento.
    if (!os || (acabou && ultimo.fim! < corte) || (!acabou && !r.desde && !/^em aberto/i.test(os.situacao_nome ?? ""))) return [];
    const slot = plano?.os.get(id)?.o, maq = primeiraLinha(os.equipamento) || "Máquina sem nome", seg = r.segundos + (r.desde ? segundosDoTrecho(r.desde, new Date().toISOString()) : 0);
    return [{ id, n: os.numero, maq, pessoa: equipe.find((p) => p.id === r.pessoa)?.nome ?? r.pessoa ?? "", estado: r.desde ? "fazendo" : acabou ? "terminado" : "pausado", min: Math.round(seg / 60), previsto: tempoDe("o", { porte: porteDaMaquina(maq), demolidor: demolidorGrande(maq) }, regras), comecou: r.inicio, terminou: acabou ? ultimo.fim : null, pausas: r.pausas.map((p) => p.motivo.replace(/^Pausa(: )?/, "")), pendencias: pend.get(id) ?? 0, planejado: r.planejado ? `${quando(r.planejado.s)} às ${hora(r.planejado.e)}` : "", previsao: !acabou && slot ? quando(slot.e) : "" }];
  }).sort((a, b) => ["fazendo", "pausado", "terminado"].indexOf(a.estado) - ["fazendo", "pausado", "terminado"].indexOf(b.estado) || (b.terminou ?? b.comecou).localeCompare(a.terminou ?? a.comecou));
}
const dia = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
export const textoDoTempo = (t: TempoOrc): string => [`${duracao(t.min)} de trabalho, previsto ${duracao(t.previsto)}`, t.planejado ? `planejado para ${t.planejado}` : "", `começou ${dia(t.comecou)}`, t.terminou ? `terminou ${dia(t.terminou)}` : "", t.previsao ? `deve terminar ${t.previsao}` : "", t.pausas.length ? `${t.pausas.length} ${t.pausas.length === 1 ? "pausa" : "pausas"}${t.pausas.some(Boolean) ? ` (${[...new Set(t.pausas.filter(Boolean))].join(", ").toLowerCase()})` : ""}` : "", t.pendencias ? `${t.pendencias} ${t.pendencias === 1 ? "pendência" : "pendências"} para o consultor` : ""].filter(Boolean).join(", ");
export const NOME_ESTADO = { fazendo: "fazendo agora", pausado: "em pausa", terminado: "terminado" } as const;
/** Uma linha por orçamento, para a IA do PCP. */
export const temposParaIA = (l: TempoOrc[]): string[] => l.slice(0, 60).map((t) => `OS ${t.n}: ${t.pessoa}, ${NOME_ESTADO[t.estado]}, ${textoDoTempo(t)}`);
