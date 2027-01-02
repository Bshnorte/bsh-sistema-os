import "server-only";
import { relerSeAntiga, SITUACOES_FINAIS } from "@/lib/bling-situacoes";
import { roboId } from "@/lib/chavinha-aviso";
import { DIAS_DA_RETIRADA, horaDeUrgencia, textoDaUrgencia, URGENCIA_MIN } from "@/lib/retirada";
import { clienteAdmin } from "@/lib/supabase/admin";

// Retirada parada há mais de 2 horas de loja aberta (gestor, 02/01/2027, fase 3): a Chavinha avisa uma vez quem pediu e
// os gestores, e encerra o aviso quando a retirada acaba. Roda depois da leitura do Bling, com o navegador fechado ou
// não. Nada vai ao cliente nem ao Bling. Precisa do SQL 20270116010000.
type Admin = ReturnType<typeof clienteAdmin>;
type Linha = { id: string; lote: string | null; bling_id: number; numero: string; cliente: string; maquina: string; atendente: string; pedida_por: string; pedida_em: string };
const COLUNAS = "id, lote, bling_id, numero, cliente, maquina, atendente, pedida_por, pedida_em";

/** Quais destas OS já estão encerradas no Bling, pela nossa cópia. */
export async function encerradasNoBling(admin: Admin, ids: number[]): Promise<Set<number>> {
  const fim = new Set<number>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin.from("os_bling").select("bling_id").in("bling_id", ids.slice(i, i + 200)).in("situacao_id", SITUACOES_FINAIS);
    if (error) throw new Error(error.message);
    for (const o of data ?? []) fim.add(Number(o.bling_id));
  }
  return fim;
}

/** Encerra na Chavinha os avisos de retiradas canceladas ou de OS já encerradas no Bling. Mensagem de lote só fecha com todas resolvidas. */
export async function encerrarAvisosDaRetirada(admin: Admin = clienteAdmin()): Promise<void> {
  const { data, error } = await admin.from("retiradas").select("id, bling_id, cancelada_em, urgencia_avisos").not("urgencia_avisos", "is", null).limit(500);
  if (error) throw new Error(error.message);
  const l = (data ?? []) as { id: string; bling_id: number; cancelada_em: string | null; urgencia_avisos: string[] }[];
  if (!l.length) return;
  const fim = await encerradasNoBling(admin, l.map((r) => Number(r.bling_id)));
  const acabou = (r: (typeof l)[number]) => r.cancelada_em != null || fim.has(Number(r.bling_id));
  const abertos = new Set(l.filter((r) => !acabou(r)).flatMap((r) => r.urgencia_avisos));
  const prontas = l.filter((r) => acabou(r) && !r.urgencia_avisos.some((m) => abertos.has(m)));
  if (!prontas.length) return;
  const { error: e } = await admin.rpc("chavinha_encerrar_sistema", { p_robo: await roboId(admin), p_ids: [...new Set(prontas.flatMap((r) => r.urgencia_avisos))] });
  if (e) throw new Error(e.message);
  const { error: e2 } = await admin.from("retiradas").update({ urgencia_avisos: null }).in("id", prontas.map((r) => r.id));
  if (e2) throw new Error(e2.message);
}

/** Devolve quantos avisos novos saíram (um por atendimento, não por pessoa). Nunca lança erro. */
export async function rodadaDasRetiradas(agora = Date.now()): Promise<number> {
  let avisos = 0;
  try {
    const admin = clienteAdmin();
    await encerrarAvisosDaRetirada(admin);
    const { data, error } = await admin.from("retiradas").select(COLUNAS).is("cancelada_em", null).is("urgencia_em", null)
      .gte("pedida_em", new Date(agora - DIAS_DA_RETIRADA * 86400000).toISOString()).lte("pedida_em", new Date(agora - URGENCIA_MIN * 60000).toISOString()).limit(200);
    if (error) throw new Error(error.message);
    if (!data?.length) return 0;
    const { data: p, error: ep } = await admin.from("parametros_loja").select("valor").eq("chave", "feriados").maybeSingle();
    if (ep) throw new Error(ep.message);
    const feriados = new Set(Array.isArray(p?.valor) ? (p.valor as unknown[]).map(String) : []);
    let l = (data as unknown as Linha[]).filter((r) => horaDeUrgencia(r.pedida_em, agora, feriados));
    if (!l.length) return 0;
    // A OS pode ter acabado de ser finalizada no Bling: confere antes de incomodar alguém.
    let fim = await encerradasNoBling(admin, l.map((r) => Number(r.bling_id)));
    l = l.filter((r) => !fim.has(Number(r.bling_id))).slice(0, 20);
    if (!l.length) return 0;
    for (const r of l) await relerSeAntiga(Number(r.bling_id));
    fim = await encerradasNoBling(admin, l.map((r) => Number(r.bling_id)));
    const grupos = new Map<string, Linha[]>();
    for (const r of l) if (!fim.has(Number(r.bling_id))) grupos.set(r.lote ?? r.id, [...(grupos.get(r.lote ?? r.id) ?? []), r]);
    if (!grupos.size) return 0;

    const { data: us, error: eu } = await admin.from("usuarios").select("id, perfil").eq("ativo", true);
    if (eu) throw new Error(eu.message);
    const robo = await roboId(admin);
    for (const g of grupos.values()) {
      const para = (us ?? []).filter((u) => u.perfil === "gestor" || u.id === g[0].pedida_por).map((u) => String(u.id));
      if (!para.length) continue;
      // Quem marcou primeiro é quem avisa: duas rodadas juntas não mandam dois avisos.
      const { data: minhas, error: em } = await admin.from("retiradas").update({ urgencia_em: new Date(agora).toISOString() }).in("id", g.map((r) => r.id)).is("urgencia_em", null).is("cancelada_em", null).select("id");
      if (em) throw new Error(em.message);
      const ids = (minhas ?? []).map((r) => String(r.id)), meus = g.filter((r) => ids.includes(r.id));
      if (!meus.length) continue;
      const enviados: string[] = [];
      for (const u of para) {
        const { data: id, error: e } = await admin.rpc("chavinha_aviso_sistema", {
          p_robo: robo, p_para: u, p_texto: textoDaUrgencia(meus, agora), p_nivel: "urgente", p_os: meus[0].numero, p_tela: `/painel?q=${meus[0].numero}`,
        });
        if (e) console.error("[retirada] urgência:", e.message); else enviados.push(String(id));
      }
      // Ninguém recebeu: solta para tentar na próxima rodada.
      const { error: eg } = await admin.from("retiradas").update(enviados.length ? { urgencia_avisos: enviados } : { urgencia_em: null }).in("id", ids);
      if (eg) console.error("[retirada] urgência, gravar:", eg.message);
      if (enviados.length) avisos++;
    }
  } catch (e) { console.error("[retirada] urgência:", e instanceof Error ? e.message : e); }
  return avisos;
}
