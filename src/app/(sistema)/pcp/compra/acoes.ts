"use server";

import { anotarDoacao } from "@/lib/doadora-servidor";
import { revalidatePath } from "next/cache";
import { exigirOficina, type UsuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { chaveCodigo } from "@/lib/makita";
import { produtosPorCodigo } from "@/lib/cotacao-servidor";
import { avisarEquipe, carregarOficina, darSacola, registrar, type Oficina } from "@/lib/oficina-servidor";
import {
  carregarLotes, criarLote, dividirItem, fecharSeAcabou, loteQueRecebe, marcarFaltantes, pediuHoje, passarParaProximo, porNoLote, regraDeCompra, type Lote,
} from "@/lib/compras-servidor";
import {
  atende, cobertura, dividir, grupoDoItem, margemDasPecas, passaDoLimite, pronta, proximoNivel, reais, receber, respostas, textoPedido, valorDaLinha, type Atende, type Linha, type PecaComprada, type Regra,
} from "@/lib/compras";
import { kommoConfigurado } from "@/lib/kommo-api";
import { CONTATO_KOMMO_ENSAIO, pedidoKommo } from "@/lib/kommo-envio";
import { CONTATO_FORNECEDOR, enviarPedidoPeloKommo, PEDIDO_EM_TESTE } from "@/lib/pedido-kommo";
import { dentroDoCorte, falta, porSaida, textoSaida } from "@/lib/oficina";
import { chegou, comprou } from "@/lib/entradas-servidor";
import type { R } from "../acoes";

// Lista de compra do PCP (gestor, 25/12/2026). O pedido ao fornecedor NÃO sai sozinho: o sistema
// monta o texto e o PCP manda, copiando ou pelo Kommo com prévia e toque (26/12/2026). A compra só é liberada pelo gestor, dentro da Chavinha.

class Aviso extends Error {}
type Ctx = { eu: UsuarioAtual; admin: ReturnType<typeof clienteAdmin>; of: Oficina; r: Regra; lote: (id: number, situacao?: Lote["situacao"]) => Promise<Lote> };

async function agir<T extends R>(fn: (c: Ctx) => Promise<T>): Promise<T | { erro: string }> {
  const eu = await exigirOficina();
  try {
    const of = await carregarOficina();
    if (of.semSql) return { erro: "Falta rodar o SQL da Oficina no Supabase." };
    if (of.erro) return { erro: of.erro };
    const lote = async (id: number, situacao: Lote["situacao"] | undefined = "cotando") => {
      const [l] = Number.isSafeInteger(id) ? await carregarLotes(id) : [];
      if (!l) throw new Aviso("Não achei este lote. Atualize a tela.");
      if (l.situacao !== situacao) throw new Aviso(`O lote ${id} já mudou de fase. Atualize a tela.`);
      return l;
    };
    const res = await fn({ eu, admin: clienteAdmin(), of, r: regraDeCompra(of), lote });
    revalidatePath("/pcp", "layout");
    revalidatePath("/oficina", "layout");
    return res;
  } catch (e) {
    if (e instanceof Aviso) return { erro: e.message };
    console.error("compra acao", e instanceof Error ? e.message : e);
    return { erro: "Não consegui salvar agora. Tente de novo." };
  }
}
const primeiro = (nome: string) => nome.trim().split(" ")[0];
const checar = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
const acharLinha = (l: Lote, grupo: string): Linha => {
  const x = l.linhas.find((y) => y.grupo === grupo);
  if (!x) throw new Aviso("Esta peça não está mais no lote. Atualize a tela.");
  return x;
};

export async function novoLote(): Promise<R & { lote?: number }> {
  return agir<R & { lote?: number }>(async ({ eu, admin }) => ({ lote: await criarLote(admin, eu.id) }));
}

const paraItem = (o: Oficina["entrada"]["os"][number]) => o.pecas.filter((p) => p.sit === "falta")
  .map((p) => ({ bling_id: o.id, chave: p.chave, codigo: p.codigo, nome: p.nome, marca: o.marca, qtd: falta(p) }));

export async function osNoLote(id: number, osId: number, sim: boolean): Promise<R> {
  return agir(async ({ admin, of, r, lote }) => {
    const l = await lote(id);
    if (!sim) {
      checar((await admin.from("compras_itens").update({ situacao: "tirada" }).eq("lote_id", id).eq("bling_id", osId).eq("situacao", "cotando")).error);
      return { ok: "OS tirada do lote." };
    }
    const o = of.entrada.os.find((x) => x.id === osId);
    if (!o) throw new Aviso("Esta OS não está mais na oficina.");
    const n = await porNoLote(admin, l.id, paraItem(o), r);
    if (!n) throw new Aviso("Esta OS não tem peça livre para comprar. Ela pode estar em outro lote.");
    return { ok: `OS ${o.n} no lote ${id}.` };
  });
}
/** Pelo painel: põe as peças que faltam das OS marcadas no lote aberto. */
export async function comprarDasOs(ids: number[]): Promise<R & { lote?: number }> {
  return agir<R & { lote?: number }>(async ({ eu, admin, of, r }) => {
    const itens = of.entrada.os.filter((o) => ids.includes(o.id)).sort(porSaida).flatMap(paraItem);
    if (!itens.length) throw new Aviso("Nenhuma peça a comprar nestas OS. Separe primeiro e marque o que não tem.");
    const lote = await loteQueRecebe(admin, eu.id), n = await porNoLote(admin, lote, itens, r);
    return { lote, ok: `${n} peça${n === 1 ? "" : "s"} no lote ${lote}.` };
  });
}
export async function osDosProximosDias(id: number): Promise<R> {
  return agir(async ({ admin, of, r, lote }) => {
    await lote(id);
    const alvo = of.entrada.os.filter((o) => (o.st === "separar" || o.st === "oficina" || o.st === "parada") && dentroDoCorte(o, of.entrada)).sort(porSaida);
    const n = await porNoLote(admin, id, alvo.flatMap(paraItem), r);
    return { ok: n ? `${n} peça${n > 1 ? "s" : ""} no lote.` : "Nenhuma outra peça para os próximos 3 dias." };
  });
}

export async function marcarFornecedor(id: number, grupo: string, fornecedor: string, sim: boolean): Promise<R> {
  return agir(async ({ admin, lote }) => {
    acharLinha(await lote(id), grupo);
    const { data: f } = await admin.from("fornecedores").select("nome").eq("nome", fornecedor).eq("ativo", true).maybeSingle();
    if (!f) throw new Aviso("Fornecedor não cadastrado.");
    checar((await admin.from("compras_cotacoes").upsert({ lote_id: id, grupo, fornecedor, marcado: sim, ...(sim ? {} : { escolhido: false }) }, { onConflict: "lote_id,grupo,fornecedor" })).error);
    return {};
  });
}

export async function usarHunter(id: number, grupo: string, doadora: number | null): Promise<R> {
  return agir(async ({ admin, lote }) => {
    const l = acharLinha(await lote(id), grupo);
    if (l.estoque) throw new Aviso("O Hunter é só para peça de OS.");
    checar((await admin.from("compras_itens").update({ hunter_os: doadora }).in("id", l.itens.map((i) => i.id))).error);
    return { ok: doadora ? "Peça usada do Hunter, sem custo." : "Voltou para a compra." };
  });
}
export async function usarCompativel(id: number, grupo: string, compativelId: number): Promise<R> {
  return agir(async ({ admin, r, lote }) => {
    const l = acharLinha(await lote(id), grupo);
    const { data: c } = await admin.from("pecas_compativeis").select("compativel, original_chave").eq("id", compativelId).eq("situacao", "aprovada").maybeSingle();
    if (!c || c.original_chave !== chaveCodigo(l.original)) throw new Aviso("Esta compatível não está aprovada para a peça.");
    checar((await admin.from("compras_itens").update({ codigo_usado: c.compativel, hunter_os: null }).in("id", l.itens.map((i) => i.id))).error);
    await marcarFaltantes(admin, id, r);
    return { ok: `Usando a compatível ${c.compativel}.` };
  });
}

export async function porEstoque(id: number, m: { codigo: string; nome: string; marca: string; qtd: number; preco: number | null; origem: "pcp" | "ia" }): Promise<R> {
  return agir(async ({ admin, r, lote }) => {
    await lote(id);
    const codigo = String(m.codigo ?? "").trim().slice(0, 60), chave = chaveCodigo(codigo), qtd = Math.round(Number(m.qtd));
    if (!chave || !(qtd >= 1 && qtd <= 999)) throw new Aviso("Diga o código e a quantidade.");
    const n = await porNoLote(admin, id, [{ bling_id: null, chave, codigo, nome: String(m.nome ?? "").trim().slice(0, 200), marca: String(m.marca ?? "").slice(0, 40), qtd, origem: m.origem === "ia" ? "ia" : "pcp" }], r);
    if (!n) throw new Aviso("Esta peça já está no lote.");
    return { ok: `${codigo} entrou na lista para o estoque.` };
  });
}
export async function mudarQtd(id: number, itemId: number, qtd: number): Promise<R> {
  return agir(async ({ admin, lote }) => {
    const l = await lote(id), i = l.itens.find((x) => x.id === itemId);
    if (!i) throw new Aviso("Esta peça não está mais no lote.");
    if (qtd < 1) {
      checar((await admin.from("compras_itens").update({ situacao: "tirada" }).eq("id", itemId)).error);
      return { ok: "Tirada da lista." };
    }
    checar((await admin.from("compras_itens").update({ qtd: Math.min(999, Math.round(qtd)) }).eq("id", itemId)).error);
    return {};
  });
}

/** O PCP mandou o pedido por fora (Kommo ou portal) e marca aqui. */
export async function marcarEnviado(id: number, fornecedor: string, quantidades: Record<string, number> = {}): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    const pedidas = Object.keys(quantidades);
    const l = await lote(id), linhas = l.linhas.filter((x) => x.cotacoes.some((c) => c.fornecedor === fornecedor && c.marcado) && (!pedidas.length || pedidas.includes(x.grupo)));
    if (!linhas.length) throw new Aviso("Nenhuma peça marcada para este fornecedor.");
    const { error } = await admin.from("compras_cotacoes").upsert(linhas.map((x) => {
      const q = Number(quantidades[x.grupo]);
      return { lote_id: id, grupo: x.grupo, fornecedor, marcado: true, enviado_em: new Date().toISOString(), qtd_pedida: q > 0 && q <= 999 ? q : x.qtd };
    }), { onConflict: "lote_id,grupo,fornecedor" });
    checar(error);
    for (const o of new Set(linhas.flatMap((x) => x.itens.map((i) => i.os)))) if (o) await registrar(admin, primeiro(eu.nome), `Preço pedido na ${fornecedor}`, { id: o, lote: id });
    return { ok: `Pedido na ${fornecedor} marcado como enviado.` };
  });
}

/** Manda o pedido pelo Kommo, depois da prévia. Em teste: só o gestor, só para o celular dele, sem marcar nada. */
export async function enviarPedidoKommo(id: number, fornecedor: string, quantidades: Record<string, number>, textoVisto: string): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    if (PEDIDO_EM_TESTE && eu.perfil !== "gestor") throw new Aviso("O envio pelo Kommo ainda está em teste com o Marcus. Copie o texto e mande.");
    if (!kommoConfigurado()) throw new Aviso("O Kommo não está ligado neste endereço do sistema.");
    const contato = CONTATO_FORNECEDOR[fornecedor];
    if (!contato) throw new Aviso(`A ${fornecedor} não recebe pelo Kommo. Copie o texto e mande.`);
    const l = await lote(id);
    const linhas = l.linhas.filter((x) => Object.hasOwn(quantidades, x.grupo) && !x.itens.some((i) => i.hunterOs) && x.cotacoes.some((c) => c.fornecedor === fornecedor && c.marcado))
      .map((x) => ({ x, qtd: Number(quantidades[x.grupo]) }));
    if (!linhas.length || linhas.length !== Object.keys(quantidades).length) throw new Aviso("A lista mudou. Feche, abra o pedido de novo e confira.");
    if (linhas.some((y) => !(y.qtd > 0 && y.qtd <= 999))) throw new Aviso("Confira as quantidades.");
    const [hoje, { data: f }] = await Promise.all([pediuHoje(admin), admin.from("fornecedores").select("contato").eq("nome", fornecedor).maybeSingle()]);
    const texto = textoPedido(fornecedor, linhas.map(({ x, qtd }) => ({ codigo: x.codigo, qtd })), { contato: f?.contato, primeiro: !hoje.includes(fornecedor) });
    if (texto !== textoVisto) throw new Aviso("O texto mudou depois que você abriu. Feche, abra de novo e confira.");
    if (PEDIDO_EM_TESTE) {
      const r = await enviarPedidoPeloKommo(pedidoKommo, CONTATO_KOMMO_ENSAIO, texto);
      if (!r.ok) throw new Aviso(`O teste não saiu: ${r.motivo}`);
      return { ok: `Teste do pedido da ${fornecedor} mandado para o seu celular. O fornecedor não recebeu nada.` };
    }
    // Marca antes de mandar: só quem marca envia, então dois toques não mandam duas vezes.
    const grupos = linhas.map((y) => y.x.grupo), agora = new Date().toISOString();
    const minhas = () => admin.from("compras_cotacoes");
    const { data: meus, error } = await minhas().update({ enviado_em: agora }).eq("lote_id", id).eq("fornecedor", fornecedor).in("grupo", grupos).is("enviado_em", null).select("grupo");
    checar(error);
    const soltar = async () => { checar((await minhas().update({ enviado_em: null }).eq("lote_id", id).eq("fornecedor", fornecedor).in("grupo", (meus ?? []).map((m) => m.grupo)).eq("enviado_em", agora)).error); };
    if (meus?.length !== grupos.length) {
      if (meus?.length) await soltar();
      throw new Aviso("Este pedido já foi enviado. Atualize a tela.");
    }
    const r = await enviarPedidoPeloKommo(pedidoKommo, contato, texto);
    if (!r.ok && !r.incerto) { await soltar(); throw new Aviso(`O pedido não saiu: ${r.motivo}`); }
    for (const { x, qtd } of linhas) checar((await minhas().update({ qtd_pedida: qtd }).eq("lote_id", id).eq("fornecedor", fornecedor).eq("grupo", x.grupo)).error);
    for (const o of new Set(linhas.flatMap(({ x }) => x.itens.map((i) => i.os)))) if (o) await registrar(admin, primeiro(eu.nome), `Preço pedido na ${fornecedor} pelo Kommo`, { id: o, lote: id });
    return { ok: r.ok ? `Pedido mandado para a ${fornecedor} pelo Kommo.` : `O Kommo não confirmou o envio para a ${fornecedor}. Confira na conversa antes de mandar de novo.` };
  });
}

export async function salvarRetorno(id: number, fornecedor: string, resp: { grupo: string; naoTem: boolean; preco: number | null; qtd: number | null; prazo: string | null }[]): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    const l = await lote(id), agora = new Date().toISOString();
    const linhas = resp.slice(0, 300).map((x) => {
      const linha = acharLinha(l, x.grupo), preco = Number(x.preco), qtd = Number(x.qtd);
      if (!x.naoTem && !(preco > 0 && preco < 1e6)) throw new Aviso(`Falta o preço de ${linha.codigo}.`);
      if (!x.naoTem && !String(x.prazo ?? "").trim()) throw new Aviso(`Falta dizer quando chega ${linha.codigo}.`);
      return {
        lote_id: id, grupo: x.grupo, fornecedor, marcado: true, respondido_em: agora, nao_tem: x.naoTem, preco: x.naoTem ? null : Math.round(preco * 100) / 100,
        qtd_tem: x.naoTem || !(qtd > 0) ? null : qtd, prazo: x.naoTem ? null : String(x.prazo).trim().slice(0, 30), ...(x.naoTem ? { escolhido: false } : {}),
      };
    });
    if (!linhas.length) throw new Aviso("Preencha ao menos uma peça.");
    // Toda resposta fica guardada: a nova não apaga a anterior (26/12/2026).
    const novas = linhas.filter((y) => !acharLinha(l, y.grupo).cotacoes.some((c) => c.fornecedor === fornecedor && c.respondido && c.naoTem === y.nao_tem && c.preco === y.preco && c.qtdTem === y.qtd_tem && c.prazo === y.prazo));
    if (novas.length) checar((await admin.from("compras_respostas").insert(novas.map((y) => ({
      lote_id: id, grupo: y.grupo, codigo: acharLinha(l, y.grupo).codigo, fornecedor, nao_tem: y.nao_tem, preco: y.preco, qtd_tem: y.qtd_tem, prazo: y.prazo, respondido_em: agora, por: eu.id,
    })))).error);
    // Quem respondeu já tinha recebido o pedido, mesmo que ninguém tenha marcado.
    checar((await admin.from("compras_cotacoes").upsert(linhas, { onConflict: "lote_id,grupo,fornecedor" })).error);
    await admin.from("compras_cotacoes").update({ enviado_em: agora }).eq("lote_id", id).eq("fornecedor", fornecedor).is("enviado_em", null).not("respondido_em", "is", null);
    const depois = await lote(id), novos = depois.linhas.flatMap((x) => proximoNivel(x).map((f) => ({ lote_id: id, grupo: x.grupo, fornecedor: f, marcado: true })));
    if (novos.length) checar((await admin.from("compras_cotacoes").upsert(novos, { onConflict: "lote_id,grupo,fornecedor" })).error);
    for (const x of linhas) for (const i of acharLinha(l, x.grupo).itens) if (i.os) await registrar(admin, primeiro(eu.nome), x.nao_tem ? `${fornecedor} não tem ${i.nome}` : `${fornecedor} tem ${i.nome}: ${reais(x.preco!)}, chega em ${x.prazo}`, { id: i.os, chave: i.chave, lote: id });
    return { ok: novos.length ? `Retorno salvo. Já marquei ${[...new Set(novos.map((n) => n.fornecedor))].join(" e ")} para o que faltou.` : "Retorno salvo." };
  });
}

export async function escolher(id: number, grupo: string, fornecedor: string): Promise<R> {
  return agir(async ({ admin, lote }) => {
    const l = acharLinha(await lote(id), grupo);
    if (!respostas(l).some((c) => c.fornecedor === fornecedor)) throw new Aviso("Este fornecedor ainda não deu preço.");
    checar((await admin.from("compras_cotacoes").update({ escolhido: false }).eq("lote_id", id).eq("grupo", grupo)).error);
    checar((await admin.from("compras_cotacoes").update({ escolhido: true }).eq("lote_id", id).eq("grupo", grupo).eq("fornecedor", fornecedor)).error);
    return {};
  });
}

/** Internet leva mais de 10 dias: o consultor renegocia o prazo antes de comprar. */
export async function pedirAceite(id: number, grupo: string): Promise<R> {
  return agir(async ({ of, lote }) => {
    const l = acharLinha(await lote(id), grupo);
    for (const i of l.itens) {
      const o = of.entrada.os.find((x) => x.id === i.os);
      if (o) await avisarEquipe("consultor", `OS ${o.n}, ${o.maq}, ${o.cli}: ${i.nome} não tem na praça. Só pela internet, mais de 10 dias. Combine o novo prazo com o cliente e avise o PCP se ele aceitar.`, { os: o.n, id: o.id });
    }
    return { ok: "O consultor foi avisado. Marque aqui quando o cliente aceitar." };
  });
}
export async function clienteAceitou(id: number, grupo: string): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    const l = acharLinha(await lote(id), grupo);
    checar((await admin.from("compras_itens").update({ cliente_aceitou_em: new Date().toISOString() }).in("id", l.itens.map((i) => i.id))).error);
    for (const i of l.itens) if (i.os) await registrar(admin, primeiro(eu.nome), `Cliente aceitou esperar ${i.nome} da internet`, { id: i.os, chave: i.chave });
    return { ok: "Anotado: o cliente aceitou." };
  });
}
export async function passarAgora(id: number, grupo: string): Promise<R> {
  return agir(async ({ eu, admin, r, lote }) => {
    const l = await lote(id), n = await passarParaProximo(admin, l, acharLinha(l, grupo).itens.map((i) => i.id), eu.id, r, { internet: true });
    return { ok: `Foi para o lote ${n}, com sugestão de internet.` };
  });
}

// ───────────── liberar e aprovar ─────────────

/** O PCP libera a lista completa. O que tem de quem comprar vai ao gestor, dividido entre os fornecedores quando um só
 *  não tem tudo; o que ninguém tem ainda passa para o próximo lote. */
export async function liberarLote(id: number): Promise<R> {
  return agir(async ({ eu, admin, of, r, lote }) => {
    const l = await lote(id), vao = l.linhas.filter((x) => pronta(x, r)), divisao = l.linhas.map((x) => dividir(x, r));
    const vOs = vao.filter((x) => !x.estoque).reduce((s, x) => s + valorDaLinha(x, r), 0), vEst = vao.filter((x) => x.estoque).reduce((s, x) => s + valorDaLinha(x, r), 0);
    if (!vao.some((x) => !x.estoque)) throw new Aviso("Ainda não há peça de OS com preço neste lote.");
    if (passaDoLimite(vOs, vEst)) throw new Aviso("As peças para o estoque passam de 10%. Tire uma ou diminua a quantidade.");
    // Primeiro divide e separa o que não vai: se algo falhar no meio, nada foi mandado ao gestor.
    const ficam: number[] = [], usado = new Map<string, number>(), gravar: { id: number; fornecedor: string; preco: number; prazo: string | null }[] = [];
    for (const [n, d] of divisao.entries()) for (const i of l.linhas[n].itens) {
      const partes = [...d.partes.filter((p) => p.item.id === i.id), ...d.sobra.filter((p) => p.item.id === i.id).map((p) => ({ ...p, fornecedor: null, preco: 0, prazo: null }))];
      let resto = i.id;
      for (const [k, p] of partes.entries()) {
        // Tira do item só esta parte; o que ainda falta repartir fica no item novo.
        const este = resto;
        if (k < partes.length - 1) resto = await dividirItem(admin, este, p.qtd);
        if (p.fornecedor == null) { ficam.push(este); continue; }
        gravar.push({ id: este, fornecedor: p.fornecedor, preco: p.preco, prazo: p.prazo });
        usado.set(`${l.linhas[n].grupo}|${p.fornecedor}`, (usado.get(`${l.linhas[n].grupo}|${p.fornecedor}`) ?? 0) + p.qtd);
      }
    }
    const [agoraLote] = await carregarLotes(id), proximo = ficam.length ? await passarParaProximo(admin, agoraLote, ficam, eu.id, r, { usado }) : null;
    for (const g of gravar) checar((await admin.from("compras_itens").update({ situacao: "marcus", fornecedor: g.fornecedor, preco: g.preco, prazo: g.prazo }).eq("id", g.id).eq("situacao", "cotando")).error);
    checar((await admin.from("compras_lotes").update({ situacao: "marcus", enviado_em: new Date().toISOString(), enviado_por: eu.id }).eq("id", id)).error);
    const nums = [...new Set(vao.flatMap((x) => x.itens.map((i) => i.n)).filter(Boolean))];
    const chaves = cobertura(vao, r, true), tudo = [...chaves].filter(([o, k]) => { const y = of.entrada.os.find((z) => z.id === o); return y && atende(y, k).tudo; }).length;
    const quem = await avisarEquipe("gestores", `Compra do ${l.urgente ? "lote URGENTE" : "lote"} ${id}: ${reais(vOs + vEst)}, ${nums.length} OS (${nums.join(", ")}). Atende tudo em ${tudo} de ${nums.length}. ${primeiro(eu.nome)} pede a sua aprovação.`, { tela: `/pcp/compra?lote=${id}&aprovar=1` });
    return { ok: `Lote ${id} enviado para o Marcus${quem.length ? "" : ", mas a Chavinha não respondeu: avise à parte"}.${proximo ? ` O que ficou sem preço foi para o lote ${proximo}.` : ""}` };
  });
}

export type Aprovacao = {
  lote: number; situacao: Lote["situacao"]; urgente: boolean; podeDecidir: boolean;
  os: ({ id: number; n: string; maq: string; saida: string; valor: number; itens: { id: number; texto: string; peca: PecaComprada }[]; margem: { antes: number; depois: number } | null } & Atende)[];
  estoque: { id: number; texto: string; valor: number; peca: PecaComprada }[];
};
/** Tudo o que o gestor precisa para decidir, para mostrar dentro da Chavinha. */
export async function lerAprovacao(id: number): Promise<{ dados?: Aprovacao; erro?: string }> {
  const eu = await exigirOficina();
  try {
    const of = await carregarOficina(), [l] = Number.isSafeInteger(id) ? await carregarLotes(id) : [];
    if (!l || of.semSql || of.erro) return { erro: "Não achei este lote de compra." };
    const itens = l.itens.filter((i) => l.situacao !== "marcus" || i.situacao === "marcus"), admin = clienteAdmin();
    const texto = (i: (typeof itens)[number]) => `${i.usado || i.codigo}, ${i.nome}, ${i.qtd} un., ${i.hunterOs ? `usada do Hunter, da OS ${i.hunterN ?? "?"}, sem custo` : `${i.fornecedor ?? "sem fornecedor"}, ${reais((i.preco ?? 0) * i.qtd)}${i.prazo ? `, chega em ${i.prazo}` : ""}`}${i.usado ? `. Compatível, no lugar de ${i.codigo}` : ""}`;
    const peca = (i: (typeof itens)[number]): PecaComprada => ({ fornecedor: i.hunterOs ? "Hunter" : i.fornecedor ?? "Sem fornecedor", codigo: i.usado || i.codigo, nome: i.nome, qtd: i.qtd, valor: (i.preco ?? 0) * i.qtd, os: i.os == null ? "para o estoque" : `OS ${i.n ?? "?"}` });
    const chaves = cobertura(l.linhas, regraDeCompra(of), false);
    const valor = (l2: typeof itens) => l2.reduce((s, i) => s + (i.preco ?? 0) * i.qtd, 0);
    const ids = [...new Set(itens.map((i) => i.os).filter((x): x is number => x != null))];
    // Margem das peças: preço de venda na OS x custo do Bling (antes) e x preço desta compra (depois). Só o gestor vê.
    const margens = new Map<number, { antes: number; depois: number }>();
    if (eu.perfil === "gestor" && ids.length) {
      const [{ data: vendas }, { data: totais }] = await Promise.all([
        admin.from("os_bling_itens").select("os_bling_id, tipo, codigo, quantidade, valor_unitario, desconto").in("os_bling_id", ids).limit(5000),
        admin.from("os_bling").select("bling_id, total").in("bling_id", ids),
      ]);
      const prod = await produtosPorCodigo((vendas ?? []).filter((v) => v.tipo === "peca").map((v) => String(v.codigo ?? ""))).catch(() => null);
      if (prod) for (const o of ids) {
        const dela = (vendas ?? []).filter((v) => Number(v.os_bling_id) === o).map((v) => ({ v, qtd: Number(v.quantidade) || 1, unit: Number(v.valor_unitario ?? 0) * (1 - (Number(v.desconto) || 0) / 100) }));
        // Desconto dado na OS inteira: divide por igual entre peças e mão de obra.
        const cheio = dela.reduce((s, x) => s + x.unit * x.qtd, 0), total = Number(totais?.find((t) => Number(t.bling_id) === o)?.total), fator = total > 0 && total < cheio ? total / cheio : 1;
        const m = margemDasPecas(dela.filter((x) => x.v.tipo === "peca").map((x) => {
          const chave = chaveCodigo(String(x.v.codigo ?? ""));
          return { chave, qtd: x.qtd, venda: x.unit * fator, custo: prod.get(chave)?.custo ?? null };
        }), itens.filter((i) => i.os === o).map((i) => ({ chave: chaveCodigo(i.codigo), qtd: i.qtd, preco: i.preco ?? 0 })));
        if (m) margens.set(o, m);
      }
    }
    const os = ids.map((o) => of.entrada.os.find((x) => x.id === o) ?? { id: o, n: itens.find((i) => i.os === o)?.n ?? "?", maq: "", saida: null, minuto: null, pecas: [] })
      .map((o) => {
        const meus = itens.filter((i) => i.os === o.id), a = atende(o, chaves.get(o.id), l.situacao === "marcus");
        return { id: o.id, n: o.n, maq: o.maq, saida: textoSaida(o, of.entrada.agora), valor: valor(meus), itens: meus.map((i) => ({ id: i.id, texto: texto(i), peca: peca(i) })), ...a, margem: margens.get(o.id) ?? null };
      });
    return { dados: { lote: id, situacao: l.situacao, urgente: l.urgente, podeDecidir: eu.perfil === "gestor", os, estoque: itens.filter((i) => i.os == null).map((i) => ({ id: i.id, texto: texto(i), valor: valor([i]), peca: peca(i) })) } };
  } catch (e) {
    console.error("compra aprovacao", e instanceof Error ? e.message : e);
    return { erro: "Não consegui abrir o lote agora." };
  }
}

/** Só o gestor. Aprova o lote inteiro ou os itens escolhidos; o resto passa para o próximo lote. */
export async function decidirCompra(id: number, itensOk: number[] | "tudo" | "devolver"): Promise<R> {
  return agir(async ({ eu, admin, r, lote }) => {
    if (eu.perfil !== "gestor") throw new Aviso("Só o Marcus aprova a compra.");
    const l = await lote(id, "marcus"), esperando = l.itens.filter((i) => i.situacao === "marcus"), agora = new Date().toISOString();
    if (itensOk === "devolver") {
      checar((await admin.from("compras_itens").update({ situacao: "cotando", fornecedor: null, preco: null, prazo: null }).eq("lote_id", id).eq("situacao", "marcus")).error);
      checar((await admin.from("compras_lotes").update({ situacao: "cotando", decidido_em: agora, decidido_por: eu.id }).eq("id", id)).error);
      await avisarEquipe("pcp", `Marcus devolveu o lote ${id}. Veja com ele o que mudar.`, { tela: `/pcp/compra?lote=${id}` });
      return { ok: `Lote ${id} devolvido ao PCP.` };
    }
    const sim = itensOk === "tudo" ? esperando : esperando.filter((i) => itensOk.includes(i.id)), nao = esperando.filter((i) => !sim.includes(i));
    if (!sim.some((i) => i.os != null)) throw new Aviso("Escolha pelo menos uma OS.");
    const v = (x: typeof sim) => x.reduce((s, i) => s + (i.preco ?? 0) * i.qtd, 0);
    if (passaDoLimite(v(sim.filter((i) => i.os != null)), v(sim.filter((i) => i.os == null)))) throw new Aviso("O estoque passa de 10% das OS escolhidas. Desmarque uma sugestão ou escolha mais OS.");
    // A troca de fase é a trava: duas pessoas não aprovam o mesmo lote.
    const { data: meu, error } = await admin.from("compras_lotes").update({ situacao: "comprado", decidido_em: agora, decidido_por: eu.id }).eq("id", id).eq("situacao", "marcus").select("id");
    checar(error);
    if (!meu?.length) throw new Aviso("Este lote já foi decidido.");
    checar((await admin.from("compras_itens").update({ situacao: "comprada", decidido_em: agora }).in("id", sim.map((i) => i.id))).error);
    await comprou(sim.filter((i) => !i.hunterOs).map((i) => ({ id: i.id, codigo: i.usado || i.codigo })));
    const usado = new Map<string, number>();
    for (const i of sim) if (i.fornecedor) { const k = `${grupoDoItem(i)}|${i.fornecedor}`; usado.set(k, (usado.get(k) ?? 0) + i.qtd); }
    const proximo = nao.length ? await passarParaProximo(admin, l, nao.map((i) => i.id), eu.id, r, { usado }) : null;
    for (const i of sim) if (i.os) await registrar(admin, primeiro(eu.nome), `Compra aprovada: ${i.nome}, ${i.hunterOs ? `Hunter, OS ${i.hunterN}` : `${i.fornecedor}, ${reais((i.preco ?? 0) * i.qtd)}`}`, { id: i.os, chave: i.chave, lote: id });
    const nums = [...new Set(sim.map((i) => i.n).filter(Boolean))];
    await avisarEquipe("pcp", `Marcus liberou ${nao.length ? "parte do" : "o"} lote ${id}: OS ${nums.join(", ")}. Faça o pedido aos fornecedores.${proximo ? ` O resto foi para o lote ${proximo}.` : ""}`, { tela: `/pcp/compra?lote=${id}` });
    return { ok: `Liberado: ${reais(v(sim))}, OS ${nums.join(", ")}.${proximo ? ` O resto foi para o lote ${proximo}.` : ""}` };
  });
}

/** Depois da aprovação: o PCP pediu ao fornecedor e marca aqui. `sim` = false desfaz. */
export async function pedidoFeito(id: number, fornecedor: string, sim: boolean): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    const l = await lote(id, "comprado"), dele = l.itens.filter((i) => i.situacao === "comprada" && i.fornecedor === fornecedor && !i.hunterOs && Boolean(i.pedidoEm) !== sim);
    if (!dele.length) throw new Aviso(sim ? "Este pedido já foi marcado. Atualize a tela." : "Este pedido não estava marcado. Atualize a tela.");
    checar((await admin.from("compras_itens").update({ pedido_em: sim ? new Date().toISOString() : null, pedido_por: sim ? eu.id : null }).in("id", dele.map((i) => i.id)).eq("situacao", "comprada")).error);
    for (const o of new Set(dele.map((i) => i.os))) if (o) await registrar(admin, primeiro(eu.nome), sim ? `Pedido feito na ${fornecedor}` : `Pedido na ${fornecedor} desmarcado`, { id: o, lote: id });
    return { ok: sim ? `Pedido na ${fornecedor} marcado como feito.` : "Desmarcado." };
  });
}

const un = (q: number) => `${String(q).replace(".", ",")} un.`;
/**
 * Chegou a compra do fornecedor. `veio` = quantas de cada item: o que veio vai para a sacola. O que faltou vai para outro
 * fornecedor, no próximo lote, ou continua a caminho quando ele manda depois; nos dois casos a Chavinha avisa o gestor.
 * Sem nota, o PCP cobra; com nota, a Patricia dá a entrada.
 */
export async function chegouCompra(id: number, fornecedor: string, veio: Record<number, number>, nota: boolean, resto: "outro" | "depois" = "outro"): Promise<R> {
  return agir(async ({ eu, admin, of, r, lote }) => {
    const l = await lote(id, "comprado"), dele = l.itens.filter((i) => i.situacao === "comprada" && i.fornecedor === fornecedor);
    if (!dele.length) throw new Aviso("Nada a receber deste fornecedor. Atualize a tela.");
    if (Object.keys(veio).some((k) => !dele.some((i) => i.id === Number(k)))) throw new Aviso("A lista mudou. Atualize a tela e confira.");
    if (dele.some((i) => i.hunterOs && ![0, i.qtd].includes(Number(veio[i.id]) || 0))) throw new Aviso("Peça do Hunter: tire todas ou nenhuma.");
    const contas = receber(dele, veio), agora = new Date().toISOString(), notas: string[] = [], faltou: { id: number; qtd: number; i: (typeof dele)[number] }[] = [], sim: (typeof dele) = [];
    for (const c of contas) {
      const i = dele.find((x) => x.id === c.id)!;
      if (!(c.veio > 0)) faltou.push({ id: i.id, qtd: i.qtd, i });
      else if (c.falta > 0) { faltou.push({ id: await dividirItem(admin, i.id, c.veio), qtd: c.falta, i }); sim.push({ ...i, qtd: c.veio }); }
      else sim.push(i);
    }
    // Duas partes da mesma peça na mesma entrega somam na sacola.
    const naSacola = new Map<string, number>();
    for (const i of sim) {
      if (i.os != null) {
        const origem = i.hunterOs ? `Hunter OS ${i.hunterN ?? ""}`.trim() : `Compra ${fornecedor}`;
        const o = of.entrada.os.find((x) => x.id === i.os), impedida = o?.st === "impedida", k = `${i.os}|${i.chave}`, p = o?.pecas.find((x) => x.chave === i.chave);
        if (!impedida) {
          const { data: antes, error } = await admin.from("oficina_pecas").select("situacao, guardada").eq("bling_id", i.os).eq("chave", i.chave).maybeSingle();
          checar(error);
          const doEstoque = antes?.situacao === "ok" ? Number(antes.guardada ?? 0) : 0, tem = Math.round(((naSacola.get(k) ?? p?.tem ?? 0) + i.qtd) * 1000) / 1000, completa = !p || tem >= p.qtd;
          naSacola.set(k, tem);
          checar((await admin.from("oficina_pecas").upsert({ bling_id: i.os, chave: i.chave, situacao: "ok", origem, guardada: doEstoque || null, recebida: completa ? null : tem - doEstoque, codigo_usado: i.usado, preco: i.preco, sem_nota: Boolean(i.hunterOs), em: agora, por: eu.id }, { onConflict: "bling_id,chave" })).error);
        }
        if (i.hunterOs) await admin.from("hunter_pecas_usadas").upsert({ os_bling_id: i.hunterOs, codigo: i.usado || i.codigo, destino_os_bling_id: i.os, usado_por: eu.id }, { onConflict: "os_bling_id,codigo" });
        if (i.hunterOs) { const nota = await anotarDoacao({ doadora: i.hunterOs, codigo: i.usado || i.codigo, destino: i.os, quem: eu.nome }); if (nota) notas.push(nota); }
        if (impedida) await avisarEquipe("pcp", `Chegou ${i.nome} da OS ${o!.n}, que está impedida. Guarde no estoque.`, { os: o!.n });
        else if (o?.st === "separar" && !o.esperaLavar) await darSacola(admin, o.id);
        else if (o) await avisarEquipe("pcp", `Chegou ${i.nome} da OS ${o.n}, que já está na oficina. Leve para a bancada.`, { os: o.n });
        await registrar(admin, primeiro(eu.nome), `Chegou ${i.nome}, ${un(i.qtd)}, ${origem}`, { id: i.os, chave: i.chave, lote: id });
      }
      checar((await admin.from("compras_itens").update({ situacao: "chegou", chegou_em: agora }).eq("id", i.id)).error);
    }
    const comprei = sim.filter((i) => !i.hunterOs).map((i) => i.id), guardei = await chegou(comprei, nota === true, eu.id), hunter = fornecedor === "Hunter", depois = resto === "depois" && !hunter;
    let proximo: number | null = null;
    if (faltou.length && !depois) {
      const [agoraLote] = await carregarLotes(id);
      proximo = await passarParaProximo(admin, agoraLote, faltou.map((x) => x.id), eu.id, r, { sem: fornecedor });
      if (hunter) await admin.from("compras_itens").update({ hunter_os: null }).in("id", faltou.map((x) => x.id));
    }
    if (faltou.length && !hunter) {
      for (const x of faltou) if (x.i.os) await registrar(admin, primeiro(eu.nome), `${fornecedor} não entregou ${x.i.nome}, ${un(x.qtd)}: ${depois ? "manda depois" : "procurar outro fornecedor"}`, { id: x.i.os, chave: x.i.chave, lote: id });
      const lista = faltou.slice(0, 8).map((x) => `${x.i.usado || x.i.codigo}, ${un(x.qtd)}${x.i.n ? `, OS ${x.i.n}` : ", estoque"}`).join("; ");
      await avisarEquipe("gestores", `Faltou peça na entrega da ${fornecedor}, lote ${id}: ${lista}${faltou.length > 8 ? ` e mais ${faltou.length - 8}` : ""}. ${depois ? "O fornecedor manda depois." : `${primeiro(eu.nome)} vai procurar outro fornecedor.`}`, { tela: `/pcp/compra?lote=${id}` });
    }
    await fecharSeAcabou(admin, id);
    return { ok: `${sim.length} peça${sim.length === 1 ? "" : "s"} recebida${sim.length === 1 ? "" : "s"}.${!comprei.length ? "" : !guardei ? " Não consegui pôr na lista de entradas: avise a Patricia." : nota ? "" : " A nota fica para cobrar."}${proximo ? ` O que não veio foi para o lote ${proximo}, com outro fornecedor.` : faltou.length ? " O que faltou continua a caminho." : ""}${notas.length ? ` ${notas.join(" ")}` : ""}` };
  });
}
