"use server";

import { anotarDoacao } from "@/lib/doadora-servidor";
import { revalidatePath } from "next/cache";
import { exigirOficina, type UsuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { chaveCodigo } from "@/lib/makita";
import { produtosPorCodigo } from "@/lib/cotacao-servidor";
import { makitaPorCodigo } from "@/lib/revisao-ia-servidor";
import { lerMarca, primeiraLinha } from "@/lib/padronizacao";
import { avisarEquipe, carregarOficina, darSacola, registrar, type Oficina } from "@/lib/oficina-servidor";
import {
  carregarLotes, criarLote, fecharSeAcabou, loteQueRecebe, marcarFaltantes, passarParaProximo, porNoLote, regraDeCompra, type Lote,
} from "@/lib/compras-servidor";
import {
  atende, melhor, passaDoLimite, pronta, proximoNivel, reais, respostas, sugerirEstoque, valorDaLinha, type Giro, type Linha, type Regra,
} from "@/lib/compras";
import { dentroDoCorte, falta, porSaida, textoSaida } from "@/lib/oficina";
import { buscarPeca } from "../../hunter/dados";
import type { R } from "../acoes";

// Lista de compra do PCP (gestor, 25/12/2026). O pedido ao fornecedor NÃO sai sozinho: o sistema
// monta o texto e o PCP manda. A compra só é liberada pelo gestor, dentro da Chavinha.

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
    const l = await lote(id), linhas = l.linhas.filter((x) => x.cotacoes.some((c) => c.fornecedor === fornecedor && c.marcado));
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

/** O PCP libera a lista completa. O que tem preço vai ao gestor; o resto passa para o próximo lote. */
export async function liberarLote(id: number): Promise<R> {
  return agir(async ({ eu, admin, of, r, lote }) => {
    const l = await lote(id), vao = l.linhas.filter((x) => pronta(x, r)), ficam = l.linhas.filter((x) => !pronta(x, r));
    const vOs = vao.filter((x) => !x.estoque).reduce((s, x) => s + valorDaLinha(x, r), 0), vEst = vao.filter((x) => x.estoque).reduce((s, x) => s + valorDaLinha(x, r), 0);
    if (!vao.some((x) => !x.estoque)) throw new Aviso("Ainda não há peça de OS com preço neste lote.");
    if (passaDoLimite(vOs, vEst)) throw new Aviso("As peças para o estoque passam de 10%. Tire uma ou diminua a quantidade.");
    // Primeiro separa o que não vai: se algo falhar no meio, nada foi mandado ao gestor.
    const semPreco = ficam.flatMap((x) => x.itens.map((i) => i.id));
    const proximo = semPreco.length ? await passarParaProximo(admin, l, semPreco, eu.id, r) : null;
    for (const x of vao) {
      const c = melhor(x, r);
      for (const i of x.itens) {
        checar((await admin.from("compras_itens").update(i.hunterOs
          ? { situacao: "marcus", fornecedor: "Hunter", preco: 0, prazo: null }
          : { situacao: "marcus", fornecedor: c!.fornecedor, preco: c!.preco, prazo: c!.prazo }).eq("id", i.id).eq("situacao", "cotando")).error);
      }
    }
    checar((await admin.from("compras_lotes").update({ situacao: "marcus", enviado_em: new Date().toISOString(), enviado_por: eu.id }).eq("id", id)).error);
    const nums = [...new Set(vao.flatMap((x) => x.itens.map((i) => i.n)).filter(Boolean))];
    const naLista = new Map<number, Set<string>>();
    for (const x of vao) for (const i of x.itens) if (i.os) naLista.set(i.os, (naLista.get(i.os) ?? new Set()).add(i.chave));
    const tudo = [...naLista].filter(([o, k]) => { const y = of.entrada.os.find((z) => z.id === o); return y && atende(y, k).tudo; }).length;
    const quem = await avisarEquipe("gestores", `Compra do ${l.urgente ? "lote URGENTE" : "lote"} ${id}: ${reais(vOs + vEst)}, ${nums.length} OS (${nums.join(", ")}). Atende tudo em ${tudo} de ${naLista.size}. ${primeiro(eu.nome)} pede a sua aprovação.`, { tela: `/pcp/compra?lote=${id}&aprovar=1` });
    return { ok: `Lote ${id} enviado para o Marcus${quem.length ? "" : ", mas a Chavinha não respondeu: avise à parte"}.${proximo ? ` O que ficou sem preço foi para o lote ${proximo}.` : ""}` };
  });
}

export type Aprovacao = {
  lote: number; situacao: Lote["situacao"]; urgente: boolean; podeDecidir: boolean;
  os: { id: number; n: string; maq: string; saida: string; valor: number; itens: { id: number; texto: string }[]; tudo: boolean; falta: string[]; margem: { antes: number; depois: number } | null }[];
  estoque: { id: number; texto: string; valor: number }[];
};
/** Tudo o que o gestor precisa para decidir, para mostrar dentro da Chavinha. */
export async function lerAprovacao(id: number): Promise<{ dados?: Aprovacao; erro?: string }> {
  const eu = await exigirOficina();
  try {
    const of = await carregarOficina(), [l] = Number.isSafeInteger(id) ? await carregarLotes(id) : [];
    if (!l || of.semSql || of.erro) return { erro: "Não achei este lote de compra." };
    const itens = l.itens.filter((i) => l.situacao !== "marcus" || i.situacao === "marcus"), admin = clienteAdmin();
    const texto = (i: (typeof itens)[number]) => `${i.usado || i.codigo}, ${i.nome}, ${i.qtd} un., ${i.hunterOs ? `usada do Hunter, da OS ${i.hunterN ?? "?"}, sem custo` : `${i.fornecedor ?? "sem fornecedor"}, ${reais((i.preco ?? 0) * i.qtd)}${i.prazo ? `, chega em ${i.prazo}` : ""}`}${i.usado ? `. Compatível, no lugar de ${i.codigo}` : ""}`;
    const valor = (l2: typeof itens) => l2.reduce((s, i) => s + (i.preco ?? 0) * i.qtd, 0);
    const ids = [...new Set(itens.map((i) => i.os).filter((x): x is number => x != null))];
    // Margem das peças: preço de venda na OS x custo do Bling (antes) e x preço desta compra (depois). Só o gestor vê.
    const margens = new Map<number, { antes: number; depois: number }>();
    if (eu.perfil === "gestor" && ids.length) {
      const [{ data: vendas }, { data: totais }] = await Promise.all([
        admin.from("os_bling_itens").select("os_bling_id, codigo, quantidade").eq("tipo", "peca").in("os_bling_id", ids).limit(3000),
        admin.from("os_bling").select("bling_id, total").in("bling_id", ids),
      ]);
      const prod = await produtosPorCodigo((vendas ?? []).map((v) => String(v.codigo ?? ""))).catch(() => null);
      if (prod) for (const t of totais ?? []) {
        const total = Number(t.total), minhas = (vendas ?? []).filter((v) => v.os_bling_id === t.bling_id);
        const custos = minhas.map((v) => ({ k: chaveCodigo(String(v.codigo ?? "")), q: Number(v.quantidade) || 1, c: prod.get(chaveCodigo(String(v.codigo ?? "")))?.custo ?? null }));
        // Sem custo de alguma peça não dá para dizer a margem.
        if (!(total > 0) || custos.some((c) => c.c == null)) continue;
        const compra = new Map(itens.filter((i) => i.os === Number(t.bling_id)).map((i) => [chaveCodigo(i.codigo), i.preco ?? 0]));
        const antes = custos.reduce((s, c) => s + c.c! * c.q, 0), depois = custos.reduce((s, c) => s + (compra.get(c.k) ?? c.c!) * c.q, 0);
        margens.set(Number(t.bling_id), { antes: Math.round((1 - antes / total) * 100), depois: Math.round((1 - depois / total) * 100) });
      }
    }
    const os = ids.map((o) => of.entrada.os.find((x) => x.id === o) ?? { id: o, n: itens.find((i) => i.os === o)?.n ?? "?", maq: "", saida: null, minuto: null, pecas: [] })
      .map((o) => {
        const meus = itens.filter((i) => i.os === o.id), a = atende(o, new Set(meus.map((i) => i.chave)));
        return { id: o.id, n: o.n, maq: o.maq, saida: textoSaida(o, of.entrada.agora), valor: valor(meus), itens: meus.map((i) => ({ id: i.id, texto: texto(i) })), tudo: a.tudo, falta: a.falta, margem: margens.get(o.id) ?? null };
      });
    return { dados: { lote: id, situacao: l.situacao, urgente: l.urgente, podeDecidir: eu.perfil === "gestor", os, estoque: itens.filter((i) => i.os == null).map((i) => ({ id: i.id, texto: texto(i), valor: valor([i]) })) } };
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
    const proximo = nao.length ? await passarParaProximo(admin, l, nao.map((i) => i.id), eu.id, r) : null;
    for (const i of sim) if (i.os) await registrar(admin, primeiro(eu.nome), `Compra aprovada: ${i.nome}, ${i.hunterOs ? `Hunter, OS ${i.hunterN}` : `${i.fornecedor}, ${reais((i.preco ?? 0) * i.qtd)}`}`, { id: i.os, chave: i.chave, lote: id });
    const nums = [...new Set(sim.map((i) => i.n).filter(Boolean))];
    await avisarEquipe("pcp", `Marcus liberou ${nao.length ? "parte do" : "o"} lote ${id}: OS ${nums.join(", ")}. Pode comprar.${proximo ? ` O resto foi para o lote ${proximo}.` : ""}`, { tela: `/pcp/compra?lote=${id}` });
    return { ok: `Liberado: ${reais(v(sim))}, OS ${nums.join(", ")}.${proximo ? ` O resto foi para o lote ${proximo}.` : ""}` };
  });
}

/** Chegou a compra do fornecedor: as marcadas vão para a sacola; as que não vieram passam para outro lote. */
export async function chegouCompra(id: number, fornecedor: string, chegaram: number[]): Promise<R> {
  return agir(async ({ eu, admin, of, r, lote }) => {
    const l = await lote(id, "comprado"), dele = l.itens.filter((i) => i.situacao === "comprada" && i.fornecedor === fornecedor);
    if (!dele.length) throw new Aviso("Nada a receber deste fornecedor. Atualize a tela.");
    const sim = dele.filter((i) => chegaram.includes(i.id)), nao = dele.filter((i) => !chegaram.includes(i.id)), agora = new Date().toISOString(), notas: string[] = [];
    for (const i of sim) {
      if (i.os != null) {
        const origem = i.hunterOs ? `Hunter OS ${i.hunterN ?? ""}`.trim() : `Compra ${fornecedor}`;
        const o = of.entrada.os.find((x) => x.id === i.os), impedida = o?.st === "impedida";
        if (!impedida) checar((await admin.from("oficina_pecas").upsert({ bling_id: i.os, chave: i.chave, situacao: "ok", origem, codigo_usado: i.usado, preco: i.preco, sem_nota: Boolean(i.hunterOs), em: agora, por: eu.id }, { onConflict: "bling_id,chave" })).error);
        if (i.hunterOs) await admin.from("hunter_pecas_usadas").upsert({ os_bling_id: i.hunterOs, codigo: i.usado || i.codigo, destino_os_bling_id: i.os, usado_por: eu.id }, { onConflict: "os_bling_id,codigo" });
        if (i.hunterOs) { const nota = await anotarDoacao({ doadora: i.hunterOs, codigo: i.usado || i.codigo, destino: i.os, quem: eu.nome }); if (nota) notas.push(nota); }
        if (impedida) await avisarEquipe("pcp", `Chegou ${i.nome} da OS ${o!.n}, que está impedida. Guarde no estoque.`, { os: o!.n });
        else if (o?.st === "separar" && !o.esperaLavar) await darSacola(admin, o.id);
        else if (o) await avisarEquipe("pcp", `Chegou ${i.nome} da OS ${o.n}, que já está na oficina. Leve para a bancada.`, { os: o.n });
        await registrar(admin, primeiro(eu.nome), `Chegou ${i.nome}, ${origem}`, { id: i.os, chave: i.chave, lote: id });
      }
      checar((await admin.from("compras_itens").update({ situacao: "chegou", chegou_em: agora }).eq("id", i.id)).error);
    }
    const proximo = nao.length ? await passarParaProximo(admin, l, nao.map((i) => i.id), eu.id, r, { sem: fornecedor }) : null;
    if (nao.length && fornecedor === "Hunter") await admin.from("compras_itens").update({ hunter_os: null }).in("id", nao.map((i) => i.id));
    await fecharSeAcabou(admin, id);
    return { ok: `${sim.length} peça${sim.length === 1 ? "" : "s"} recebida${sim.length === 1 ? "" : "s"}.${proximo ? ` O que não veio foi para o lote ${proximo}, com outro fornecedor.` : ""}${notas.length ? ` ${notas.join(" ")}` : ""}` };
  });
}

// ───────────── ajuda: Hunter, estoque em Manaus, compatíveis e reposição ─────────────

export type Ajuda = { hunter: Record<string, { id: number; n: string }[]>; manaus: Record<string, number>; compativeis: Record<string, { id: number; codigo: string }[]> };
export async function ajudaDoLote(id: number): Promise<Ajuda> {
  await exigirOficina();
  const vazia: Ajuda = { hunter: {}, manaus: {}, compativeis: {} };
  try {
    const [l] = await carregarLotes(id);
    if (!l || l.situacao !== "cotando") return vazia;
    const admin = clienteAdmin(), linhas = l.linhas.filter((x) => !x.estoque).slice(0, 40);
    const [mk, comp] = await Promise.all([
      makitaPorCodigo(admin, linhas.filter((x) => /makita/i.test(x.marca)).map((x) => x.codigo)),
      admin.from("pecas_compativeis").select("id, original_chave, compativel").eq("situacao", "aprovada").in("original_chave", linhas.map((x) => chaveCodigo(x.original))),
    ]);
    const donos = new Set<number>();
    const achados = await Promise.all(linhas.map(async (x) => {
      const r = await buscarPeca(x.codigo).catch(() => null);
      const boas = (r?.resultado?.boas ?? []).filter((b) => !x.itens.some((i) => i.os === b)).slice(0, 3);
      boas.forEach((b) => donos.add(b));
      return [x.grupo, boas] as const;
    }));
    const { data: nums } = donos.size ? await admin.from("os_bling").select("bling_id, numero").in("bling_id", [...donos]) : { data: [] };
    const n = new Map((nums ?? []).map((x) => [Number(x.bling_id), String(x.numero)]));
    return {
      hunter: Object.fromEntries(achados.map(([g, b]) => [g, b.map((x) => ({ id: x, n: n.get(x) ?? "?" }))])),
      manaus: Object.fromEntries(linhas.flatMap((x) => { const s = mk.get(chaveCodigo(x.codigo))?.saldo; return s == null ? [] : [[x.grupo, s]]; })),
      compativeis: Object.fromEntries(linhas.map((x) => [x.grupo, x.itens.some((i) => i.usado) ? [] : (comp.data ?? []).filter((c) => c.original_chave === chaveCodigo(x.original)).map((c) => ({ id: Number(c.id), codigo: String(c.compativel) }))])),
    };
  } catch (e) {
    console.error("compra ajuda", e instanceof Error ? e.message : e);
    return vazia;
  }
}

/** Peças baratas que saíram nas OS dos últimos 30 dias e estão acabando no Bling. */
export async function sugestoesEstoque(): Promise<{ lista: (Giro & { qtd: number })[]; erro?: string }> {
  await exigirOficina();
  try {
    const admin = clienteAdmin(), desde = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const { data, error } = await admin.from("os_bling_itens").select("codigo, nome, quantidade, os_bling!inner(data, equipamento, situacao_nome)").eq("tipo", "peca")
      .gte("os_bling.data", desde).not("os_bling.situacao_nome", "ilike", "%aberto%").not("os_bling.situacao_nome", "ilike", "%não aprov%").order("os_bling_id").limit(1000);
    if (error) throw new Error(error.message);
    const m = new Map<string, Giro>();
    for (const x of (data ?? []) as unknown as { codigo: string | null; nome: string | null; quantidade: number | null; os_bling: { equipamento: string | null } }[]) {
      const k = chaveCodigo(x.codigo ?? "");
      if (!k) continue;
      const g = m.get(k) ?? { codigo: String(x.codigo).trim(), nome: x.nome ?? "", marca: lerMarca(primeiraLinha(x.os_bling.equipamento)), saiu: 0, saldo: null, custo: null };
      g.saiu += Number(x.quantidade ?? 1) || 1;
      m.set(k, g);
    }
    const giram = [...m.values()].filter((g) => g.saiu >= 3).sort((a, b) => b.saiu - a.saiu).slice(0, 60);
    if (!giram.length) return { lista: [] };
    const [prod, mk] = await Promise.all([produtosPorCodigo(giram.map((g) => g.codigo)), makitaPorCodigo(admin, giram.map((g) => g.codigo)).catch(() => new Map<string, { custo: number | null }>())]);
    for (const g of giram) {
      const p = prod.get(chaveCodigo(g.codigo));
      g.saldo = p ? p.saldo : null;
      g.custo = mk.get(chaveCodigo(g.codigo))?.custo ?? p?.custo ?? null;
    }
    return { lista: sugerirEstoque(giram) };
  } catch (e) {
    console.error("compra sugestoes", e instanceof Error ? e.message : e);
    return { lista: [], erro: "Não consegui ler o saldo no Bling agora." };
  }
}
