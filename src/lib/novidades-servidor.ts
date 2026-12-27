import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { primeiraLinha } from "@/lib/padronizacao";
import { escreverNovidades, eventoDaSituacao, motivoChegada, type Evento, type Novidade } from "@/lib/chegadas";
import { textoSaida, type Quadro } from "@/lib/oficina";
import { avisarEquipe, quadroDaOficina, registrar, type Oficina } from "@/lib/oficina-servidor";

// "O que mudou" na programação (gestor, 26/12/2026): lê o histórico de situações e o livro de mudanças das OS, que o
// banco já grava a cada leitura do Bling. O que o próprio sistema mudou não é novidade.

/** Quem nunca tocou em "Entendi" vê o último dia; ninguém vê mais que 3 dias. */
const PADRAO_H = 24, MAXIMO_H = 72;

export type OQueMudou = { lista: Novidade[]; lidaEm: string | null; /** Hora do servidor, para a tela não depender do relógio do aparelho. */ hoje: string };

export async function lerNovidades(of: Oficina, q: Quadro, usuarioId: string): Promise<OQueMudou> {
  const admin = clienteAdmin(), agora = Date.now(), iso = (h: number) => new Date(agora - h * 3600_000).toISOString();
  const hoje = new Date().toISOString();
  try {
    const [visto, rapida, grande] = await Promise.all([
      admin.from("programacao_visto").select("visto_em").eq("usuario_id", usuarioId).maybeSingle(),
      admin.from("leitura_rapida").select("ultima_ok_em").eq("id", 1).maybeSingle(),
      admin.from("atualizacao_os_bling").select("ultima_ok_em").eq("id", 1).maybeSingle(),
    ]);
    const lidaEm = [rapida.data?.ultima_ok_em, grande.data?.ultima_ok_em].filter(Boolean).map(String).sort().at(-1) ?? null;
    const desde = visto.data?.visto_em ? [new Date(visto.data.visto_em as string).toISOString(), iso(MAXIMO_H)].sort().at(-1)! : iso(PADRAO_H);
    const [sit, mud] = await Promise.all([
      admin.from("os_bling_situacoes").select("bling_id, situacao_anterior_nome, situacao_nome, visto_em, origem").is("escrita_id", null).neq("origem", "inicio_registro").gt("visto_em", desde).order("visto_em", { ascending: false }).limit(500),
      admin.from("os_bling_mudancas").select("bling_id, campo, antes, depois, visto_em").eq("origem", "bling").in("campo", ["data_prevista", "pecas"]).gt("visto_em", desde).order("visto_em", { ascending: false }).limit(500),
    ]);
    if (sit.error || mud.error) return { lista: [], lidaEm, hoje };
    const naFila = new Set(of.entrada.os.map((o) => o.id));
    const eventos: Evento[] = [
      ...sit.data.flatMap((s): Evento[] => { const tipo = eventoDaSituacao(s.situacao_anterior_nome as string, s.situacao_nome as string); return tipo ? [{ id: Number(s.bling_id), tipo, em: String(s.visto_em), antes: s.situacao_anterior_nome as string, depois: s.situacao_nome as string }] : []; }),
      ...mud.data.filter((m) => naFila.has(Number(m.bling_id))).map((m): Evento => ({ id: Number(m.bling_id), tipo: m.campo === "pecas" ? "pecas" : "data", em: String(m.visto_em), antes: m.antes as string | null, depois: m.depois as string | null })),
    ];
    const ids = [...new Set(eventos.map((e) => e.id))].slice(0, 150);
    if (!ids.length) return { lista: [], lidaEm, hoje };
    const [os, vend] = await Promise.all([
      admin.from("os_bling").select("bling_id, numero, equipamento, vendedor:bruto->vendedor->id").in("bling_id", ids),
      admin.from("vendedores_bling").select("codigo, nome"),
    ]);
    const nome = new Map((vend.data ?? []).map((v) => [Number(v.codigo), String(v.nome).trim().split(" ")[0]])), daFila = new Map(of.entrada.os.map((o) => [o.id, o]));
    const info = new Map(((os.data ?? []) as unknown as { bling_id: number; numero: string; equipamento: string | null; vendedor: number | string | null }[])
      .map((o) => [Number(o.bling_id), { n: String(o.numero), maq: primeiraLinha(o.equipamento) || "máquina sem nome", cli: daFila.get(Number(o.bling_id))?.cli ?? "", quem: nome.get(Number(o.vendedor ?? 0)) ?? "" }]));
    return { lista: escreverNovidades(eventos, q, of.chegadas, info).slice(0, 40), lidaEm, hoje };
  } catch (e) {
    console.error("programacao novidades", e instanceof Error ? e.message : e);
    return { lista: [], lidaEm: null, hoje };
  }
}

/** Depois da leitura do Bling: a chegada que faria um cliente esperar vai ao gestor na hora, uma vez por data. */
export async function avisarChegadas(): Promise<number> {
  try {
    const { of } = await quadroDaOficina();
    if (of.semSql || of.erro) return 0;
    const admin = clienteAdmin();
    let n = 0;
    for (const [id, c] of of.chegadas) {
      const o = of.entrada.os.find((x) => x.id === id)!, chave = `chegada:${id}:${o.saida}`;
      const { data: minha } = await admin.from("oficina_sugestoes").upsert({ chave, avisada_em: new Date().toISOString() }, { onConflict: "chave", ignoreDuplicates: true }).select("chave");
      if (!minha?.length) continue; // já avisado
      const quem = await avisarEquipe("gestores", `${o.mudou?.tipo === "data" ? "A data mudou" : "Venda nova"}: OS ${o.n}, ${o.maq}, ${o.cli}, ${textoSaida(o, of.entrada.agora).replace("sai ", "para ")}. ${motivoChegada(c, of.entrada.agora)} As outras OS ficaram como estavam. Decida no Painel de OS do PCP.`, { os: o.n, id, tela: "/pcp" });
      if (!quem.length) { await admin.from("oficina_sugestoes").delete().eq("chave", chave); continue; }
      await registrar(admin, "BSH Flow", `Prazo não cabe, avisado: ${quem.join(", ")}`, { id });
      n++;
    }
    return n;
  } catch (e) {
    console.error("programacao chegadas", e instanceof Error ? e.message : e);
    return 0;
  }
}
