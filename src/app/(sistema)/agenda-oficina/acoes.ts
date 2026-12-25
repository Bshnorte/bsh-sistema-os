"use server";

import { revalidatePath } from "next/cache";
import { usuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { relerUmaOs } from "@/lib/bling-situacoes";
import { linhaLiberado, linhaTaxaPaga } from "@/lib/painel";
import { dataValendo, escreveObs } from "@/lib/oficina";
import { opcoesDeBusca, type OpcaoDia } from "@/lib/oficina-setor";
import { quadroDaOficina, registrar } from "@/lib/oficina-servidor";
import { gravarObs } from "@/lib/revisao-ia-servidor";

// Data da remontagem (gestor, 25/12/2026): o cliente confirma e paga a taxa, e só então a data é posta. O
// vendedor ainda pode liberar sem pagamento, mas sempre com uma data. Taxa em dinheiro: só gestor ou vendedor marca.

export type ParaColocar = { n: string; maq: string; taxaOk: boolean; dias: OpcaoDia[]; atual: string | null };
export type Taxa = "pix" | "dinheiro" | "liberar";

async function acharRemontagem(id: number) {
  const { of, q } = await quadroDaOficina();
  if (of.semSql || of.erro) return { erro: of.erro ?? "Falta rodar o SQL da Oficina no Supabase." };
  const o = of.entrada.os.find((x) => x.id === id);
  if (!o || o.st !== "remontar") return { erro: "Esta OS não está mais em Montar equipamento. Releia do Bling." };
  return { of, q, o };
}

export async function abrirData(id: number): Promise<{ erro?: string; dados?: ParaColocar }> {
  const eu = await usuarioAtual();
  if (eu.perfil === "pcp") return { erro: "Só o vendedor ou o gestor coloca a data da remontagem." };
  const a = await acharRemontagem(id);
  if ("erro" in a) return { erro: a.erro };
  return { dados: { n: a.o.n, maq: a.o.maq, taxaOk: a.o.taxaOk, dias: opcoesDeBusca(a.q, a.o), atual: dataValendo(a.o.saida, a.q.x.agora) ? a.o.saida!.slice(0, 10) : null } };
}

export type RData = { erro?: string; ok?: string; copiar?: { data: string; linha: string | null } };
/** Só escreve no Bling com parametros_loja.oficina.bling_obs = ["remontar"], depois do teste controlado; até lá devolve o que escrever à mão. */
export async function colocarData(id: number, m: { confirmou: boolean; taxa: Taxa | null; dia: string }): Promise<RData> {
  const eu = await usuarioAtual();
  if (eu.perfil === "pcp") return { erro: "Só o vendedor ou o gestor coloca a data da remontagem." };
  try {
    const a = await acharRemontagem(id);
    if ("erro" in a) return { erro: a.erro };
    const { of, q, o } = a;
    if (!m.confirmou) return { erro: "Falta o cliente confirmar que vem buscar." };
    if (!o.taxaOk && !["pix", "dinheiro", "liberar"].includes(String(m.taxa))) return { erro: "Falta marcar a taxa." };
    const dia = opcoesDeBusca(q, o).find((d) => d.iso === m.dia);
    if (!dia) return { erro: "Escolha o dia em que o cliente busca. Sem data a máquina não é liberada." };
    if (dia.cheio) return { erro: `A remontagem de ${dia.remonta.toLowerCase()} está cheia. Escolha outro dia.` };
    const quando = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Manaus" });
    const linha = o.taxaOk ? null : m.taxa === "liberar" ? linhaLiberado(eu.nome, quando, true) : linhaTaxaPaga(m.taxa === "pix" ? "pix" : "dinheiro", eu.nome, quando);
    if (!escreveObs(of.entrada.regras, "remontar", o.n)) return { copiar: { data: m.dia.split("-").reverse().join("/"), linha } };
    const falha = await gravarObs(id, (t) => (!linha || t.includes(linha) ? t : t.trim() ? `${t.replace(/\s+$/, "")}\n${linha}` : linha), linha ?? "", m.dia);
    if (falha) return { erro: `Não tive a confirmação do Bling (${falha}). Confira a data prevista e as observações internas da OS.` };
    await relerUmaOs(id).catch(() => false);
    await registrar(clienteAdmin(), eu.nome.trim().split(" ")[0], `Cliente confirmou, busca em ${m.dia.split("-").reverse().join("/")}. ${linha ?? "Taxa já registrada"}`, { id }).catch(() => {});
    revalidatePath("/agenda-oficina"); revalidatePath("/oficina", "layout"); revalidatePath("/pcp", "layout");
    return { ok: `OS ${o.n} entrou na remontagem de ${dia.remonta.toLowerCase()}.` };
  } catch (e) {
    console.error("data da remontagem", e instanceof Error ? e.message : e);
    return { erro: "Não consegui salvar agora. Tente de novo." };
  }
}
