"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { registrar } from "@/lib/oficina-servidor";
import { perguntarIA } from "@/lib/ia-porta";
import { semDadosPessoais } from "@/lib/ia-precos";
import { INSTRUCOES_LAUDO, lerRespostaLaudo, textoDoLaudo, type ConteudoOrc, type PerguntaLaudo } from "@/lib/orcamento-tecnico";
import { abrirOrc, AvisoOrc, concluirOrc, lerConfigOrc, lerOrc, ligadoPara, processarFila, reabrirOrc, salvarOrc, type Orc } from "@/lib/orcamento-tecnico-servidor";
import { buscarPecas, pecasPorCodigo, type PecaAchada } from "@/lib/pecas-base";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirOficina, type UsuarioAtual } from "@/lib/usuario";

// Orçamento do técnico dentro da Oficina (gestor, 01/01/2027). Só gestor e PCP, como o resto da Oficina. Só consulta
// estoque: nada é reservado, baixado nem comprado. A gravação no Bling vai pela fila, depois de responder a tela.

export type Falha = { erro: string; tipo?: AvisoOrc["tipo"] };
const ID = (id: number) => Number.isSafeInteger(id) && id > 0;
const ABA = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

async function agir<T extends object>(fn: (eu: UsuarioAtual) => Promise<T>): Promise<T | Falha> {
  const eu = await exigirOficina();
  try { return await fn(eu); } catch (e) {
    if (e instanceof AvisoOrc) return { erro: e.message, tipo: e.tipo };
    console.error("orçamento técnico", e instanceof Error ? e.message : e);
    return { erro: "Não consegui falar com o sistema agora. O que você fez está guardado neste computador." };
  }
}
/** Quem está na bancada, e não só o login do computador da oficina. */
async function quem(eu: UsuarioAtual, pessoa: string) {
  const { data } = await clienteAdmin().from("oficina_equipe").select("nome").eq("id", pessoa).maybeSingle();
  return { id: eu.id, nome: String(data?.nome ?? eu.nome), gestor: eu.perfil === "gestor" };
}
const conferir = (id: number, aba: string) => { if (!ID(id) || !ABA(aba)) throw new AvisoOrc("Pedido inválido. Atualize a tela."); };
/** O que vem da tela é refeito campo a campo. */
function limpar(c: ConteudoOrc): ConteudoOrc {
  const t = (v: unknown, n: number) => String(v ?? "").slice(0, n), num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    pecas: (Array.isArray(c.pecas) ? c.pecas : []).slice(0, 150).map((p) => ({
      uid: t(p.uid, 60), produtoId: p.produtoId == null ? null : num(p.produtoId), codigo: t(p.codigo, 60).trim(), nome: t(p.nome, 200).trim(), qtd: num(p.qtd), lista: p.lista == null ? null : num(p.lista),
      ...(p.desc ? { desc: num(p.desc) } : {}), ...(p.precoDoConsultor ? { precoDoConsultor: true } : {}), ...(p.posicao ? { posicao: t(p.posicao, 30) } : {}), ...(p.desenho ? { desenho: t(p.desenho, 60) } : {}),
    })),
    servicos: c.servicos, desconto: c.desconto, laudo: t(c.laudo, 6000), laudoOrigem: c.laudoOrigem === "ia" ? "ia" : "manual",
    respostas: (Array.isArray(c.respostas) ? c.respostas : []).slice(0, 20).map((r) => ({ pergunta: t(r.pergunta, 200), resposta: t(r.resposta, 300) })), observacao: t(c.observacao, 2000), local: t(c.local, 20),
  };
}

export async function abrirOrcamento(id: number, aba: string, pessoa: string, forcar = false): Promise<{ orc: Orc; maquina: string; problema: string; numero: string } | Falha> {
  return agir(async (eu) => {
    conferir(id, aba);
    if ((await clienteAdmin().rpc("oficina_congelada", { p_os: id })).data === true) throw new AvisoOrc("Esta OS está congelada no PCP. Não comece o orçamento.");
    const orc = await abrirOrc(id, aba, await quem(eu, pessoa), forcar), admin = clienteAdmin();
    const [os, local] = await Promise.all([admin.from("os_bling").select("numero, equipamento, problema").eq("bling_id", id).maybeSingle(), admin.from("os_localizacoes").select("local").eq("bling_id", id).is("saiu_em", null).maybeSingle()]);
    if (!orc.conteudo.local && local.data) orc.conteudo.local = String(local.data.local);
    return { orc, numero: orc.numero, maquina: String(os.data?.equipamento ?? "").split("\n")[0], problema: String(os.data?.problema ?? "").trim() };
  });
}
export async function salvarOrcamento(id: number, aba: string, revisao: number, conteudo: ConteudoOrc): Promise<{ revisao: number } | Falha> {
  return agir(async () => { conferir(id, aba); return { revisao: await salvarOrc(id, aba, revisao, limpar(conteudo)) }; });
}
export async function concluirOrcamento(id: number, aba: string, revisao: number, conteudo: ConteudoOrc, pessoa: string): Promise<{ ok: string } | Falha> {
  return agir(async (eu) => {
    conferir(id, aba);
    const q = await quem(eu, pessoa), r = await concluirOrc(id, aba, revisao, limpar(conteudo), q), admin = clienteAdmin(), agora = new Date().toISOString();
    // O relógio do orçamento para aqui. Falhar nisso não desfaz o orçamento.
    const { data, error } = await admin.from("oficina_trabalhos").update({ fim: agora, resultado: "terminou" }).eq("bling_id", id).eq("tipo", "o").is("fim", null).select("id");
    if (!error && !data.length) await admin.from("oficina_trabalhos").insert({ bling_id: id, tipo: "o", pessoa, inicio: agora, fim: agora, resultado: "terminou", por: eu.id });
    after(() => processarFila(id).catch((e) => console.error("fila das OS", e instanceof Error ? e.message : e)));
    revalidatePath("/oficina", "layout");
    return { ok: `Orçamento concluído.${r.pendencias ? ` ${r.pendencias === 1 ? "1 pendência foi" : `${r.pendencias} pendências foram`} para o consultor.` : ""} O Bling recebe sozinho.` };
  });
}
export async function reabrirOrcamento(id: number, aba: string, pessoa: string): Promise<{ orc: Orc } | Falha> {
  return agir(async (eu) => { conferir(id, aba); const orc = await reabrirOrc(id, aba, await quem(eu, pessoa)); revalidatePath("/oficina", "layout"); return { orc }; });
}
/** Analisou a máquina e vai para outra: para o relógio desta, e o rascunho fica. */
export async function lancarDepois(id: number, pessoa: string): Promise<{ ok: string } | Falha> {
  return agir(async (eu) => {
    if (!ID(id)) throw new AvisoOrc("OS inválida.");
    const admin = clienteAdmin(), { error } = await admin.from("oficina_trabalhos").update({ fim: new Date().toISOString(), motivo: "Analisada, falta lançar" }).eq("bling_id", id).eq("tipo", "o").is("fim", null);
    if (error) throw new Error(error.message);
    await registrar(admin, (await quem(eu, pessoa)).nome, "Analisou a máquina, falta lançar o orçamento", { id });
    revalidatePath("/oficina", "layout");
    return { ok: "Guardada para lançar depois. Pode pegar a próxima." };
  });
}

async function osDe(id: number) {
  const o = ID(id) ? await lerOrc(clienteAdmin(), id) : null;
  if (!o) throw new AvisoOrc("Abra o orçamento antes.");
  return o;
}
export async function procurarPecas(id: number, texto: string): Promise<{ pecas: PecaAchada[] } | Falha> {
  return agir(async () => { const o = await osDe(id); return { pecas: await buscarPecas(String(texto), { id, n: o.numero }).catch(() => { throw new AvisoOrc("O Bling não respondeu à busca. Escreva a peça em “Peça sem cadastro” ou tente de novo."); }) }; });
}
export async function verPecas(id: number, codigos: string[]): Promise<{ pecas: Record<string, PecaAchada> } | Falha> {
  return agir(async () => { const o = await osDe(id); return { pecas: Object.fromEntries(await pecasPorCodigo((Array.isArray(codigos) ? codigos : []).map(String), { id, n: o.numero })) }; });
}

/** A IA pergunta ou escreve. Nunca mexe nas peças, e o texto só vale depois que o técnico confirma. */
export async function laudoDaIA(id: number, conteudo: ConteudoOrc, soEscrever: boolean): Promise<{ perguntas: PerguntaLaudo[]; laudo: string } | Falha> {
  return agir(async (eu) => {
    const o = await osDe(id), c = limpar(conteudo);
    if (!ligadoPara(await lerConfigOrc(), o.numero)) throw new AvisoOrc("O orçamento pelo sistema está desligado para esta OS.");
    const { data: os } = await clienteAdmin().from("os_bling").select("equipamento, problema").eq("bling_id", id).maybeSingle();
    const r = await perguntarIA({
      tarefa: "tecnico", instrucoes: INSTRUCOES_LAUDO, usuarioId: eu.id, tempoMs: 40_000, padrao: { provedor: "anthropic", modelo: "claude-sonnet-5-5" },
      texto: semDadosPessoais(textoDoLaudo({ maquina: String(os?.equipamento ?? "").split("\n")[0], problema: String(os?.problema ?? ""), pecas: c.pecas, respostas: c.respostas, observacao: c.observacao, soEscrever })),
    });
    const lido = r.ok ? lerRespostaLaudo(r.texto) : null;
    if (!lido) throw new AvisoOrc("A IA não respondeu agora. Seu trabalho está guardado: escreva o laudo à mão ou tente de novo daqui a pouco.");
    return lido;
  });
}

export type NaTela = { ligado: boolean; estado: "nada" | "rascunho" | "fila" | "confirmado" | "divergente"; pendencias: number };
/** Como está o orçamento de cada OS da tela. Sem o SQL, tudo segue como era. */
export async function orcamentosDaTela(l: { id: number; n: string }[]): Promise<Record<number, NaTela>> {
  await exigirOficina();
  const admin = clienteAdmin(), c = await lerConfigOrc(admin).catch(() => null);
  if (!c || c.modo === "desligado" || !l.length) return {};
  const { data, error } = await admin.from("orcamentos_tecnicos").select("bling_id, estado, envio, pendencias").in("bling_id", l.map((o) => o.id));
  if (error) return {};
  const m = new Map(data.map((x) => [Number(x.bling_id), x]));
  return Object.fromEntries(l.map((o) => { const x = m.get(o.id); return [o.id, { ligado: ligadoPara(c, o.n), estado: !x ? "nada" : x.estado === "rascunho" ? "rascunho" : x.envio, pendencias: Number(x?.pendencias ?? 0) }]; }));
}
