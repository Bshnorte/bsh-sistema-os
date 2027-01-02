"use server";

import { revalidatePath } from "next/cache";
import { minutosComerciais } from "@/lib/horario-comercial";
import { exigirOficina, type UsuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { relerSeAntiga } from "@/lib/bling-situacoes";
import { ACESSORIOS } from "@/lib/atendimento";
import { chaveCodigo } from "@/lib/makita";
import { locaisPorId, produtosPorCodigo } from "@/lib/cotacao-servidor";
import { reais } from "@/lib/compras";
import { casarVista } from "@/lib/vista-revisao";
import { versoesDaMaquina } from "@/lib/biblioteca-servidor";
import {
  carregarOficina, chaveDaPeca, darSacola, avisarEquipe, gravarOs, quadroDaOficina, registrar, trocarNoBling, type Oficina,
} from "@/lib/oficina-servidor";
import { mudarLocal } from "@/lib/orcamento-tecnico-servidor";
import type { SacolaDaOs } from "@/lib/pecas-da-os";
import type { Reservas } from "@/lib/reservas";
import { baixaNativa } from "@/lib/baixa-nativa";
import { AvisoBaixa, type Baixa, baixaValendo, decidirDevolucao, exigirSemPedido, olharDeNovo, pedirDevolucao, pedirEntrega, resolverNaMao } from "@/lib/baixa-nativa-servidor";
import { foraDaVez } from "@/lib/programacao";
import { carregarReservas } from "@/lib/reservas-servidor";
import { ordemRota, textoLocal } from "@/lib/rota-estoque";
import { lerSacolaDaOs } from "@/lib/sacola-da-os";
import { AvisoGelo, conferirGelo, congelar, descongelar } from "@/lib/congelamento-servidor";
import { resumoParaPatricia } from "@/lib/resumo-patricia";
import { carregarSacolas } from "@/lib/sacolas-servidor";
import { criarLote, fecharSeAcabou, loteQueRecebe, porNoLote } from "@/lib/compras-servidor";
import {
  AGUARDANDO, chaveAviso, conferirPrazo, CONSERTAR, dentroDoCorte, deveAguardar, diaDe, diaDoIso, esperaRemontar, falta, faltam, filaDaSituacao, IMPEDIDA, janelas, montarQuadro, MOTIVO_COM_PECA, MOTIVOS_IMPEDIDA, MOTIVOS_PARADA, mudaNoBling, podeLiberarSacola, nomeDia, situacaoDaPeca, numero,
  outrasSacolas, paraIso, podeImpedir, porSaida, quando, sugerir, textoDivergencia, textoParcial, textoSaida, type Os, type Tipo,
} from "@/lib/oficina";

// Ações do PCP e da Oficina (gestor, 25/12/2026). Só gestor e PCP. No Bling, só muda a situação, e só as
// liberadas em parametros_loja.oficina.bling_situacao (começa sem nenhuma), e nenhuma mensagem vai a cliente ou fornecedor.

export type R = { ok?: string; erro?: string };
type Ctx = { eu: UsuarioAtual; admin: ReturnType<typeof clienteAdmin>; of: Oficina; /** A OS, para mexer nela. Congelada não anda: só `osQualquer` a devolve. */ os: (id: number) => Os; osQualquer: (id: number) => Os };

class Aviso extends Error {}

/** Confere o perfil, lê a oficina e transforma erro em frase para a tela. */
async function agir<T extends R>(fn: (c: Ctx) => Promise<T>): Promise<T | { erro: string }> {
  const eu = await exigirOficina();
  try {
    const of = await carregarOficina();
    if (of.semSql) return { erro: "Falta rodar o SQL da Oficina no Supabase." };
    if (of.erro) return { erro: of.erro };
    const osQualquer = (id: number) => {
      const o = of.entrada.os.find((x) => x.id === id);
      if (!o) throw new Aviso("Esta OS não está mais na oficina. Atualize a tela.");
      return o;
    };
    const os = (id: number) => {
      const o = osQualquer(id);
      if (o.st === "congelada") throw new Aviso(`A OS ${o.n} está congelada: ${o.gelo!.motivo}. Descongele antes.`);
      return o;
    };
    const r = await fn({ eu, admin: clienteAdmin(), of, os, osQualquer });
    revalidatePath("/pcp", "layout");
    revalidatePath("/oficina", "layout");
    return r;
  } catch (e) {
    if (e instanceof Aviso || e instanceof AvisoBaixa || e instanceof AvisoGelo) return { erro: e.message };
    console.error("oficina acao", e instanceof Error ? e.message : e);
    return { erro: "Não consegui salvar agora. Tente de novo." };
  }
}
const primeiro = (nome: string) => nome.trim().split(" ")[0];

// ───────────── abrir a OS ─────────────

export type Detalhe = {
  relatorio: string; problema: string; combinado: string; acessorios: string[]; eventos: { em: string; texto: string; autor: string }[];
  versoes: { id: string; nome: string; etiqueta: string | null }[]; certeza: boolean;
  /** Número no desenho de cada peça da OS, pela chave da peça. */
  posicoes: Record<string, string>;
  anotacoes: { id: number; posicao: string; texto: string; autor: string; em: string }[]; aviso: string | null;
  /** Baixa nativa valendo: o que precisa voltar, peça por peça, para a OS voltar a Orçada. */
  baixa: { produto: number; codigo: string; nome: string; qtd: number }[] | null;
};
/** Só consulta: não reserva número nem mexe na sacola. */
export async function verSacola(id: number): Promise<{ dados?: SacolaDaOs; erro?: string }> {
  await exigirOficina();
  if (!Number.isSafeInteger(id)) return { erro: "OS inválida." };
  const dados = await lerSacolaDaOs(clienteAdmin(), id);
  return dados ? { dados } : { erro: "Não consegui ler a sacola agora. Tente de novo." };
}
export async function abrirOs(id: number): Promise<{ detalhe?: Detalhe; erro?: string }> {
  await exigirOficina();
  if (!Number.isSafeInteger(id)) return { erro: "OS inválida." };
  const relida = await relerSeAntiga(id);
  const admin = clienteAdmin(), sessao = await clienteDaSessao();
  const [os, ordem, ev, pad] = await Promise.all([
    admin.from("os_bling").select("numero, equipamento, problema, observacoes_servico").eq("bling_id", id).maybeSingle(),
    sessao.from("ordens_servico").select("acessorios, acessorios_nenhum, acessorios_obs, pedidos_cliente, prazo_cliente").eq("bling_os_id", id).maybeSingle(),
    admin.from("oficina_eventos").select("em, texto, autor").eq("bling_id", id).order("em", { ascending: false }).limit(60),
    admin.from("os_bling_padrao").select("modelo, tensao").eq("os_bling_id", id).maybeSingle(),
  ]);
  if (!os.data) return { erro: "Não achei esta OS na cópia do Bling." };
  const modelo = (pad.data?.modelo as string) || String(os.data.equipamento ?? "").split("\n")[0];
  const v = await versoesDaMaquina(sessao, { modelo, tensao: (pad.data?.tensao as string) ?? null });
  const versoes = (v.certas.length ? v.certas : v.parecidas).map((x) => ({ id: x.id, nome: `${x.modelo} ${x.tensao ?? ""}`.trim(), etiqueta: x.etiqueta ?? null }));
  const { data: notas } = await admin.from("oficina_anotacoes").select("id, posicao, texto, autor, em").eq("modelo", chaveCodigo(modelo).slice(0, 60)).is("apagada_em", null).order("em");
  const posicoes: Record<string, string> = {};
  if (v.certas.length) {
    const [{ data: doDesenho }, { data: itens }] = await Promise.all([
      sessao.from("biblioteca_pecas").select("posicao, codigo, substituto_formatado").eq("versao_id", versoes[0].id).order("pagina").order("ordem").limit(1000),
      admin.from("os_bling_itens").select("codigo, nome").eq("os_bling_id", id).eq("tipo", "peca"),
    ]);
    const vista = (doDesenho ?? []).map((p, ordem) => ({ pagina: 1, ordem, posicao: String(p.posicao ?? ""), codigo: String(p.codigo ?? ""), substitutoFormatado: (p.substituto_formatado as string) ?? null, caixa: [0, 0, 0, 0] as [number, number, number, number] }));
    for (const p of casarVista(vista, (itens ?? []).map((i) => ({ codigo: String(i.codigo ?? ""), nome: String(i.nome ?? "") })), []).pecas) {
      if (p.posicoes.length) posicoes[chaveDaPeca(p.codigo, p.nome)] = p.posicoes.map((x) => x.posicao).join(" e ");
    }
  }
  const o = ordem.data as { acessorios?: { item: string; quantidade?: number; qtd?: number }[] | null; acessorios_nenhum?: boolean; acessorios_obs?: string | null; pedidos_cliente?: string | null; prazo_cliente?: string | null } | null;
  return {
    detalhe: {
      relatorio: String(os.data.observacoes_servico ?? "").trim(), problema: String(os.data.problema ?? "").trim(),
      combinado: [o?.pedidos_cliente, o?.prazo_cliente ? `Prazo combinado: ${o.prazo_cliente}` : null].filter(Boolean).join(" · "),
      acessorios: o?.acessorios_nenhum ? [] : [
        ...(o?.acessorios ?? []).map((a) => {
          const r = ACESSORIOS.find((x) => x.valor === a.item)?.rotulo ?? a.item, q = a.quantidade ?? a.qtd ?? 1;
          return q > 1 ? `${r} (${q})` : r;
        }),
        ...(o?.acessorios_obs ? [o.acessorios_obs] : []),
      ],
      eventos: (ev.data ?? []) as Detalhe["eventos"], versoes, posicoes, certeza: v.certas.length > 0,
      anotacoes: (notas ?? []) as Detalhe["anotacoes"], aviso: relida.erro, baixa: (await baixaValendo(admin, id))?.itens.map(({ produto, codigo, nome, qtd }) => ({ produto, codigo, nome, qtd })) ?? null,
    },
  };
}

export async function anotarPeca(id: number, posicao: string, texto: string): Promise<R> {
  return agir(async ({ eu, admin, osQualquer }) => {
    const o = osQualquer(id), p = posicao.trim().slice(0, 30), t = texto.trim().slice(0, 500);
    if (!p || !t) throw new Aviso("Diga o número da peça no desenho e a anotação.");
    const { error } = await admin.from("oficina_anotacoes").insert({ modelo: chaveCodigo(o.modelo || o.maq).slice(0, 60), posicao: p, texto: t, autor: primeiro(eu.nome) });
    if (error) throw new Error(error.message);
    return { ok: `Anotado na peça ${p}. Vale para toda máquina igual.` };
  });
}
export async function apagarAnotacao(notaId: number): Promise<R> {
  return agir(async ({ admin }) => {
    await admin.from("oficina_anotacoes").update({ apagada_em: new Date().toISOString() }).eq("id", notaId);
    return { ok: "Anotação apagada." };
  });
}

// ───────────── separar ─────────────

export type LinhaSeparar = {
  chave: string; codigo: string; nome: string; qtd: number; tem: number; sit: string; texto: string; origem: string | null; local: string; saldo: number | null; lote: number | null;
  /** A mesma peça está na sacola de uma OS que sai depois. */
  outra: { id: number; n: string; sacola: number | null; saida: string } | null;
};
export type FolhaOs = { id: number; n: string; maq: string; cli: string; sacola: number; saida: string; dia: string | null; pecas: LinhaSeparar[] };
export type Separacao = { folhas: FolhaOs[]; semBling: boolean; lote: number | null; /** Por peça, todas as sacolas onde ela está, também as destas OS. null = não consegui ler. */ sacolas: Reservas | null; /** Falta marcada antes e sacola não fechada. */ aFechar: boolean };

/** Abre a separação de uma ou mais OS: reserva a sacola, lê saldo e local no Bling. */
export async function abrirSeparacao(ids: number[]): Promise<{ dados?: Separacao; erro?: string }> {
  return agir<R & { dados?: Separacao }>(async ({ eu, admin, of }) => {
    const alvo = of.entrada.os.filter((o) => ids.includes(o.id) && o.st === "separar").sort(porSaida).slice(0, 30);
    if (!alvo.length) throw new Aviso("Estas OS não estão mais esperando separação. Atualize a tela.");
    const codigos = [...new Set(alvo.flatMap((o) => o.pecas.map((p) => p.codigo)).filter(Boolean))];
    let semBling = false;
    const [produtos, reservas] = await Promise.all([
      produtosPorCodigo(codigos).catch(() => { semBling = true; return new Map<string, { id: number; saldo: number }>(); }),
      carregarReservas().catch((e) => { console.error("separação, sacolas", e instanceof Error ? e.message : e); return null; }),
    ]);
    const idsProd = codigos.map((c) => produtos.get(chaveCodigo(c))?.id).filter((x): x is number => Boolean(x));
    const locais: Record<number, string> = {};
    for (let i = 0; i < idsProd.length; i += 30) Object.assign(locais, await locaisPorId(idsProd.slice(i, i + 30)).catch(() => ({})));
    const folhas: FolhaOs[] = [], sacolas: Reservas | null = reservas && {};
    for (const o of alvo) {
      const sacola = await darSacola(admin, o.id);
      folhas.push({
        id: o.id, n: o.n, maq: o.maq, cli: o.cli, sacola, saida: textoSaida(o, of.entrada.agora), dia: o.saida,
        pecas: o.pecas.map((p) => {
          const prod = produtos.get(chaveCodigo(p.codigo)), saldo = semBling ? null : prod ? prod.saldo : 0;
          if (sacolas) sacolas[p.chave] = reservas![chaveCodigo(p.codigo) || p.chave] ?? [];
          const outra = p.sit === "ok" ? undefined : of.entrada.os.filter((x) => x.id !== o.id && x.st === "separar" && porSaida(x, o) > 0 && x.pecas.some((y) => y.chave === p.chave && y.sit === "ok" && y.qtd >= falta(p))).sort(porSaida).at(-1);
          return {
            chave: p.chave, codigo: p.codigo, nome: p.nome, qtd: p.qtd, tem: p.tem, sit: p.sit, texto: p.sit === "ok" ? `${p.origem ?? "Estoque"}, na sacola` : `${textoParcial(p)}${situacaoDaPeca(p, of.entrada.agora)}`, origem: p.origem, lote: p.lote,
            local: prod ? textoLocal(locais[prod.id] ?? "") : "", saldo,
            outra: outra ? { id: outra.id, n: outra.n, sacola: outra.sacola, saida: textoSaida(outra, of.entrada.agora) } : null,
          };
        }).sort(ordemRota),
      });
    }
    let lote: number | null = null;
    if (folhas.length > 1) {
      const { data, error } = await admin.from("oficina_separacoes").insert({ os: folhas.map((f) => f.id), por: eu.id }).select("id").single();
      if (error) throw new Error(error.message);
      lote = Number(data.id);
    }
    return { dados: { folhas, semBling, lote, sacolas, aFechar: (await anotadas(admin, alvo)).length > 0 } };
  });
}

// A divergência só vai para a Patricia quando o PCP FECHA a sacola, nunca no clique: "um clique errado já vai para
// a Patricia, não pode isso" (gestor, 28/12/2026). Até lá fica anotada aqui, e desfazer a marca apaga a anotação.
const semCerquilha = (chave: string) => chave.replaceAll("#", "");
const anotada = (id: number, chave: string) => `fechar:${id}:${semCerquilha(chave)}`;
async function anotarFalta(admin: Ctx["admin"], id: number, chave: string, falta: boolean): Promise<void> {
  const l = admin.from("oficina_sugestoes"), { error } = falta ? await l.upsert({ chave: anotada(id, chave) }, { onConflict: "chave", ignoreDuplicates: true }) : await l.delete().eq("chave", anotada(id, chave));
  if (error) throw new Error(error.message);
}
async function anotadas(admin: Ctx["admin"], alvo: Os[]): Promise<{ o: Os; p: Os["pecas"][number] }[]> {
  const todas = alvo.flatMap((o) => o.pecas.map((p) => ({ o, p })));
  if (!todas.length) return [];
  const { data, error } = await admin.from("oficina_sugestoes").select("chave").in("chave", todas.map(({ o, p }) => anotada(o.id, p.chave)));
  if (error) throw new Error(error.message);
  const tem = new Set((data ?? []).map((x) => x.chave as string));
  return todas.filter(({ o, p }) => tem.has(anotada(o.id, p.chave)));
}
type NaoBate = { o: Os; p: Os["pecas"][number]; achou: number; saldo: number; texto: string };
/** O Bling mostra mais do que o PCP achou, peça por peça, com as outras sacolas onde ela está. */
async function lerDivergencias(of: Oficina, quem: string, l: { o: Os; p: Os["pecas"][number] }[]): Promise<NaoBate[]> {
  const com = l.filter(({ p }) => p.codigo);
  if (!com.length) return [];
  let prods: Awaited<ReturnType<typeof produtosPorCodigo>>;
  try { prods = await produtosPorCodigo([...new Set(com.map(({ p }) => p.codigo))]); } catch { throw new Aviso("O Bling não respondeu, e sem ele não dá para conferir o estoque. Tente de novo em instantes."); }
  const paradas = await carregarSacolas(of);
  return com.flatMap(({ o, p }) => {
    // O que está na sacola do estoque é o que foi achado; peça comprada ou do Hunter não conta.
    const achou = !p.origem || p.origem === "Estoque" ? p.tem : 0, saldo = prods.get(chaveCodigo(p.codigo))?.saldo ?? 0;
    const texto = textoDivergencia({ n: o.n, quem, codigo: p.codigo, nome: p.nome, pede: p.qtd, achou, saldo, outras: outrasSacolas(of.entrada.os, paradas, o.id, p.chave) });
    return texto ? [{ o, p, achou, saldo, texto }] : [];
  });
}

export type Divergente = { os: string; sacola: number | null; codigo: string; nome: string; achou: number; saldo: number };
/** O que a Patricia vai receber se a sacola for fechada agora. Só lê. */
export async function conferirFechamento(ids: number[]): Promise<R & { itens?: Divergente[] }> {
  return agir<R & { itens?: Divergente[] }>(async ({ eu, admin, of }) => {
    const l = await lerDivergencias(of, primeiro(eu.nome), await anotadas(admin, of.entrada.os.filter((o) => ids.includes(o.id)).slice(0, 30)));
    return { itens: l.map(({ o, p, achou, saldo }) => ({ os: o.n, sacola: o.sacola, codigo: p.codigo, nome: p.nome, achou, saldo })) };
  });
}

/** Avisa a Patricia, uma mensagem por OS, e apaga as anotações. Devolve quem recebeu e quantas peças foram. */
async function avisarDivergencias(admin: Ctx["admin"], quem: string, of: Oficina, alvo: Os[]): Promise<{ pecas: number; foi: string[]; repetidas: number }> {
  const l = await anotadas(admin, alvo), todas = await lerDivergencias(of, quem, l), foram = new Set<string>();
  let pecas = 0, repetidas = 0;
  for (const o of alvo) {
    const minhas: (NaoBate & { chave: string })[] = [];
    const soltar = async () => { if (minhas.length) await admin.from("oficina_sugestoes").delete().in("chave", minhas.map((d) => d.chave)); };
    for (const d of todas.filter((x) => x.o.id === o.id)) {
      // Outra OS com a mesma peça no mesmo dia, ou dois toques, não repete o aviso.
      const chave = `saldo:${semCerquilha(d.p.chave)}:${d.saldo}:${d.achou}:${diaDe(of.entrada.agora)}`;
      const { data, error } = await admin.from("oficina_sugestoes").upsert({ chave, avisada_em: new Date().toISOString() }, { onConflict: "chave", ignoreDuplicates: true }).select("chave");
      if (error) { await soltar(); throw new Error(error.message); }
      if (data?.length) minhas.push({ ...d, chave }); else repetidas++;
    }
    // Uma mensagem por sacola; a Chavinha aceita 1.000 letras, então lista comprida vira mais de uma.
    const textos: NaoBate[][] = [];
    for (const d of minhas) { const u = textos.at(-1); if (u && [...u, d].reduce((n, x) => n + x.texto.length + 2, 0) <= 1000) u.push(d); else textos.push([d]); }
    for (const t of textos) {
      const foi = await avisarEquipe("patricia", t.map((d) => d.texto).join("\n\n"), { os: o.n, id: o.id });
      if (!foi.length) { await admin.from("oficina_sugestoes").delete().in("chave", t.map((d) => (d as NaoBate & { chave: string }).chave)); throw new Aviso("Não consegui avisar a Patricia. Tente fechar a sacola de novo."); }
      foi.forEach((x) => foram.add(primeiro(x))); pecas += t.length;
      for (const d of t) await registrar(admin, quem, `${d.p.nome}: divergência de estoque, Bling ${numero(d.saldo)}, achou ${numero(d.achou)}. Avisado: ${foi.join(", ")}`, { id: o.id, chave: d.p.chave });
    }
  }
  if (l.length) { const { error } = await admin.from("oficina_sugestoes").delete().in("chave", l.map(({ o, p }) => anotada(o.id, p.chave))); if (error) throw new Error(error.message); }
  return { pecas, foi: [...foram], repetidas };
}

/** O PCP conferiu e fechou: é aqui, e só aqui ou ao mandar para a oficina, que a Patricia recebe a divergência. */
export async function fecharSacola(ids: number[]): Promise<R> {
  return agir(async ({ eu, admin, of }) => {
    const alvo = of.entrada.os.filter((o) => ids.includes(o.id)).slice(0, 30);
    if (!alvo.length) throw new Aviso("Esta OS não está mais esperando separação. Atualize a tela.");
    const r = await avisarDivergencias(admin, primeiro(eu.nome), of, alvo);
    // Saiu com peça sem marcar: a divergência do que já viu vai, mas a sacola não conta como fechada.
    const fechadas = alvo.filter((o) => o.pecas.every((p) => p.sit !== ""));
    for (const o of fechadas) await registrar(admin, primeiro(eu.nome), `Sacola${o.sacola == null ? "" : ` S${o.sacola}`} fechada na separação`, { id: o.id });
    const nome = !fechadas.length ? "" : fechadas.length > 1 ? `${fechadas.length} sacolas fechadas.` : `Sacola${fechadas[0].sacola == null ? "" : ` S${fechadas[0].sacola}`} fechada.`;
    return { ok: `${nome}${r.pecas ? ` ${r.foi.join(", ")} recebeu a divergência de ${r.pecas} ${r.pecas === 1 ? "peça" : "peças"}.` : r.repetidas ? " A divergência já tinha sido avisada hoje." : ""}`.trim() || undefined };
  });
}

/** Número = quantas unidades há no estoque: elas vão para a sacola e o resto vai para a compra (gestor, 26/12). */
export async function marcarPeca(id: number, chave: string, pedido: "tem" | "nao" | "desfazer" | number): Promise<R> {
  return agir(async ({ eu, admin, of, os }) => {
    const o = os(id), p = o.pecas.find((x) => x.chave === chave);
    if (!p) throw new Aviso("Esta peça saiu da OS no Bling. Atualize a tela.");
    await exigirSemPedido(admin, id);
    if (p.sit === "marcus" || p.sit === "comprada") throw new Aviso(`Esta peça já está no lote ${p.lote}. Resolva pela Lista de compra.`);
    if (p.dividida) throw new Aviso("Parte desta peça já foi comprada. O resto vem pela Lista de compra.");
    if (typeof pedido === "number" && !(pedido >= 0 && pedido <= p.qtd)) throw new Aviso(`Diga uma quantidade de 0 a ${numero(p.qtd)}.`);
    const tem = pedido === "tem" ? p.qtd : typeof pedido === "number" ? Math.round(pedido * 1000) / 1000 : 0, resto = falta({ qtd: p.qtd, tem });
    const resposta = pedido === "desfazer" ? pedido : tem >= p.qtd ? "tem" : tem > 0 ? "parte" : "nao";
    if (p.sit === "cotando") await admin.from("compras_itens").update({ situacao: "tirada" }).eq("bling_id", id).eq("chave", chave).eq("situacao", "cotando");
    await anotarFalta(admin, id, chave, resposta === "parte" || resposta === "nao");
    if (resposta === "desfazer") {
      await admin.from("oficina_pecas").delete().eq("bling_id", id).eq("chave", chave);
      await registrar(admin, primeiro(eu.nome), `${p.nome}: separação desfeita`, { id, chave });
      return { ok: "Desfeito." };
    }
    const { error } = await admin.from("oficina_pecas").upsert({ bling_id: id, chave, situacao: tem > 0 ? "ok" : "falta", origem: tem > 0 ? "Estoque" : null, guardada: resposta === "parte" ? tem : null, codigo_usado: null, preco: null, sem_nota: false, em: new Date().toISOString(), por: eu.id }, { onConflict: "bling_id,chave" });
    if (error) throw new Error(error.message);
    // A sacola pode ter sido liberada com a janela aberta em outro lugar: quem guarda peça sempre tem número.
    const s = o.sacola ?? (tem > 0 ? await darSacola(admin, id) : null);
    if (resposta === "tem") {
      await registrar(admin, primeiro(eu.nome), `${p.nome}: na sacola, do estoque`, { id, chave });
      return { ok: `Na sacola S${s}.` };
    }
    await registrar(admin, primeiro(eu.nome), resposta === "parte" ? `${p.nome}: ${numero(tem)} de ${numero(p.qtd)} na sacola, do estoque. Falta comprar ${numero(resto)}` : `${p.nome}: não tem no estoque`, { id, chave });
    const antes = resposta === "parte" ? `${numero(tem)} na sacola S${s}. ` : "";
    if (!dentroDoCorte(o, of.entrada)) return { ok: (antes ? `${antes}Falta ${numero(resto)}, na Lista de compra.` : "Marcada como falta. Aparece na Lista de compra.") };
    const lote = await loteQueRecebe(admin, eu.id);
    await porNoLote(admin, lote, [{ bling_id: id, chave, codigo: p.codigo, nome: p.nome, marca: o.marca, qtd: resto }]);
    return { ok: (antes ? `${antes}Falta ${numero(resto)}, no lote de compra ${lote}.` : `Foi para o lote de compra ${lote}.`) };
  });
}

/** Tira a peça da sacola de uma OS que sai depois e usa nesta. */
export async function usarDeOutra(id: number, chave: string, outraId: number): Promise<R> {
  return agir(async ({ eu, admin, of, os }) => {
    const o = os(id), outra = os(outraId), p = o.pecas.find((x) => x.chave === chave), q = outra.pecas.find((x) => x.chave === chave && x.sit === "ok");
    if (!p || !q || q.qtd < falta(p) || outra.st !== "separar" || p.sit === "ok") throw new Aviso("Essa peça não está mais livre. Atualize a tela.");
    if (p.sit === "marcus" || p.sit === "comprada") throw new Aviso(`Esta peça já está no lote ${p.lote}.`);
    await exigirSemPedido(admin, id); await exigirSemPedido(admin, outraId);
    if (p.dividida) throw new Aviso("Parte desta peça já foi comprada. O resto vem pela Lista de compra.");
    if (p.sit === "cotando") await admin.from("compras_itens").update({ situacao: "tirada" }).eq("bling_id", id).eq("chave", chave).eq("situacao", "cotando");
    if (o.sacola == null) await darSacola(admin, id);
    const { data: linha } = await admin.from("oficina_pecas").select("origem, codigo_usado, preco, sem_nota").eq("bling_id", outraId).eq("chave", chave).maybeSingle();
    const agora = new Date().toISOString(), leva = falta(p), sobra = falta({ qtd: q.qtd, tem: leva }), origem = linha?.origem ?? "Estoque";
    const { error } = await admin.from("oficina_pecas").upsert([
      { bling_id: id, chave, situacao: "ok", origem, guardada: origem !== "Estoque" && p.tem > 0 ? p.tem : null, codigo_usado: linha?.codigo_usado ?? null, preco: linha?.preco ?? null, sem_nota: linha?.sem_nota ?? false, em: agora, por: eu.id },
      { bling_id: outraId, chave, situacao: sobra > 0 ? "ok" : "falta", origem: sobra > 0 ? "Estoque" : null, guardada: sobra > 0 ? sobra : null, codigo_usado: null, preco: null, sem_nota: false, em: agora, por: eu.id },
    ], { onConflict: "bling_id,chave" });
    if (error) throw new Error(error.message);
    await anotarFalta(admin, id, chave, false);
    await registrar(admin, primeiro(eu.nome), `${p.nome}: veio da sacola da OS ${outra.n}`, { id, chave });
    await registrar(admin, primeiro(eu.nome), `${p.nome}: foi para a OS ${o.n}, que sai antes`, { id: outraId, chave });
    if (dentroDoCorte(outra, of.entrada)) await porNoLote(admin, await loteQueRecebe(admin, eu.id), [{ bling_id: outraId, chave, codigo: q.codigo, nome: q.nome, marca: outra.marca, qtd: leva }]);
    return { ok: `Peça passada para a OS ${o.n}. A OS ${outra.n} precisa de outra.` };
  });
}

/** O número volta a ficar livre. Só com a sacola vazia: com peça dentro, primeiro desfaz a peça (gestor, 26/12). */
export async function liberarSacola(id: number): Promise<R> {
  return agir(async ({ eu, admin, os }) => {
    const o = os(id);
    if (o.sacola == null) return { ok: `A OS ${o.n} já está sem sacola.` };
    if (!podeLiberarSacola(o)) throw new Aviso(`A sacola S${o.sacola} tem peça. Só dá para liberar a sacola vazia.`);
    const { error } = await admin.from("oficina_os").update({ sacola: null }).eq("bling_id", id).eq("sacola", o.sacola);
    if (error) throw new Error(error.message);
    await registrar(admin, primeiro(eu.nome), `Sacola S${o.sacola} liberada, estava vazia`, { id });
    return { ok: `Sacola S${o.sacola} liberada. Se o picking dela já foi impresso, jogue o papel fora.` };
  });
}

/** O PCP fechou a separação: sacola que ficou incompleta passa a Aguardando componentes no Bling. */
export async function fecharSeparacao(ids: number[]): Promise<R> {
  return agir(async ({ of }) => {
    const recados: string[] = [], mudou: string[] = [];
    for (const o of of.entrada.os.filter((x) => ids.includes(x.id) && deveAguardar(x)).slice(0, 30)) {
      // Desligado para esta OS: o quadro "Falta mudar no Bling" do painel já lembra.
      if (!mudaNoBling(of.entrada.regras, o.n, AGUARDANDO)) continue;
      const r = await trocarNoBling(of.entrada.regras, o, AGUARDANDO);
      if (r) recados.push(`OS ${o.n}: ${r}`); else mudou.push(o.n);
    }
    if (recados.length) return { erro: recados.join(" ") };
    return mudou.length ? { ok: `No Bling, ${mudou.length > 1 ? "as OS" : "a OS"} ${mudou.join(", ")} ${mudou.length > 1 ? "passaram" : "passou"} para "${AGUARDANDO}".` } : {};
  });
}

// ───────────── mandar para a oficina ─────────────

export type RMandar = R & { faltando?: { nome: string; texto: string }[]; /** Não é a vez dela: a pessoa confirma ou entrega a outra. */ foraDaVez?: string; id?: number };
/** O PCP digita o número da OS com a sacola pronta. Falta peça = mostra qual; liberar é decisão do PCP ou do gestor. */
export async function mandarParaOficina(numero: string, liberar = false, mesmoFora = false): Promise<RMandar> {
  return agir<RMandar>(async ({ eu, admin, of }) => {
    const n = numero.replace(/\D/g, "");
    if (!n) throw new Aviso("Digite o número da OS.");
    const o = of.entrada.os.find((x) => x.n === n && x.st !== "orcar");
    if (!o) throw new Aviso(`Não achei a OS ${n} entre as aprovadas.`);
    if (o.st === "congelada") throw new Aviso(`A OS ${n} está congelada: ${o.gelo!.motivo}. Descongele antes de entregar.`);
    if (o.st === "oficina") throw new Aviso(`A OS ${n} já está na oficina.`);
    if (o.st !== "separar") throw new Aviso(`A OS ${n} não está esperando ir para a oficina.`);
    if (o.esperaLavar) throw new Aviso(`A OS ${n} já foi mandada. Só falta lavar.`);
    const fora = mesmoFora || liberar ? "" : foraDaVez(o, montarQuadro(of.entrada));
    if (fora) return { id: o.id, foraDaVez: fora };
    if (baixaNativa(of.entrada.regras, n)) {
      // Com a baixa nativa, a sacola e a situação só andam depois de o estoque ser conferido no Bling.
      await avisarDivergencias(admin, primeiro(eu.nome), of, [o]).catch((e) => console.error("oficina divergência", e instanceof Error ? e.message : e));
      if (await pedirEntrega(admin, o, eu) === "pedida") return { ok: `OS ${n}: pedi a baixa do estoque no Bling. Ela vai para a oficina quando a baixa for conferida, em cerca de 1 minuto.` };
    }
    const f = faltam(o);
    if (f.length && !o.semPecaOk && !liberar) return { id: o.id, faltando: f.map((p) => ({ nome: p.nome, texto: situacaoDaPeca(p, of.entrada.agora) })) };
    // Mandar também fecha a sacola: divergência que ficou anotada vai agora. Falha do Bling não prende a máquina.
    await avisarDivergencias(admin, primeiro(eu.nome), of, [o]).catch((e) => console.error("oficina divergência", e instanceof Error ? e.message : e));
    const agora = new Date().toISOString();
    await gravarOs(admin, o.id, {
      na_oficina_em: agora, na_oficina_por: eu.id, sacola: null,
      ...(f.length ? { liberada_sem_peca_em: agora, liberada_sem_peca_por: eu.id } : {}),
    });
    await registrar(admin, primeiro(eu.nome), f.length ? `Mandada para a oficina sem ${f.map((p) => p.nome).join(", ")}` : "Sacola entregue na oficina", { id: o.id });
    await resumoParaPatricia(o);
    // Na mesma hora do envio, mesmo que ainda falte lavar (gestor, 25/12).
    const bling = filaDaSituacao(o.bling) === "aprovada" ? await trocarNoBling(of.entrada.regras, o, CONSERTAR) : "";
    const lembrete = bling ? ` ${bling}` : "";
    return { ok: `${o.limpa ? `OS ${n} na oficina.` : `OS ${n} anotada. Só falta lavar, e o Gabriel já vê na tela dele.`}${lembrete}` };
  });
}

/** Libera a montagem com peça a caminho (gestor ou PCP). A lavagem continua obrigatória. */
export async function liberarSemPeca(id: number): Promise<R> {
  return agir(async ({ os }) => (await mandarParaOficina(os(id).n, true)));
}

/** Não dá para executar, em qualquer momento (gestor, 25/12), até com o técnico trabalhando: guarda o motivo, manda a sacola para "Sacolas a desfazer" e avisa o comercial. */
export async function marcarImpedida(id: number, motivo: string, texto: string): Promise<R> {
  return agir(async ({ eu, admin, of, os }) => {
    const o = os(id), m = MOTIVOS_IMPEDIDA.find((x) => x === motivo), t = texto.trim().slice(0, 500);
    if (!podeImpedir(o.st)) throw new Aviso(`A OS ${o.n} já foi concluída, é de remontagem ou já está impedida.`);
    if (!m) throw new Aviso("Escolha o motivo.");
    if (!t) throw new Aviso("Escreva em uma frase o que aconteceu. O comercial vai ler.");
    await exigirSemPedido(admin, id);
    const agora = new Date().toISOString(), compradas = o.pecas.filter((p) => p.sit === "comprada").map((p) => p.nome);
    const soltas = (await pecasGuardadas(admin, id)).map((g) => o.pecas.find((p) => p.chave === g)?.nome ?? g);
    const checar = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
    // O que ainda não foi comprado sai do lote; o que já foi comprado chega e vai para o estoque.
    const { data: tirados, error } = await admin.from("compras_itens").update({ situacao: "tirada" }).eq("bling_id", id).in("situacao", ["cotando", "marcus"]).select("lote_id");
    checar(error);
    for (const l of new Set((tirados ?? []).map((x) => Number(x.lote_id)))) await fecharSeAcabou(admin, l);
    checar((await admin.from("oficina_trabalhos").update({ fim: agora, resultado: "parou", motivo: IMPEDIDA, texto: t, resolvido_em: agora, resolvido_por: eu.id }).eq("bling_id", id).is("fim", null)).error);
    // O que está na sacola fica registrado até o PCP confirmar a volta ao estoque ("Sacolas a desfazer").
    checar((await admin.from("oficina_pecas").delete().eq("bling_id", id).neq("situacao", "ok")).error);
    checar((await admin.from("oficina_trabalhos").update({ resolvido_em: agora, resolvido_por: eu.id, solucao: `${IMPEDIDA}: ${t}` }).eq("bling_id", id).eq("resultado", "parou").is("resolvido_em", null)).error);
    await gravarOs(admin, id, { ...(soltas.length ? {} : { sacola: null }), na_oficina_em: null, na_oficina_por: null, liberada_sem_peca_em: null, liberada_sem_peca_por: null, prioridade: false });
    await registrar(admin, primeiro(eu.nome), `Impedida: ${m}. ${t}${soltas.length ? ` A devolver ao estoque: ${soltas.join(", ")}.` : ""}`, { id });
    const bling = await trocarNoBling(of.entrada.regras, o, IMPEDIDA);
    await avisarEquipe("consultor", `OS ${o.n}, ${o.maq}, ${o.cli}: IMPEDIDA, não dá para executar. ${m}: ${t} Fale com o cliente.`, { os: o.n, id });
    return { ok: `OS ${o.n} impedida. O comercial foi avisado.${soltas.length ? " A sacola foi para \"Sacolas a desfazer\": confirme lá a volta das peças." : ""}${compradas.length ? ` Já comprada, vai para o estoque: ${compradas.join(", ")}.` : ""}${bling ? ` ${bling}` : ""}` };
  });
}

/** O cliente espera o orçamento na loja: prioridade zero, só hoje. Não tira ninguém do que já começou. */
export async function marcarNaLoja(id: number, sim: boolean): Promise<R> {
  return agir(async ({ eu, admin, os }) => {
    const o = os(id);
    if (o.st !== "orcar") throw new Aviso(`A OS ${o.n} não está mais a orçar.`);
    const { error } = await admin.from("oficina_os").upsert({ bling_id: id, na_loja_em: sim ? new Date().toISOString() : null, atualizado_em: new Date().toISOString() }, { onConflict: "bling_id" });
    if (error) throw error.code === "PGRST204" ? new Aviso("Falta rodar o SQL do cliente na loja no Supabase.") : new Error(error.message);
    await registrar(admin, primeiro(eu.nome), sim ? "Cliente esperando o orçamento na loja: vai na frente" : "Cliente não está mais esperando na loja", { id });
    return { ok: sim ? `OS ${o.n} é a próxima a orçar. Quem já começou um serviço termina antes.` : `OS ${o.n} voltou à ordem normal.` };
  });
}

// ───────────── congelar ─────────────

/** Sem `confirmar`, só confere e conta o risco para a data combinada. Serve também para mudar o dia ou o motivo. */
export async function congelarOs(id: number, ate: string | null, motivo: string, confirmar: boolean): Promise<R & { risco?: string }> {
  return agir<R & { risco?: string }>(async ({ eu, admin, of, osQualquer }) => {
    const o = osQualquer(id);
    if (of.semGelo) throw new Aviso("Falta rodar o SQL do congelamento no Supabase.");
    if (!confirmar) { const { risco } = await conferirGelo(admin, of, o, ate, motivo); if (risco) return { risco }; }
    return { ok: await congelar(admin, of, o, ate, motivo, eu) };
  });
}
export async function descongelarOs(id: number): Promise<R> {
  return agir(async ({ eu, admin, osQualquer }) => ({ ok: await descongelar(admin, osQualquer(id), eu) }));
}

// ───────────── baixa nativa no Bling ─────────────

/** O conserto não vai mais acontecer assim: as peças voltaram da oficina, todas conferidas, e a OS volta para Orçada. */
export async function voltarParaOrcada(id: number, conferidas: number[], motivo: string): Promise<R> {
  return agir(async ({ eu, admin, of, os }) => {
    const o = os(id), t = motivo.trim().slice(0, 300), b = await baixaValendo(admin, id);
    if (!b) throw new Aviso(`A OS ${o.n} não tem baixa feita pelo sistema. Devolva pela tela do Bling.`);
    if (o.st !== "oficina" && o.st !== "parada") throw new Aviso(`A OS ${o.n} está em "${o.bling}". Só volta para Orçada antes de Serviço concluído.`);
    if (of.entrada.emCurso.some((c) => c.id === id)) throw new Aviso(`O técnico está com a OS ${o.n} aberta. Pare o trabalho antes de devolver as peças.`);
    const faltou = b.itens.filter((i) => !conferidas.includes(i.produto));
    if (faltou.length) throw new Aviso(`Confira todas as peças na mão. Falta: ${faltou.map((i) => i.codigo || i.nome).join(", ")}. O Bling só devolve a lista inteira.`);
    if (!t) throw new Aviso("Escreva em uma frase por que a OS volta para Orçada.");
    await exigirSemPedido(admin, id);
    const r = await pedirDevolucao(admin, o, eu, t, true);
    return { ok: r === "pedida" ? `OS ${o.n}: pedi a devolução no Bling. Ela volta para Orçada quando o estoque for conferido.` : `OS ${o.n}: pedido enviado ao gestor. Nada muda até ele autorizar.` };
  });
}
const feito = (b: Baixa, t: string): R => ({ ok: `OS ${b.numero}: ${t}` });
/** Só o gestor autoriza devolver ao estoque. */
export async function autorizarDevolucao(pedido: number, sim: boolean): Promise<R> {
  return agir(async ({ eu, admin }) => {
    if (eu.perfil !== "gestor") throw new Aviso("Só o gestor autoriza a devolução.");
    return feito(await decidirDevolucao(admin, pedido, sim, primeiro(eu.nome)), sim ? "autorizada, o robô já vai devolver." : "não autorizada. Nada mudou.");
  });
}
export async function conferirBaixaDeNovo(pedido: number): Promise<R> {
  return agir(async ({ eu, admin }) => feito(await olharDeNovo(admin, pedido, primeiro(eu.nome)), "o robô vai só olhar a OS no Bling, sem lançar nada."));
}
export async function resolverBaixa(pedido: number, aconteceu: boolean, nota: string): Promise<R> {
  return agir(async ({ eu, admin }) => {
    const t = nota.trim().slice(0, 300);
    if (!t) throw new Aviso("Escreva o que você viu no Bling.");
    return feito(await resolverNaMao(admin, pedido, aconteceu, primeiro(eu.nome), t), "anotado com o seu nome.");
  });
}

// ───────────── sacolas a desfazer ─────────────

async function pecasGuardadas(admin: Ctx["admin"], id: number): Promise<string[]> {
  const { data, error } = await admin.from("oficina_pecas").select("chave").eq("bling_id", id).eq("situacao", "ok");
  if (error) throw new Error(error.message);
  return (data ?? []).map((g) => String(g.chave));
}
async function acharSacola(of: Oficina, id: number) {
  const s = (await carregarSacolas(of)).find((x) => x.id === id);
  if (!s) throw new Aviso("Esta sacola já foi desfeita ou a OS voltou para a fila. Atualize a tela.");
  return s;
}
/** O PCP conferiu: as marcadas voltaram ao estoque principal. O que não voltou exige explicação e vai para a Patricia. */
export async function desfazerSacola(id: number, voltaram: string[], nota: string): Promise<R> {
  return agir(async ({ eu, admin, of }) => {
    const s = await acharSacola(of, id), t = nota.trim().slice(0, 300), nome = s.sacola != null ? `Sacola S${s.sacola}` : "Peças que estavam na oficina";
    const ok = s.pecas.filter((p) => voltaram.includes(p.chave)), nao = s.pecas.filter((p) => !voltaram.includes(p.chave));
    if (nao.length && !t) throw new Aviso(`Marque ${nao.map((p) => p.nome).join(", ")} ou conte o que houve.`);
    await exigirSemPedido(admin, id);
    const lista = (l: typeof ok) => l.map((p) => `${p.codigo} ${p.nome}`).join(", ");
    // Primeiro a peça, depois o número: se algo falhar no meio, a sacola continua na lista ou vazia, nunca some com peça.
    const { error } = await admin.from("oficina_pecas").delete().eq("bling_id", id).in("chave", s.pecas.map((p) => p.chave));
    if (error) throw new Error(error.message);
    await gravarOs(admin, id, { sacola: null });
    await registrar(admin, primeiro(eu.nome), `${nome}: desfeita.${ok.length ? ` De volta ao estoque: ${lista(ok)}.` : ""}${nao.length ? ` Não voltou: ${lista(nao)}. ${t}` : ""}`, { id });
    if (nao.length) await avisarEquipe("patricia", `OS ${s.n}: ao desfazer a sacola, não voltou ao estoque: ${lista(nao)}. ${primeiro(eu.nome)} disse: ${t} Confira o saldo.`, { os: s.n, id });
    // O estoque desta OS foi baixado pelo robô: peça de volta na prateleira também precisa voltar ao saldo do Bling.
    let bling = "";
    if (await baixaValendo(admin, id)) {
      if (nao.length) { bling = " No Bling o estoque continua baixado, porque ele só devolve a lista inteira."; await avisarEquipe("patricia", `OS ${s.n}: voltaram ao estoque ${lista(ok) || "nenhuma peça"}, mas no Bling a baixa da OS continua inteira. Acerte o saldo.`, { os: s.n, id }); }
      else bling = await pedirDevolucao(admin, { id, n: s.n }, eu, `Sacola desfeita, OS em ${s.situacao}`, false).then((r) => (r === "pedida" ? " Pedi a devolução ao estoque do Bling." : " A devolução ao estoque do Bling espera o gestor autorizar.")).catch((e) => ` ${e instanceof AvisoBaixa ? e.message : "Não consegui pedir a devolução no Bling."} O estoque continua baixado no Bling.`);
    }
    return { ok: `OS ${s.n}: ${s.sacola != null ? `sacola S${s.sacola} desfeita e livre.` : "peças de volta ao estoque."}${nao.length ? " A Patricia foi avisada do que faltou." : ""}${bling}` };
  });
}
/** A OS andou direto no Bling e as peças foram para a máquina: só o número da sacola fica livre. */
export async function sacolaUsada(id: number): Promise<R> {
  return agir(async ({ eu, admin, of }) => {
    const s = await acharSacola(of, id);
    if (s.semUso) throw new Aviso(`A OS ${s.n} está em "${s.situacao}": as peças precisam voltar ao estoque.`);
    await gravarOs(admin, id, { sacola: null });
    await registrar(admin, primeiro(eu.nome), `Sacola S${s.sacola}: as peças foram usadas no conserto`, { id });
    return { ok: `Sacola S${s.sacola} livre.` };
  });
}

// ───────────── dados da OS que são só nossos ─────────────

export async function salvarHoraSaida(id: number, texto: string): Promise<R> {
  return agir(async ({ eu, admin, osQualquer }) => {
    const o = osQualquer(id), t = texto.trim();
    const m = t.match(/^(\d{1,2})(?:[:h](\d{2})?)?$/i);
    if (t && (!m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59)) throw new Aviso("Escreva a hora assim: 10h ou 10:30.");
    await gravarOs(admin, id, { saida_minuto: m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : null });
    await registrar(admin, primeiro(eu.nome), m ? `Hora de saída: ${t}` : "Hora de saída apagada", { id });
    return { ok: `Hora de saída da OS ${o.n} salva.` };
  });
}

export type Obs = { id: number; texto: string; autor: string; em: string };
export async function lerObs(id: number): Promise<Obs[]> {
  await exigirOficina();
  const { data } = await clienteAdmin().from("oficina_obs_pcp").select("id, texto, autor, em").eq("bling_id", id).is("apagada_em", null).order("em", { ascending: false }).limit(50);
  return (data ?? []) as Obs[];
}
export async function salvarObs(id: number, texto: string): Promise<R> {
  return agir(async ({ eu, admin, osQualquer }) => {
    osQualquer(id);
    const t = texto.trim().slice(0, 1000);
    if (!t) throw new Aviso("Escreva a observação.");
    const { error } = await admin.from("oficina_obs_pcp").insert({ bling_id: id, texto: t, autor: primeiro(eu.nome) });
    if (error) throw new Error(error.message);
    return { ok: "Observação salva." };
  });
}
export async function apagarObs(obsId: number): Promise<R> {
  return agir(async ({ admin }) => {
    await admin.from("oficina_obs_pcp").update({ apagada_em: new Date().toISOString() }).eq("id", obsId);
    return { ok: "Observação apagada." };
  });
}

// ───────────── sugestões e prazo ─────────────

export async function avisarConsultor(id: number): Promise<R> {
  return agir(async ({ admin, of, osQualquer }) => {
    const o = osQualquer(id), q = montarQuadro(of.entrada);
    const fim = q.pl.os.get(id)?.m?.e ?? q.pj.os.get(id)?.m?.e, c = conferirPrazo(o, q);
    const texto = o.saida
      ? `OS ${o.n}, ${o.maq}, ${o.cli}: não fica pronta no prazo (${textoSaida(o, of.entrada.agora)}).${fim ? ` Fica pronta ${quando(fim, of.entrada.agora)}.` : ""}${c && !c.possivel ? ` Primeira saída possível: ${nomeDia(c.dia, diaDe(of.entrada.agora))}.` : ""} Combine a nova data com o cliente e mude a data no Bling.`
      : `OS ${o.n}, ${o.maq}, ${o.cli}: está aprovada sem data de saída. Combine com o cliente e ponha a Data prevista no Bling.`;
    const quem = await avisarEquipe("consultor", texto, { os: o.n, id });
    if (!quem.length) throw new Aviso("Não consegui avisar pela Chavinha. Tente de novo.");
    await admin.from("oficina_sugestoes").upsert({ chave: chaveAviso(id, o.saida), avisada_em: new Date().toISOString() }, { onConflict: "chave" });
    await registrar(admin, "BSH Flow", `Avisado sobre o prazo: ${quem.join(", ")}`, { id });
    return { ok: `${quem.join(" e ")} recebeu o aviso na Chavinha.` };
  });
}

/** Venda nova ou data mudada que faria um cliente esperar: quem decide é o gestor (26/12). */
export async function decidirPrazo(id: number, decisao: "seguir" | "alterar"): Promise<R> {
  return agir(async ({ eu, admin, of, os }) => {
    if (eu.perfil !== "gestor") throw new Aviso("Com cliente esperando, quem decide é o Marcus. Ele já recebeu o aviso.");
    const o = os(id), c = of.chegadas.get(id);
    if (!c) return { ok: `A OS ${o.n} já está na programação. Não precisa decidir.` };
    if (decisao === "seguir") {
      await gravarOs(admin, id, { prazo_decidido_em: new Date().toISOString(), prioridade: true });
      await registrar(admin, primeiro(eu.nome), `Aceitar a data mesmo assim${c.esperam.length ? `, espera o cliente da ${c.esperam.map((a) => a.n).join(", ")}` : ""}`, { id });
      for (const a of c.esperam.slice(0, 5)) await avisarEquipe("consultor", `OS ${a.n} vai atrasar, porque a OS ${o.n} passou na frente. Combine nova data com o cliente.`, { os: a.n, id: a.id });
      return { ok: `OS ${o.n} segue na frente.${c.esperam.length ? " Os consultores foram avisados." : ""}` };
    }
    const dia = nomeDia(c.dia, diaDe(of.entrada.agora));
    await gravarOs(admin, id, { prazo_decidido_em: new Date().toISOString(), prazo_proposto: paraIso(c.dia * 1440 + 540) });
    await registrar(admin, primeiro(eu.nome), `Nova saída proposta: ${dia} 9h`, { id });
    const quem = await avisarEquipe("consultor", `OS ${o.n}, ${o.maq}, ${o.cli}: ${textoSaida(o, of.entrada.agora)} não é possível. A primeira saída possível é ${dia} às 9h. Combine com o cliente e mude a Data prevista no Bling.`, { os: o.n, id });
    return { ok: `${quem.join(" e ") || "O consultor"} vai combinar ${dia} às 9h com o cliente. A data muda aqui quando mudar no Bling.` };
  });
}

/** "Comprar" da sugestão: lote urgente só desta OS. Devolve o lote para a tela abrir. */
export async function compraUrgente(id: number): Promise<R & { lote?: number }> {
  return agir<R & { lote?: number }>(async ({ eu, admin, os }) => {
    const o = os(id);
    const naLista = o.pecas.find((p) => p.sit === "cotando" && p.lote);
    const comprar = o.pecas.filter((p) => p.sit === "falta");
    if (!comprar.length) return naLista ? { lote: naLista.lote!, ok: `Abrindo o lote ${naLista.lote}.` } : { erro: "Não há peça a comprar nesta OS." };
    const lote = await criarLote(admin, eu.id, true);
    // Com parte já na sacola, compra só o que falta (26/12/2026).
    await porNoLote(admin, lote, comprar.map((p) => ({ bling_id: id, chave: p.chave, codigo: p.codigo, nome: p.nome, marca: o.marca, qtd: falta(p) })));
    await registrar(admin, primeiro(eu.nome), `Lote urgente ${lote} aberto`, { id, lote });
    return { lote, ok: `Lote urgente ${lote} aberto.` };
  });
}

export async function lembrarMarcus(lote: number): Promise<R> {
  return agir(async ({ eu }) => {
    const quem = await avisarEquipe("gestores", `${primeiro(eu.nome)} lembra: a compra ${lote} espera a sua avaliação na Gerência.`, { tela: `/gerencia/compras?lote=${lote}` });
    return { ok: quem.length ? "Marcus lembrado pela Chavinha." : "Não consegui avisar agora." };
  });
}

/**
 * Chamada pelo painel aberto, a cada minuto: sugestão urgente sem atendimento há 1 hora de loja aberta vira aviso ao
 * gestor na Chavinha, uma vez só.
 */
async function cobrarSacolas(admin: Ctx["admin"], of: Oficina): Promise<void> {
  const velhas = (await carregarSacolas(of)).filter((s) => s.horas >= 24);
  if (!velhas.length) return;
  // Uma mensagem por dia, com todas; só quem gravar a chave avisa.
  const { data } = await admin.from("oficina_sugestoes").upsert({ chave: `sacolas:${new Date(diaDe(of.entrada.agora) * 86400000).toISOString().slice(0, 10)}` }, { onConflict: "chave", ignoreDuplicates: true }).select("chave");
  if (!data?.length) return;
  const texto = (l: typeof velhas) => `Sacola esperando voltar ao estoque:\n${l.slice(0, 15).map((s) => `${s.sacola != null ? `S${s.sacola}, ` : ""}OS ${s.n}: ${s.pecas.length} peça${s.pecas.length > 1 ? "s" : ""}, há ${Math.floor(s.horas / 24)} dia${s.horas < 48 ? "" : "s"}`).join("\n")}`;
  await avisarEquipe("pcp", texto(velhas), { tela: "/pcp/sacolas" });
  const esquecidas = velhas.filter((s) => s.horas >= 72);
  if (esquecidas.length) await avisarEquipe("gestores", texto(esquecidas), { tela: "/pcp/sacolas" });
}
export async function vigiarSugestoes(): Promise<void> {
  await exigirOficina();
  try {
    const { of, q } = await quadroDaOficina();
    if (of.semSql || of.erro) return;
    // Fora do horário da oficina ninguém atende: não conta.
    const p = of.entrada.equipe.find((x) => x.papel === "tecnico");
    if (!p || !janelas(p, diaDe(of.entrada.agora), of.entrada.cal).some(([a, b]) => of.entrada.agora >= a && of.entrada.agora < b)) return;
    const admin = clienteAdmin();
    await cobrarSacolas(admin, of).catch((e: unknown) => console.error("oficina sacolas", e instanceof Error ? e.message : e));
    const urg = sugerir(q, new Set(of.avisadas)).filter((s) => s.urgente).slice(0, 10);
    const chaves = urg.map((s) => `${s.acao}#${s.id}`);
    const { data: guardadas } = await admin.from("oficina_sugestoes").select("chave, vista_em, avisada_em").like("chave", "%#%");
    const velhas = (guardadas ?? []).filter((g) => !chaves.includes(g.chave as string)).map((g) => g.chave as string);
    if (velhas.length) await admin.from("oficina_sugestoes").delete().in("chave", velhas);
    const novas = chaves.filter((c) => !(guardadas ?? []).some((g) => g.chave === c));
    if (novas.length) await admin.from("oficina_sugestoes").upsert(novas.map((chave) => ({ chave })), { onConflict: "chave", ignoreDuplicates: true });
    const paradas: typeof urg = [];
    for (const s of urg) {
      const g = (guardadas ?? []).find((x) => x.chave === `${s.acao}#${s.id}`);
      if (!g || g.avisada_em || minutosComerciais(Date.parse(g.vista_em as string), Date.now(), of.entrada.cal.feriados) < 60) continue;
      // Só quem conseguir marcar avisa: duas telas abertas não mandam duas mensagens.
      const { data: meu } = await admin.from("oficina_sugestoes").update({ avisada_em: new Date().toISOString() }).eq("chave", g.chave).is("avisada_em", null).select("chave");
      if (meu?.length) paradas.push(s);
    }
    // Uma mensagem só, mesmo com várias OS: aviso demais ninguém lê.
    if (paradas.length) await avisarEquipe("gestores", `Há mais de 1 hora sem atendimento no PCP:\n${paradas.map((s) => `OS ${s.n}: ${s.texto}`).join("\n")}`, { os: paradas.length === 1 ? paradas[0].n : null, tela: "/pcp" });
  } catch (e) {
    console.error("oficina vigia", e instanceof Error ? e.message : e);
  }
}

/** "Entendi" em O que mudou: as novidades vistas saem da tela desta pessoa. */
export async function entendiNovidades(ate: string): Promise<R> {
  const eu = await exigirOficina(), t = Date.parse(ate);
  if (!Number.isFinite(t) || t > Date.now() + 60_000) return { erro: "Atualize a tela e tente de novo." };
  // 1 ms a mais: o banco guarda a hora com mais casas do que a tela.
  const { error } = await clienteAdmin().from("programacao_visto").upsert({ usuario_id: eu.id, visto_em: new Date(t + 1).toISOString() }, { onConflict: "usuario_id" });
  if (error) return { erro: "Não consegui guardar agora. Tente de novo." };
  revalidatePath("/pcp", "layout");
  return {};
}

// ───────────── falta (tela do técnico; na Programação, programacao/acoes.ts) ─────────────

export async function marcarFalta(pessoa: string, dia: string, motivo: string): Promise<R> {
  return agir(async ({ eu, admin, of }) => {
    const p = of.entrada.equipe.find((x) => x.id === pessoa);
    if (!p && pessoa !== "loja") throw new Aviso("Escolha quem não vem.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || diaDoIso(dia) < diaDe(of.entrada.agora) || diaDoIso(dia) > diaDe(of.entrada.agora) + 90) throw new Aviso("Escolha um dia de hoje em diante.");
    const { error } = await admin.from("oficina_ausencias").upsert({ pessoa, dia, motivo: motivo.trim().slice(0, 200) || "não informado", por: eu.id, ...(of.semProgramacao ? {} : { de_min: null, ate_min: null }) }, { onConflict: "pessoa,dia" });
    if (error) throw new Error(error.message);
    const nome = p?.nome ?? "Loja fechada", d = nomeDia(diaDoIso(dia), diaDe(of.entrada.agora));
    await registrar(admin, primeiro(eu.nome), `${nome}: ${p ? "não vem" : ""} ${d}. ${motivo}`.trim());
    return { ok: p ? `${nome} não vem ${d}. O trabalho já foi redistribuído.` : `Loja fechada ${d}. O trabalho já foi redistribuído.` };
  });
}
export async function desfazerFalta(pessoa: string, dia: string): Promise<R> {
  return agir(async ({ admin }) => { await admin.from("oficina_ausencias").delete().eq("pessoa", pessoa).eq("dia", dia); return { ok: "Desfeito." }; });
}

// ───────────── trabalho dos técnicos ─────────────

export async function comecar(id: number, t: Tipo, pessoa: string): Promise<R> {
  return agir(async ({ eu, admin, of, os }) => {
    const o = os(id), p = of.entrada.equipe.find((x) => x.id === pessoa), st = { o: "orcar", m: "oficina", l: "separar", r: "remontar" }[t];
    if (t === "m") await exigirSemPedido(admin, id);
    if (!p || o.st !== st || (t === "l" && o.limpa)) throw new Aviso(`A OS ${o.n} não está liberada para isso agora. Atualize a tela.`);
    if (t === "r" && !o.taxaOk) throw new Aviso(`A OS ${o.n} está sem a taxa de análise no Bling. Não remonte: o consultor registra o pagamento ou libera sem pagamento no Resumo da OS.`);
    if (t === "r" && esperaRemontar(o, of.entrada.agora)) throw new Aviso(`A OS ${o.n} está sem data para o cliente buscar. Não remonte: o consultor coloca a data primeiro.`);
    if (t === "m" && p.papel === "auxiliar" && !janelas(p, diaDe(of.entrada.agora), of.entrada.cal, "m").length) throw new Aviso(`${p.nome} só monta no sábado.`);
    const { error } = await admin.from("oficina_trabalhos").insert({ bling_id: id, tipo: t, pessoa, por: eu.id });
    if (error?.code === "23505") throw new Aviso(of.entrada.emCurso.some((c) => c.pessoa === pessoa) ? `${p.nome} já está com outra máquina. Termine ou pare antes.` : `A OS ${o.n} já está com outra pessoa.`);
    // Congelada depois que esta tela abriu: o banco não deixa começar.
    if (/OS congelada/.test(error?.message ?? "")) throw new Aviso(`A OS ${o.n} acabou de ser congelada no PCP. Não comece.`);
    if (error) throw new Error(error.message);
    await registrar(admin, p.nome, { o: "Começou o orçamento", m: "Começou a montagem", l: "Começou a lavar", r: "Começou a remontar" }[t], { id });
    return { ok: `OS ${o.n} começou.` };
  });
}

export async function terminar(id: number, t: Tipo, pessoa: string, m: { testou?: boolean; faltaram?: string[]; local?: string } = {}): Promise<R> {
  return agir(async ({ eu, admin, of, os }) => {
    const o = os(id), p = of.entrada.equipe.find((x) => x.id === pessoa);
    if (!p) throw new Aviso("Pessoa inválida.");
    if (o.st !== { o: "orcar", m: "oficina", l: "separar", r: "remontar" }[t]) throw new Aviso(`A OS ${o.n} já mudou de fase. Atualize a tela.`);
    if (t === "m") {
      await exigirSemPedido(admin, id);
      const f = o.pecas.filter((x) => x.sit !== "ok" && x.sit !== "");
      if (f.length) throw new Aviso(`Ainda falta ${f.map((x) => x.nome).join(", ")}. Só dá para terminar com a peça.`);
      if (!m.testou) throw new Aviso("Marque que a máquina foi testada.");
    }
    const agora = new Date().toISOString(), faltaram = (m.faltaram ?? []).map((a) => String(a).slice(0, 100)).slice(0, 20);
    const { data: aberto } = await admin.from("oficina_trabalhos").update({ fim: agora, resultado: "terminou", acessorios: faltaram.length ? { faltaram } : null })
      .eq("bling_id", id).eq("tipo", t).is("fim", null).select("id");
    if (!aberto?.length) await admin.from("oficina_trabalhos").insert({ bling_id: id, tipo: t, pessoa, inicio: agora, fim: agora, resultado: "terminou", acessorios: faltaram.length ? { faltaram } : null, por: eu.id });

    if (t === "l") {
      await gravarOs(admin, id, { lavada_em: agora, lavada_por: p.nome });
      await registrar(admin, p.nome, "Máquina limpa", { id });
      if (o.esperaLavar) await avisarEquipe("pcp", `OS ${o.n} está limpa e já entrou na montagem.`, { os: o.n, tela: "/pcp/programacao" });
      return { ok: o.esperaLavar ? `OS ${o.n} limpa. Já entrou na montagem.` : `OS ${o.n} limpa.` };
    }
    if (t === "o") {
      await registrar(admin, p.nome, "Terminou o orçamento", { id });
      return { ok: `OS ${o.n}: orçamento terminado. Ponha as peças no Bling e mude para Orçada.` };
    }
    const local = (m.local ?? "").trim().slice(0, 20);
    if (t === "r" && !local) throw new Aviso("Diga onde a máquina foi guardada.");
    await gravarOs(admin, id, { terminada_em: agora, terminada_por: p.nome, sacola: null, ...(t === "r" ? { local } : {}) });
    await registrar(admin, p.nome, t === "r" ? `Remontada, guardada em ${local}` : "Conserto pronto e testado", { id });
    // O BSH Flow é a fonte do lugar da máquina (gestor, 01/01/2027).
    if (t === "r") await mudarLocal(id, local, { id: eu.id, nome: p.nome }).catch((e) => console.error("local da máquina", e instanceof Error ? e.message : e));
    const nome = t === "r" ? "Remontado sem conserto" : "Serviço concluído";
    const bling = await trocarNoBling(of.entrada.regras, o, nome);
    if (t === "m") await avisarEquipe("consultor", `OS ${o.n}, ${o.maq}, ${o.cli}: está pronta e testada.${bling ? ` ${bling}` : ""} O cliente ainda não foi avisado.`, { os: o.n, id });
    if (faltaram.length) {
      const texto = `OS ${o.n}: faltou devolver ${faltaram.join(", ")}. Veja antes de o cliente chegar.`;
      await avisarEquipe("consultor", texto, { os: o.n, id });
      await avisarEquipe("pcp", texto, { os: o.n });
    }
    return { ok: `OS ${o.n} pronta.${bling ? ` ${bling}` : ""}` };
  });
}

export async function parar(id: number, t: Tipo, pessoa: string, m: { motivo: string; texto: string; peca?: string | null }): Promise<R> {
  return agir(async ({ eu, admin, of, os }) => {
    const o = os(id), p = of.entrada.equipe.find((x) => x.id === pessoa), motivo = MOTIVOS_PARADA.find((x) => x === m.motivo), texto = m.texto.trim().slice(0, 1000);
    if (!p || t !== "m" || o.st !== "oficina") throw new Aviso("Só dá para parar uma montagem em andamento.");
    if (!motivo) throw new Aviso("Escolha o motivo.");
    if (MOTIVO_COM_PECA.has(motivo) && !o.pecas.some((x) => x.chave === m.peca)) throw new Aviso("Escolha a peça.");
    if (!texto) throw new Aviso("Conte em uma frase o que aconteceu.");
    const agora = new Date().toISOString(), campos = { fim: agora, resultado: "parou", motivo, texto, peca_chave: MOTIVO_COM_PECA.has(motivo) ? m.peca : null };
    const { data } = await admin.from("oficina_trabalhos").update(campos).eq("bling_id", id).eq("tipo", "m").is("fim", null).select("id");
    if (!data?.length) await admin.from("oficina_trabalhos").insert({ bling_id: id, tipo: "m", pessoa, inicio: agora, por: eu.id, ...campos });
    await registrar(admin, p.nome, `Parou: ${motivo}. ${texto}`, { id, chave: campos.peca_chave ?? null });
    await avisarEquipe("pcp", `OS ${o.n} parou com ${p.nome}: ${motivo.toLowerCase()}. ${texto}`, { os: o.n, tela: "/pcp/parados" });
    return { ok: "Conserto parado. O PCP foi avisado." };
  });
}

/** O coordenador viu a pausa e é falta de peça: sai da oficina e vai para o PCP. */
export async function pausaFaltaPeca(id: number, chave: string): Promise<R> {
  return agir(async ({ eu, admin, os }) => {
    const o = os(id), p = o.pecas.find((x) => x.chave === chave);
    if (!o.parou) throw new Aviso("Este conserto não está mais parado.");
    if (!p) throw new Aviso("Escolha a peça que falta.");
    const { error } = await admin.from("oficina_trabalhos").update({ motivo: "Falta peça", peca_chave: p.chave }).eq("id", o.parou.trabalho);
    if (error) throw new Error(error.message);
    await registrar(admin, primeiro(eu.nome), `Pausa é falta de peça: ${p.nome}`, { id, chave: p.chave });
    await avisarEquipe("pcp", `OS ${o.n}: a pausa é por falta de peça, ${p.nome}. ${o.parou.texto}`.trim(), { os: o.n, tela: "/pcp/parados" });
    return { ok: `OS ${o.n} saiu do setor e foi para o PCP.` };
  });
}

/** Saída para um conserto parado: comprar outra peça, combinar nova data ou voltar para a oficina. */
export async function resolverParada(id: number, solucao: "comprar" | "data" | "voltar"): Promise<R & { lote?: number }> {
  return agir<R & { lote?: number }>(async ({ eu, admin, os }) => {
    const o = os(id), par = o.parou;
    if (!par) throw new Aviso("Este conserto não está mais parado.");
    const fechar = async (texto: string) => {
      await admin.from("oficina_trabalhos").update({ resolvido_em: new Date().toISOString(), resolvido_por: eu.id, solucao: texto }).eq("bling_id", id).eq("resultado", "parou").is("resolvido_em", null);
      await registrar(admin, primeiro(eu.nome), texto, { id, chave: par.peca });
    };
    if (solucao === "data") return avisarConsultor(id);
    if (solucao === "voltar") { await fechar("Resolvido, volta para a montagem"); return { ok: `OS ${o.n} voltou para a montagem.` }; }
    const p = o.pecas.find((x) => x.chave === par.peca);
    if (!p) throw new Aviso("Esta parada não tem peça para comprar.");
    if (p.sit === "marcus" || p.sit === "comprada" || p.sit === "cotando") return { lote: p.lote ?? undefined, ok: `A peça já está no lote ${p.lote}.` };
    // Só parte na sacola: a que está lá é boa, compra o resto. Senão, a peça toda precisa ser trocada.
    const parte = p.sit !== "ok" && p.tem > 0;
    if (!parte) await admin.from("oficina_pecas").upsert({ bling_id: id, chave: p.chave, situacao: "falta", origem: null, guardada: null, codigo_usado: null, preco: null, sem_nota: false, em: new Date().toISOString(), por: eu.id }, { onConflict: "bling_id,chave" });
    const lote = await criarLote(admin, eu.id, true);
    await porNoLote(admin, lote, [{ bling_id: id, chave: p.chave, codigo: p.codigo, nome: p.nome, marca: o.marca, qtd: parte ? falta(p) : p.qtd }]);
    await registrar(admin, primeiro(eu.nome), `${p.nome}: comprar outra, lote urgente ${lote}`, { id, chave: p.chave, lote });
    if (p.origem?.startsWith("Compra")) await avisarEquipe("patricia", `Devolver ao fornecedor: ${p.nome} (${p.codigo}), da OS ${o.n}. ${p.origem}. Motivo: ${par.motivo.toLowerCase()}.`, { os: o.n });
    return { lote, ok: `Lote urgente ${lote} aberto. Quando a peça chegar, toque em Voltar para a montagem.` };
  });
}
