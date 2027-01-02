import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { avisarEquipe, quadroDaOficina, registrar } from "@/lib/oficina-servidor";
import { chaveAviso, clienteVem, diaDe, quando, textoSaida, type Os } from "@/lib/oficina";
import { ficaPronta } from "@/lib/programacao";
import { emRisco } from "@/lib/risco";

// Compromissos em risco (gestor, 01/01/2027, item 7): o consultor e o PCP sabem sozinhos, uma vez por OS e data. O risco
// precisa durar 15 minutos: a agenda se ajusta o dia todo, e um susto de um minuto não vira recado.

const ESPERA_MS = 15 * 60_000, POR_RECADO = 8;
export async function rodadaDoRisco(): Promise<void> {
  try {
    const { of, q } = await quadroDaOficina();
    if (of.semSql || of.erro) return;
    const admin = clienteAdmin(), { agora } = q.x, l = emRisco(q, new Set([...of.avisadas, ...of.chegadas.keys()])), chave = (o: Os) => `risco:${o.id}:${o.saida}`;
    const { data: vistas, error } = await admin.from("oficina_sugestoes").select("chave, vista_em").like("chave", "risco:%").is("avisada_em", null);
    if (error) return;
    const agoraEm = new Map((vistas ?? []).map((v) => [String(v.chave), Date.parse(String(v.vista_em))])), atuais = new Set(l.map(chave));
    const passou = [...agoraEm.keys()].filter((k) => !atuais.has(k));
    if (passou.length) await admin.from("oficina_sugestoes").delete().in("chave", passou).is("avisada_em", null);
    const novas = l.filter((o) => !agoraEm.has(chave(o)));
    if (novas.length) await admin.from("oficina_sugestoes").upsert(novas.map((o) => ({ chave: chave(o) })), { onConflict: "chave", ignoreDuplicates: true });
    const firmes = l.filter((o) => { const t = agoraEm.get(chave(o)); return t != null && Date.now() - t >= ESPERA_MS; });
    if (!firmes.length) return;
    const { data: vend } = await admin.from("os_bling").select("bling_id, vendedor:bruto->vendedor->id").in("bling_id", firmes.map((o) => o.id));
    const deQuem = new Map(((vend ?? []) as unknown as { bling_id: number; vendedor: unknown }[]).map((v) => [Number(v.bling_id), String(v.vendedor ?? "")])), grupos = new Map<string, Os[]>();
    for (const o of firmes) { const k = deQuem.get(o.id) ?? ""; grupos.set(k, [...(grupos.get(k) ?? []), o]); }
    const linha = (o: Os) => { const f = ficaPronta(o, q), vem = clienteVem(o, diaDe(agora)), perto = f && vem != null && f.t <= vem ? ", menos de 2 h antes de o cliente poder vir" : ""; return `OS ${o.n}, ${o.maq}, ${o.cli}: ${textoSaida(o, agora)}, ${f ? `fica pronta ${quando(f.t, agora)}${perto}` : "sem previsão"}.`; }, ditas: string[] = [];
    for (const g of grupos.values()) for (let i = 0; i < g.length; i += POR_RECADO) {
      // Quem roda junto não repete: só segue quem conseguiu marcar.
      const { data: meus } = await admin.from("oficina_sugestoes").update({ avisada_em: new Date().toISOString() }).in("chave", g.slice(i, i + POR_RECADO).map(chave)).is("avisada_em", null).select("chave");
      const m = new Set((meus ?? []).map((x) => String(x.chave))), parte = g.slice(i, i + POR_RECADO).filter((o) => m.has(chave(o)));
      if (!parte.length) continue;
      const quem = await avisarEquipe("consultor", `Data combinada em risco. ${parte.map(linha).join(" ")} Combine nova data com o cliente e mude no Bling.`, { os: parte.length === 1 ? parte[0].n : null, id: parte[0].id });
      if (!quem.length) { await admin.from("oficina_sugestoes").update({ avisada_em: null }).in("chave", [...m]); continue; }
      // A mesma chave do botão "Avisar o consultor": a tela não sugere avisar de novo.
      await admin.from("oficina_sugestoes").upsert(parte.map((o) => ({ chave: chaveAviso(o.id, o.saida), avisada_em: new Date().toISOString() })), { onConflict: "chave" });
      for (const o of parte) await registrar(admin, "BSH Flow", `Data em risco, avisado: ${quem.join(", ")}`, { id: o.id });
      ditas.push(...parte.map((o) => o.n));
    }
    if (ditas.length) await avisarEquipe("pcp", `Data combinada em risco: OS ${ditas.join(", ")}. O consultor já foi avisado. Veja em Programação, Cliente vai esperar.`, { tela: "/pcp/programacao" });
  } catch (e) { console.error("oficina risco", e instanceof Error ? e.message : e); }
}
