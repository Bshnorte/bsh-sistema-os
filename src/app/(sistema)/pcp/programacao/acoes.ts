"use server";

import { revalidatePath } from "next/cache";
import { andamento, type Etapa } from "@/lib/andamento";
import { responder, type Resposta } from "@/lib/busca-pcp";
import { verOs, type OsVista } from "@/lib/oficina-visao";
import { ddmm, diaDe, diaDoIso, diaIso, nomeDia, paraIso, textoSaida, type Quadro } from "@/lib/oficina";
import { avisarEquipe, gravarOs, registrar, type Admin, type Oficina } from "@/lib/oficina-servidor";
import { aplicar, diaTodo, efeito, inversa, lerIntencao, linhaOs, maiuscula, melhorHorario, montar, plural, recusaData, resumir, slotsDe, textoSlot, vencidas, type Efeito, type Intencao, type LinhaOs, type Montada, type Mudanca, type Resumo } from "@/lib/programacao";
import { feitosDaOficina, locaisDaOficina, ordemDoDia, prontasNaLoja, quadroProgramacao } from "@/lib/programacao-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirOficina, type UsuarioAtual } from "@/lib/usuario";
import type { R } from "../acoes";

// Ações da Programação nova (gestor, 26/12/2026). O PCP muda sozinho enquanto nenhum cliente passa a esperar; se passa,
// o pedido vai ao gestor. A tela só manda o que quer: a conta é refeita aqui. Nada vai ao Bling.

export type Janela = { titulo: string; resumo: Resumo; /** Não é do gestor e algum cliente espera: vira pedido. */ pede: boolean; livre: boolean; vistos: number[]; melhor: { i: Intencao; texto: string } | null; aviso: string };
export type RMudar = R & { janela?: Janela; desfazer?: Intencao };
type Ctx = { eu: UsuarioAtual; admin: Admin; of: Oficina; q: Quadro };
class Aviso extends Error {}

async function agir<T extends R>(fn: (c: Ctx) => Promise<T>): Promise<T | { erro: string }> {
  const eu = await exigirOficina();
  try {
    const { of, q } = await quadroProgramacao();
    if (of.semSql) return { erro: "Falta rodar o SQL da Oficina no Supabase." };
    if (of.erro) return { erro: of.erro };
    return await fn({ eu, admin: clienteAdmin(), of, q });
  } catch (e) {
    if (e instanceof Aviso) return { erro: e.message };
    console.error("programacao acao", e instanceof Error ? e.message : e);
    return { erro: "Não consegui salvar agora. Tente de novo." };
  }
}
const atualizar = () => { revalidatePath("/pcp", "layout"); revalidatePath("/oficina", "layout"); };
const primeiro = (nome: string) => nome.trim().split(" ")[0];
const checar = (r: { error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); };

async function gravar({ admin, eu, of }: Ctx, m: Mudanca): Promise<void> {
  const partes = Object.values(m.faltas ?? {}).some((f) => f && !diaTodo(f));
  if (of.semProgramacao && (Object.values(m.travas ?? {}).some(Boolean) || Object.keys(m.lavar ?? {}).length || partes)) throw new Aviso("Falta rodar o SQL da Programação nova no Supabase.");
  const em = new Date().toISOString(), poe = Object.entries(m.travas ?? {}), tira = poe.filter(([, v]) => !v).map(([k]) => k);
  const novas = poe.flatMap(([k, v]) => (v ? [{ chave: k, bling_id: Number(k.slice(1)), pessoa: v.q, inicio: paraIso(v.s), ate: v.ate == null ? null : diaIso(v.ate), em, por: eu.id }] : []));
  if (tira.length && !of.semProgramacao) checar(await admin.from("oficina_travas").delete().in("chave", tira));
  if (novas.length) checar(await admin.from("oficina_travas").upsert(novas, { onConflict: "chave" }));
  for (const [id, sim] of Object.entries(m.frente ?? {})) await gravarOs(admin, Number(id), { prioridade: sim });
  for (const [id, sim] of Object.entries(m.lavar ?? {})) await gravarOs(admin, Number(id), { lavar_antes: sim });
  for (const [k, f] of Object.entries(m.faltas ?? {})) {
    const [pessoa, dia] = k.split("|");
    checar(f ? await admin.from("oficina_ausencias").upsert({ pessoa, dia, motivo: "não informado", em, por: eu.id, ...(of.semProgramacao ? {} : diaTodo(f) ? { de_min: null, ate_min: null } : { de_min: f[0], ate_min: f[1] }) }, { onConflict: "pessoa,dia" })
      : await admin.from("oficina_ausencias").delete().eq("pessoa", pessoa).eq("dia", dia));
  }
}
const numeros = (l: { o: { n: string } }[]) => l.map((x) => x.o.n).join(", ");

/** Grava e conta o que aconteceu. */
async function valer(c: Ctx, p: Montada, ef: Efeito, extra = ""): Promise<RMudar> {
  const volta = inversa(c.q.x, p.m);
  await gravar(c, p.m);
  const outras = new Set(ef.mudam.filter((m) => m.o.id !== p.id).map((m) => m.o.id)).size, espera = ef.espera.length ? ` Cliente que passa a esperar: ${numeros(ef.espera)}.` : "", folga = ef.folga.length ? ` Sem folga: ${numeros(ef.folga)}.` : "";
  await registrar(c.admin, primeiro(c.eu.nome), `${p.titulo}.${espera}${folga}${extra}`, { id: p.id });
  if (p.livre && ef.espera.length && c.eu.perfil !== "gestor") await avisarEquipe("gestores", `${p.titulo}. O serviço foi redistribuído, mas o cliente da ${ef.espera.map((x) => `OS ${x.o.n}`).join(", ")} vai esperar. O consultor precisa combinar.`, { tela: "/pcp/programacao" });
  atualizar();
  return { ok: `${p.feito(ef.q2)}${outras ? ` ${plural(outras, "outra OS ajustada", "outras OS ajustadas")}.` : ""}${ef.espera.length ? ` O cliente da ${numeros(ef.espera)} vai esperar.` : " Nenhum cliente a mais espera."}`, desfazer: { tipo: "volta", m: volta, titulo: `Desfazer: ${p.titulo}`.slice(0, 200) } };
}
const mostrar = (c: Ctx, p: Montada, ef: Efeito, aviso = ""): Janela => {
  const melhor = p.k && !p.livre && ef.espera.length ? melhorHorario(c.q, p.k, slotsDe(ef.q2).find((s) => s.k === p.k)?.s ?? c.q.x.agora) : null;
  return {
    titulo: p.titulo, resumo: resumir(c.q, ef, p.k), livre: p.livre, vistos: ef.espera.map((x) => x.o.id), aviso, pede: ef.espera.length > 0 && !p.livre && c.eu.perfil !== "gestor",
    melhor: melhor && { i: { tipo: "hora", k: p.k!, q: melhor.q, s: melhor.s }, texto: `${maiuscula(textoSlot(c.q, melhor))}: nenhum cliente espera` },
  };
};

/** `ver` só mostra. `conferir` já vale se ninguém perde nada. `valer` confirma o que a pessoa acabou de ver. */
export async function mudar(pedido: Intencao, modo: "ver" | "conferir" | "valer", vistos: number[] = []): Promise<RMudar> {
  return agir<RMudar>(async (c) => {
    const i = lerIntencao(pedido, c.q.x);
    if (!i) throw new Aviso("Não entendi a mudança. Atualize a tela e tente de novo.");
    const p = montar(c.q, i);
    if (typeof p === "string") throw new Aviso(p);
    const ef = efeito(c.q, aplicar(c.q.x, p.m)), novos = ef.espera.filter((x) => !vistos.includes(x.o.id));
    if (modo === "ver") return { janela: mostrar(c, p, ef) };
    if (modo === "conferir") {
      if (p.sempre && !ef.mudam.length) return { ok: `A OS ${c.q.x.os.find((o) => o.id === p.id)?.n} já é a próxima possível. Nada muda.` };
      if (p.sempre || ef.espera.length || ef.folga.length) return { janela: mostrar(c, p, ef) };
    } else if (novos.length) return { janela: mostrar(c, p, ef, "A programação mudou enquanto a janela estava aberta. Confira de novo.") };
    if (!ef.espera.length || p.livre || c.eu.perfil === "gestor") return valer(c, p, ef);
    if (c.of.semProgramacao) throw new Aviso("Com cliente esperando, quem decide é o Marcus. Falta rodar o SQL da Programação nova para mandar o pedido.");
    checar(await c.admin.from("programacao_pedidos").insert({ intencao: i, titulo: p.titulo.slice(0, 300), por: c.eu.id }));
    await avisarEquipe("gestores", `${primeiro(c.eu.nome)} pede: ${p.titulo}. Assim o cliente da ${ef.espera.map((x) => `OS ${x.o.n}`).join(", ")} vai esperar. Decida na Programação do PCP.`, { tela: "/pcp/programacao" });
    atualizar();
    return { ok: "Pedido enviado ao Marcus. A programação só muda se ele autorizar." };
  });
}

// ───────────── pedido ao gestor ─────────────

type Linha = { id: number; intencao: unknown; titulo: string; por: string | null; usuarios: { nome: string } | null };
async function abrirPedido(c: Ctx, id: number): Promise<{ l: Linha; quem: string; i: Intencao; p: Montada; ef: Efeito }> {
  if (c.eu.perfil !== "gestor") throw new Aviso("Quem decide é o Marcus.");
  const { data } = await c.admin.from("programacao_pedidos").select("id, intencao, titulo, por, usuarios!programacao_pedidos_por_fkey(nome)").eq("id", id).eq("situacao", "espera").maybeSingle();
  if (!data) throw new Aviso("Este pedido já foi resolvido.");
  const l = data as unknown as Linha, i = lerIntencao(l.intencao, c.q.x), p = i ? montar(c.q, i) : "A OS deste pedido saiu da programação.";
  if (!i || typeof p === "string") throw new Aviso(`Este pedido não cabe mais. ${p as string} Toque em Não autorizar.`);
  return { l, quem: primeiro(l.usuarios?.nome ?? "PCP"), i, p, ef: efeito(c.q, aplicar(c.q.x, p.m)) };
}
/** Só quem conseguir fechar o pedido decide: dois toques não valem duas vezes. */
async function fechar(c: Ctx, id: number, situacao: "sim" | "outro" | "nao", resposta = ""): Promise<Linha> {
  const { data, error } = await c.admin.from("programacao_pedidos").update({ situacao, resposta: resposta.slice(0, 300), decidido_por: c.eu.id, decidido_em: new Date().toISOString() }).eq("id", id).eq("situacao", "espera").select("id, titulo, por").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Aviso("Este pedido já foi resolvido.");
  return data as unknown as Linha;
}
export async function verPedido(id: number): Promise<RMudar & { quem?: string }> {
  return agir<RMudar & { quem?: string }>(async (c) => { const { quem, p, ef } = await abrirPedido(c, id); return { quem, janela: mostrar(c, p, ef, `Pedido de ${quem}. Os números são de agora.`) }; });
}
export async function decidirPedido(id: number, decisao: "sim" | "nao" | "outro", vistos: number[] = [], outro?: Intencao): Promise<RMudar> {
  return agir<RMudar>(async (c) => {
    if (c.eu.perfil !== "gestor") throw new Aviso("Quem decide é o Marcus.");
    if (decisao === "nao") {
      const l = await fechar(c, id, "nao");
      await avisarEquipe("pcp", `Marcus não autorizou: ${l.titulo}. A programação ficou como estava.`, { tela: "/pcp/programacao" });
      atualizar();
      return { ok: "Não autorizado. A programação ficou como estava." };
    }
    const a = await abrirPedido(c, id);
    let { p, ef } = a, resposta = "";
    if (decisao === "outro") {
      const i = lerIntencao(outro, c.q.x), m = i && montar(c.q, i);
      if (!m || typeof m === "string") throw new Aviso(m || "Não entendi o horário. Abra o pedido de novo.");
      p = m; ef = efeito(c.q, aplicar(c.q.x, m.m)); resposta = m.titulo;
    }
    if (ef.espera.some((x) => !vistos.includes(x.o.id))) return { janela: mostrar(c, p, ef, "A programação mudou enquanto a janela estava aberta. Confira de novo.") };
    await fechar(c, id, decisao, resposta);
    const r = await valer(c, p, ef, ` Autorizado por ${primeiro(c.eu.nome)}, a pedido de ${a.quem}.`);
    await avisarEquipe("pcp", decisao === "sim" ? `Marcus autorizou: ${a.l.titulo}. Já está valendo.` : `Marcus escolheu outro horário: ${resposta}. Já está valendo.`, { tela: "/pcp/programacao" });
    return r;
  });
}
/** Quem pediu cancela o pedido que ainda espera, ou tira da tela o que já foi respondido. */
export async function encerrarPedido(id: number): Promise<R> {
  return agir(async (c) => {
    const visto = { visto_em: new Date().toISOString() };
    const { data, error } = await c.admin.from("programacao_pedidos").update({ ...visto, situacao: "cancelado" }).eq("id", id).eq("por", c.eu.id).eq("situacao", "espera").select("id");
    if (error) throw new Error(error.message);
    if (!data.length) checar(await c.admin.from("programacao_pedidos").update(visto).eq("id", id).eq("por", c.eu.id));
    atualizar();
    return data.length ? { ok: "Pedido cancelado. Nada mudou." } : {};
  });
}

// ───────────── a busca das outras abas ─────────────

export type DadosBusca = { linhas: LinhaOs[]; vistas: Record<number, OsVista>; andamentos: Record<number, Etapa[]> };
/** Todas as OS da oficina, também congelada, impedida e de outro dia. Só lê. */
export async function dadosDaBusca(): Promise<R & { dados?: DadosBusca }> {
  return agir<R & { dados?: DadosBusca }>(async ({ q }) => {
    const [locais, feitos] = await Promise.all([locaisDaOficina(), feitosDaOficina()]), { os } = q.x;
    return { dados: { linhas: os.map((o) => linhaOs(o, q, locais.get(o.id) ?? null)), vistas: Object.fromEntries(os.map((o) => [o.id, verOs(o, q)])), andamentos: Object.fromEntries(os.map((o) => [o.id, andamento(o, q, feitos)])) } };
  });
}

// ───────────── datas vencidas ─────────────

/** As novas datas vão ao consultor, que combina com o cliente e muda no Bling. Até lá a conta usa a proposta. */
export async function mandarDatas(datas: { id: number; dia: string }[]): Promise<R> {
  return agir(async (c) => {
    const l = vencidas(c.q), { x } = c.q, hoje = diaDe(x.agora);
    const boas = (Array.isArray(datas) ? datas : []).slice(0, 200).flatMap((d) => { const v = l.find((y) => y.id === d?.id), o = x.os.find((y) => y.id === d?.id); return v && o && typeof d.dia === "string" && !recusaData(v, d.dia, x) ? [{ o, dia: d.dia }] : []; });
    if (!boas.length) throw new Aviso("Nenhuma data serve. Atualize a tela e confira.");
    const { data: vend } = await c.admin.from("os_bling").select("bling_id, vendedor:bruto->vendedor->id").in("bling_id", boas.map((b) => b.o.id));
    const deQuem = new Map(((vend ?? []) as unknown as { bling_id: number; vendedor: unknown }[]).map((v) => [Number(v.bling_id), String(v.vendedor ?? "")])), grupos = new Map<string, typeof boas>();
    for (const b of boas) { const k = deQuem.get(b.o.id) ?? ""; grupos.set(k, [...(grupos.get(k) ?? []), b]); }
    const quem = new Set<string>(), falhou: string[] = [];
    for (const g of grupos.values()) {
      // Uma mensagem por consultor, com todas as OS dele; lista grande vai em partes.
      for (let i = 0; i < g.length; i += 6) {
        const parte = g.slice(i, i + 6);
        const foi = await avisarEquipe("consultor", `Combine a nova data com o cliente e mude a Data prevista no Bling. É a primeira que a oficina consegue:\n${parte.map(({ o, dia }) => `OS ${o.n}, ${o.maq.slice(0, 40)}, ${o.cli.slice(0, 30)}: ${ddmm(diaDoIso(dia))} (venceu ${ddmm(diaDoIso(o.saida!))})`).join("\n")}`, { os: parte.length === 1 ? parte[0].o.n : null, id: parte[0].o.id });
        if (!foi.length) { falhou.push(...parte.map((b) => b.o.n)); continue; }
        foi.forEach((n) => quem.add(primeiro(n)));
        for (const { o, dia } of parte) {
          await gravarOs(c.admin, o.id, { prazo_proposto: paraIso(diaDoIso(dia) * 1440 + 540), prazo_decidido_em: new Date().toISOString() });
          await registrar(c.admin, primeiro(c.eu.nome), `Data vencida (${textoSaida(o, x.agora)}). Nova data proposta: ${nomeDia(diaDoIso(dia), hoje)}. Avisado: ${foi.join(", ")}`, { id: o.id });
        }
      }
    }
    atualizar();
    const n = boas.length - falhou.length, sem = datas.length - boas.length;
    if (!n) throw new Aviso("Não consegui avisar o consultor pela Chavinha. Tente de novo.");
    return { ok: `${n === 1 ? "1 data mandada" : `${n} datas mandadas`} para ${[...quem].join(" e ")}. Voltam para a fila normal quando a data mudar no Bling.${falhou.length ? ` Não consegui avisar sobre a ${falhou.join(", ")}.` : ""}${sem ? ` ${plural(sem, "data não servia e ficou", "datas não serviam e ficaram")} de fora.` : ""}` };
  });
}

// ───────────── perguntas ─────────────

export async function perguntar(texto: string): Promise<{ resposta?: Resposta; naoSei?: boolean; erro?: string }> {
  const t = String(texto ?? "").trim().slice(0, 300);
  if (!t) return {};
  return agir<R & { resposta?: Resposta; naoSei?: boolean }>(async ({ admin, q }) => {
    const num = t.match(/\b\d{4,6}\b/)?.[0], fora = num && !q.x.os.some((o) => o.n === num);
    const [prontas, locais, ordem] = await Promise.all([fora || /retir|pront|buscar|entreg/i.test(t) ? prontasNaLoja(q.x.agora) : [], locaisDaOficina(), /primeiro|prioridade|come[cç]/i.test(t) ? ordemDoDia() : []]);
    const r = responder(t, q, { prontas, locais, ordem });
    if (r) return { resposta: r };
    if (fora) {
      const { data } = await admin.from("os_bling").select("numero, equipamento, situacao_nome").eq("numero", num).limit(1).maybeSingle();
      const frase = data ? `A OS ${num} não está na oficina. No Bling ela está em "${String(data.situacao_nome ?? "").trim()}".` : `Não achei a OS ${num}.`;
      return { resposta: { titulo: frase, itens: [], nota: "", simulacao: false, ficha: null, liberar: null } };
    }
    return { naoSei: true };
  });
}
