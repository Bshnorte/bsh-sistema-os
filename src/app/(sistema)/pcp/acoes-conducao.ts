"use server";

import { revalidatePath } from "next/cache";
import { aCaminho, efeitoDaChegada, perguntas, tarefas, ultimas, type Pergunta, type Resposta } from "@/lib/conducao";
import { gravarPasso, lerCompras, lerPassos } from "@/lib/conducao-servidor";
import { diaDe, diaDoIso, lojaAbre, quando } from "@/lib/oficina";
import { avisarEquipe, quadroDaOficina } from "@/lib/oficina-servidor";
import { exigirOficina } from "@/lib/usuario";
import type { R } from "./acoes";

// Respostas da posição e fila de tarefas do PCP (gestor, 26/12/2026). Nada vai ao Bling nem ao fornecedor.

const DIZ: Partial<Record<Resposta, string>> = { agora: "vai terminar agora", esperando: "ainda esperando a resposta", semfalar: "não conseguiu falar", confirma: "entrega confirmada" };

async function ler() {
  const eu = await exigirOficina(), { of, q } = await quadroDaOficina();
  if (of.semSql || of.erro) return null;
  const [passos, c] = await Promise.all([lerPassos(), lerCompras(of)]);
  return passos ? { eu, of, q, passos, c } : null;
}
const FALHOU: R = { erro: "Não consegui salvar agora. Tente de novo." };

export async function responderPosicao(chave: string, resposta: Resposta, dia?: string): Promise<R> {
  try {
    const x = await ler();
    if (!x) return FALHOU;
    const { eu, q, passos, c } = x, { agora, cal } = q.x, hoje = diaDe(agora);
    // Vale o que está aberto agora, também na tela que ficou parada.
    const p: Pergunta | undefined = perguntas(q, c, passos, agora + 1).find((y) => y.chave === chave);
    if (!p || !p.opcoes.some(([o]) => o === resposta)) { revalidatePath("/pcp", "layout"); return { erro: "Esta pergunta já foi resolvida." }; }
    let previsto: number | null = null;
    if (resposta === "hoje") previsto = Math.max(agora + 30, hoje * 1440 + 900);
    if (resposta === "amanha") { let d = hoje + 1; while (!lojaAbre(d, cal)) d++; previsto = d * 1440 + 540; }
    if (resposta === "dia") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dia ?? "") || diaDoIso(dia!) <= hoje || diaDoIso(dia!) > hoje + 120) return { erro: "Escolha um dia depois de hoje." };
      if (!lojaAbre(diaDoIso(dia!), cal)) return { erro: "A loja não abre nesse dia. Escolha outro." };
      previsto = diaDoIso(dia!) * 1440 + 540;
    }
    // Abrir a tela não responde: a pergunta some quando o trabalho for feito lá.
    if (["terminei", "respondeu", "chegou"].includes(resposta)) return {};
    if (previsto == null) {
      const antes = resposta === "confirma" ? aCaminho(c, ultimas(passos)).find((y) => y.chave === chave)?.previsto ?? null : p.tipo === "via" ? ultimas(passos).get(chave)?.previsto ?? null : null;
      await gravarPasso({ chave, resposta, previsto: antes, texto: `${p.titulo}: ${DIZ[resposta]}`, por: eu.id });
      revalidatePath("/pcp", "layout");
      return { ok: resposta === "agora" ? "Certo." : `Anotado. Pergunto de novo se continuar em aberto.` };
    }
    const chega = quando(previsto, agora), itens = aCaminho(c, ultimas(passos)).find((y) => y.chave === chave)?.itens ?? [], ef = efeitoDaChegada(q, itens, previsto);
    await gravarPasso({ chave, resposta, previsto, texto: `${p.titulo}: chega ${chega}`, por: eu.id });
    if (ef.espera.length) await avisarEquipe("gestores", `${p.titulo}: nova previsão ${chega}. O cliente da ${ef.espera.map((o) => `OS ${o.n}`).join(", ")} vai esperar. Combine a data ou procure outro fornecedor.`, { os: ef.espera.length === 1 ? ef.espera[0].n : null, tela: "/pcp" });
    revalidatePath("/pcp", "layout");
    return { ok: `Anotado: chega ${chega}.${ef.espera.length ? ` O cliente da ${ef.espera.map((o) => o.n).join(", ")} vai esperar: o Marcus foi avisado.` : ef.atrasa.length ? ` A ${ef.atrasa.map((o) => o.n).join(", ")} fica sem folga.` : ""}` };
  } catch (e) {
    console.error("pcp posicao", e instanceof Error ? e.message : e);
    return FALHOU;
  }
}

export async function deixarParaDepois(chave: string): Promise<R> {
  try {
    const x = await ler();
    if (!x) return FALHOU;
    if (tarefas(x.q, x.c, x.passos, new Set(x.of.avisadas)).some((t) => t.chave === chave)) await gravarPasso({ chave, resposta: "depois", por: x.eu.id });
    revalidatePath("/pcp", "layout");
    return { ok: "Foi para o fim da fila de hoje." };
  } catch (e) {
    console.error("pcp depois", e instanceof Error ? e.message : e);
    return FALHOU;
  }
}

export async function comecarDia(): Promise<R> {
  try {
    const eu = await exigirOficina();
    if (eu.perfil === "pcp") await gravarPasso({ chave: "manha", resposta: "vista", por: eu.id });
    revalidatePath("/pcp", "layout");
    return {};
  } catch (e) {
    console.error("pcp manha", e instanceof Error ? e.message : e);
    return FALHOU;
  }
}
