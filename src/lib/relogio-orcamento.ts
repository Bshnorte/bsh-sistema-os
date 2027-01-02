import "server-only";
import { minutosComerciais } from "@/lib/horario-comercial";
import { ddmm, diaDe, hora } from "@/lib/oficina";
import type { clienteAdmin } from "@/lib/supabase/admin";

// Cronômetro do orçamento (gestor, 01/01/2027): cobre todo o trabalho da OS, da análise ao laudo. Cada trecho é uma
// linha de oficina_trabalhos; pausa é um trecho fechado sem resultado. É o mesmo registro que o PCP e a IA Gerencial leem.

type Admin = ReturnType<typeof clienteAdmin>;
export type Relogio = { segundos: number; /** Correndo desde quando. null = parado. */ desde: string | null; pessoa: string | null; inicio: string; pausas: { em: string; motivo: string }[]; /** Horário que estava programado quando começou, em minutos de Manaus. */ planejado: { s: number; e: number } | null };
export type LinhaRelogio = { bling_id: number; pessoa: string; inicio: string; fim: string | null; motivo: string | null; resultado: string | null; texto?: string | null };
/** O horário programado fica escrito no primeiro trecho, para comparar depois com o que aconteceu. */
export const textoPlanejado = (p: { s: number; e: number }) => `Planejado: ${ddmm(diaDe(p.s))}, ${hora(p.s)} às ${hora(p.e)} [${p.s}-${p.e}]`;
const lerPlanejado = (t: string | null | undefined) => { const m = /^Planejado: .*\[(\d+)-(\d+)\]$/.exec(t ?? ""); return m ? { s: Number(m[1]), e: Number(m[2]) } : null; };

const dia = (ms: number) => Math.floor((ms - 4 * 3600_000) / 86400_000);
/** Trecho esquecido ligado de um dia para o outro conta só as horas de loja aberta. */
export function segundosDoTrecho(inicio: string, fim: string): number {
  const a = Date.parse(inicio), b = Date.parse(fim);
  return Math.max(0, Math.round(dia(a) === dia(b) ? (b - a) / 1000 : minutosComerciais(a, b, new Set()) * 60));
}
export function somar(l: LinhaRelogio[]): Relogio | null {
  if (!l.length) return null;
  const o = [...l].sort((a, b) => a.inicio.localeCompare(b.inicio)), aberto = o.find((x) => !x.fim);
  return { segundos: o.reduce((s, x) => s + (x.fim ? segundosDoTrecho(x.inicio, x.fim) : 0), 0), desde: aberto?.inicio ?? null, pessoa: (aberto ?? o.at(-1)!).pessoa, inicio: o[0].inicio, pausas: o.filter((x) => x.fim && !x.resultado).map((x) => ({ em: x.fim!, motivo: x.motivo ?? "Pausa" })), planejado: lerPlanejado(o[0].texto) };
}
export async function lerRelogios(admin: Admin, ids: number[]): Promise<Map<number, Relogio>> {
  const m = new Map<number, LinhaRelogio[]>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await admin.from("oficina_trabalhos").select("bling_id, pessoa, inicio, fim, motivo, resultado, texto").eq("tipo", "o").in("bling_id", ids.slice(i, i + 150)).limit(1000);
    if (error) throw new Error(error.message);
    for (const x of data as LinhaRelogio[]) m.set(Number(x.bling_id), [...(m.get(Number(x.bling_id)) ?? []), x]);
  }
  return new Map([...m].map(([id, l]) => [id, somar(l)!]));
}

/** Fecha o trecho aberto da OS. Não mexe em situação nenhuma no Bling. */
export async function pausar(admin: Admin, id: number, motivo: string): Promise<boolean> {
  const { data, error } = await admin.from("oficina_trabalhos").update({ fim: new Date().toISOString(), motivo: (motivo ? `Pausa: ${motivo}` : "Pausa").slice(0, 200) }).eq("bling_id", id).eq("tipo", "o").is("fim", null).select("id");
  if (error) throw new Error(error.message);
  return data.length > 0;
}
/** O motivo é opcional e vem depois: o cronômetro já parou. Vale para a última pausa. */
export async function anotarMotivo(admin: Admin, id: number, pessoa: string, motivo: string): Promise<boolean> {
  const { data: u } = await admin.from("oficina_trabalhos").select("id, fim, resultado").eq("bling_id", id).eq("tipo", "o").eq("pessoa", pessoa).order("inicio", { ascending: false }).limit(1).maybeSingle();
  if (!u?.fim || u.resultado) return false;
  const { error } = await admin.from("oficina_trabalhos").update({ motivo: `Pausa: ${motivo}`.slice(0, 200) }).eq("id", u.id);
  if (error) throw new Error(error.message);
  return true;
}
/** O que esta pessoa estava fazendo fica pausado, com o trabalho guardado. Devolve a OS pausada. */
export async function pausarOutra(admin: Admin, pessoa: string, id: number): Promise<number | null> {
  const { data, error } = await admin.from("oficina_trabalhos").update({ fim: new Date().toISOString(), motivo: "Pausa: começou outra máquina" }).eq("pessoa", pessoa).neq("bling_id", id).is("fim", null).select("bling_id");
  if (error) throw new Error(error.message);
  return data.length ? Number(data[0].bling_id) : null;
}
/** Liga o cronômetro. "outra" = a OS está com outra pessoa; "sql" = falta a pessoa no cadastro. */
export async function ligar(admin: Admin, id: number, pessoa: string, por: string, planejado: { s: number; e: number } | null = null): Promise<"ok" | "outra" | "sql"> {
  const { data: ja } = await admin.from("oficina_trabalhos").select("pessoa, tipo").eq("bling_id", id).is("fim", null).maybeSingle();
  if (ja) return ja.pessoa === pessoa && ja.tipo === "o" ? "ok" : "outra";
  const { error } = await admin.from("oficina_trabalhos").insert({ bling_id: id, tipo: "o", pessoa, por, ...(planejado ? { texto: textoPlanejado(planejado) } : {}) });
  if (!error) return "ok";
  if (error.code === "23505") return "outra";
  if (error.code === "23503") return "sql";
  throw new Error(error.message);
}
