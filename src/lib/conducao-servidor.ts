import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { carregarLotes, regraDeCompra } from "@/lib/compras-servidor";
import {
  aCaminho, equipeHoje, ESPERA_RESPOSTA, listaDoDia, MANHA, MANHA_ATE, perguntas, proximaRodada, resumoPosicao, rodadaDe, RODADAS, tarefas, textoManha, ultimas,
  type Compras, type Passo, type Pergunta, type Tarefa,
} from "@/lib/conducao";
import { diaDe, diaIso, hora, minutoManaus, paraIso, util, type Quadro } from "@/lib/oficina";
import { avisarEquipe, quadroDaOficina, type Oficina } from "@/lib/oficina-servidor";

// O que o PCP faz agora, a posição e a lista da manhã (gestor, 26/12/2026). As contas estão em conducao.ts.

const DIAS_DE_RESPOSTA = 15;

/** null = falta rodar o SQL do passo 2: a tela segue como era. */
export async function lerPassos(): Promise<Passo[] | null> {
  const { data, error } = await clienteAdmin().from("pcp_passos").select("chave, resposta, previsto, texto, em, usuarios(nome)")
    .gte("em", new Date(Date.now() - DIAS_DE_RESPOSTA * 86400_000).toISOString()).order("em", { ascending: false }).limit(1000);
  if (error) return null;
  return data.map((p) => ({
    chave: p.chave as string, resposta: p.resposta as string, previsto: p.previsto ? minutoManaus(p.previsto as string) : null, texto: p.texto as string,
    em: minutoManaus(p.em as string), quem: ((p.usuarios as unknown as { nome?: string } | null)?.nome ?? "").trim().split(" ")[0],
  }));
}
export const lerCompras = async (of: Oficina): Promise<Compras> => ({ lotes: await carregarLotes(), regra: regraDeCompra(of) });

/** Põe em cada peça comprada a hora em que ela deve chegar: é o que segura a previsão da montagem. */
export function porPrevisao(q: Quadro, c: Compras, passos: Passo[]): void {
  const os = new Map(q.x.os.map((o) => [o.id, o]));
  for (const via of aCaminho(c, ultimas(passos))) for (const i of via.itens) { const p = i.os == null ? undefined : os.get(i.os)?.pecas.find((y) => y.chave === i.chave); if (p) p.previsto = via.previsto; }
}

export type Conducao = {
  tarefas: Tarefa[]; perguntas: Pergunta[]; rodada: string | null; proxima: string; semResposta: boolean;
  respostas: { texto: string; hora: string }[]; resumo: [string, number][];
  /** A lista da chegada, até o PCP tocar em "Começar". */
  manha: { lista: ReturnType<typeof listaDoDia>; equipe: string[] } | null;
};

/** Perguntas da chegada: o que ainda está em aberto de ontem. */
const deOntem = (q: Quadro, c: Compras, passos: Passo[]) => perguntas(q, c, passos, diaDe(q.x.agora) * 1440);

export async function lerConducao(of: Oficina, q: Quadro): Promise<Conducao | null> {
  try {
    const [passos, c] = await Promise.all([lerPassos(), lerCompras(of)]);
    if (!passos) return null;
    porPrevisao(q, c, passos);
    const { agora, cal } = q.x, hoje = diaDe(agora), m = agora - hoje * 1440, r = rodadaDe(agora, cal), p = r == null ? [] : perguntas(q, c, passos, r), todas = tarefas(q, c, passos, new Set(of.avisadas));
    // A entrega que já está na posição não aparece duas vezes.
    const t = todas.filter((x) => !p.some((y) => y.tipo === "via" && x.chave === `receber${y.chave.slice(3)}`));
    const visto = passos.some((x) => x.chave === "manha" && diaDe(x.em) === hoje);
    return {
      tarefas: t, perguntas: p, rodada: r == null ? null : hora(r), proxima: proximaRodada(agora), semResposta: r != null && p.length > 0 && agora - r >= ESPERA_RESPOSTA, resumo: resumoPosicao(q),
      respostas: passos.filter((x) => x.texto && x.resposta !== "depois" && diaDe(x.em) === hoje).slice(0, 12).map((x) => ({ texto: x.texto, hora: hora(x.em) })),
      manha: !visto && util(hoje, cal) && m < RODADAS[0] ? { lista: listaDoDia(t, deOntem(q, c, passos), q), equipe: equipeHoje(q) } : null,
    };
  } catch (e) {
    console.error("pcp conducao", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Só quem gravar a chave manda. */
async function minha(chave: string): Promise<boolean> {
  const { data } = await clienteAdmin().from("oficina_sugestoes").upsert({ chave, avisada_em: new Date().toISOString() }, { onConflict: "chave", ignoreDuplicates: true }).select("chave");
  return Boolean(data?.length);
}
const soltar = async (chave: string) => { await clienteAdmin().from("oficina_sugestoes").delete().eq("chave", chave); };

/** Que recado sai neste minuto? A conta grande só roda quando há um a mandar. */
function daHora(agora: number): { tipo: "manha" | "pede" | "cobra"; chave: string } | null {
  const hoje = diaDe(agora), m = agora - hoje * 1440, dia = diaIso(hoje);
  if (m >= MANHA && m < MANHA_ATE) return { tipo: "manha", chave: `manha:${dia}` };
  const r = RODADAS.filter((x) => x <= m).at(-1);
  if (r == null || m >= 1080) return null;
  return m - r < 30 ? { tipo: "pede", chave: `posicao:${dia}:${r}` } : m - r >= ESPERA_RESPOSTA ? { tipo: "cobra", chave: `posicao-cobra:${dia}:${r}` } : null;
}

/** Depois de cada leitura do Bling: manda a lista das 7h30, pede a posição e avisa o gestor do que ficou sem resposta. */
export async function rodadaDaConducao(): Promise<string | null> {
  const x = daHora(minutoManaus(new Date()));
  if (!x) return null;
  try {
    const admin = clienteAdmin(), { data: ja } = await admin.from("oficina_sugestoes").select("chave").eq("chave", x.chave).maybeSingle();
    if (ja) return null;
    const { of, q } = await quadroDaOficina();
    if (of.semSql || of.erro || !util(diaDe(q.x.agora), q.x.cal)) return null;
    const [passos, c] = await Promise.all([lerPassos(), lerCompras(of)]);
    if (!passos || !(await minha(x.chave))) return null;
    porPrevisao(q, c, passos);
    const hoje = diaDe(q.x.agora), r = rodadaDe(q.x.agora, q.x.cal);
    let foi: string[] | null = null;
    if (x.tipo === "manha") {
      const { data: pcp } = await admin.from("usuarios").select("nome").eq("ativo", true).eq("perfil", "pcp").limit(2);
      const nome = pcp?.length === 1 ? String(pcp[0].nome).trim().split(" ")[0] : "PCP";
      foi = await avisarEquipe("pcp", textoManha(nome, listaDoDia(tarefas(q, c, passos, new Set(of.avisadas)), deOntem(q, c, passos), q)), { tela: "/pcp" });
    } else if (r != null) {
      const p = perguntas(q, c, passos, r);
      if (!p.length) return null;
      const linhas = p.slice(0, 12).map((y) => `${y.titulo}: ${y.texto}`).join("\n");
      foi = x.tipo === "pede" ? await avisarEquipe("pcp", `Posição das ${hora(r)}, ${p.length === 1 ? "1 pergunta" : `${p.length} perguntas`}. Responda com um toque no Painel de OS.\n${linhas}`, { tela: "/pcp" })
        : await avisarEquipe("gestores", `Posição das ${hora(r)} sem resposta há 1 hora:\n${linhas}`, { tela: "/pcp" });
    }
    if (foi && !foi.length) { await soltar(x.chave); return null; }
    return `${x.tipo} ${diaIso(hoje)}`;
  } catch (e) {
    console.error("pcp rodada", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Guarda a resposta. `previsto` em minuto de Manaus. */
export async function gravarPasso(m: { chave: string; resposta: string; previsto?: number | null; texto?: string; por: string }): Promise<void> {
  const { error } = await clienteAdmin().from("pcp_passos").insert({ chave: m.chave.slice(0, 200), resposta: m.resposta, previsto: m.previsto == null ? null : paraIso(m.previsto), texto: (m.texto ?? "").slice(0, 300), em: new Date().toISOString(), por: m.por });
  if (error) throw new Error(error.message);
}
