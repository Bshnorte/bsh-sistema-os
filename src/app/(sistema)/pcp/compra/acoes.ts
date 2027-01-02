"use server";

import { anotarDoacao } from "@/lib/doadora-servidor";
import { revalidatePath } from "next/cache";
import { exigirOficina, type UsuarioAtual } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { chaveCodigo } from "@/lib/makita";
import { roboId } from "@/lib/chavinha-aviso";
import { avisarEquipe, carregarOficina, darSacola, registrar, type Oficina } from "@/lib/oficina-servidor";
import {
  carregarLotes, criarLote, dividirItem, fecharSeAcabou, freteDaLoja, loteQueRecebe, marcarFaltantes, pediuHoje, passarParaProximo, porNoLote, regraDeCompra, regraDoLote, type Lote,
} from "@/lib/compras-servidor";
import {
  atende, chegaTarde, cobertura, comFrete, dividir, grupoDoItem, mudaTudo, passaDoLimite, prazoPadrao, pronta, proximoNivel, reais, receber, respostas, soHunter, textoCompra, textoPedido, valorDaLinha, type ItemCompra, type Linha, type MotivoFalta, type Regra,
} from "@/lib/compras";
import { respostasDaMakita, type DaPlanilha } from "@/lib/makita-compra";
import { kommoConfigurado } from "@/lib/kommo-api";
import { CONTATO_KOMMO_ENSAIO, pedidoKommo } from "@/lib/kommo-envio";
import { baixarAnexo } from "@/lib/anexo-kommo";
import { chamarIaChavinha, ouvirChavinha } from "@/lib/chavinha-ia-servidor";
import type { ImagemIA } from "@/lib/ia-porta";
import { lerConversa, type Mensagem } from "@/lib/conversa-kommo";
import { INSTRUCOES_RESPOSTA, lerDaIa, MAX_ANEXOS, pedidoNaConversa, pedidoQueNaoChegou, respostaNaConversa, textoParaLer, tipoDoArquivo, type AnexoDele, type Lida } from "@/lib/resposta-fornecedor";
import { CONTATO_FORNECEDOR, enviarPedidoPeloKommo, PEDIDO_EM_TESTE } from "@/lib/pedido-kommo";
import { presaNoHunter } from "@/lib/hunter-reservas";
import { dentroDoCorte, falta, fase, porSaida } from "@/lib/oficina";
import { chegou, comprou } from "@/lib/entradas-servidor";
import type { R } from "../acoes";

// Lista de compra do PCP (gestor, 25/12/2026). O pedido ao fornecedor NÃO sai sozinho: o sistema
// monta o texto e o PCP manda, copiando ou pelo Kommo com prévia e toque (26/12/2026). A compra só é liberada pelo gestor, na Gerência.

class Aviso extends Error {}
type Ctx = { eu: UsuarioAtual; admin: ReturnType<typeof clienteAdmin>; of: Oficina; r: Regra; lote: (id: number, situacao?: Lote["situacao"]) => Promise<Lote> };

async function agir<T extends R>(fn: (c: Ctx) => Promise<T>): Promise<T | { erro: string }> {
  const eu = await exigirOficina();
  try {
    const [of, frete] = await Promise.all([carregarOficina(), freteDaLoja()]), r = regraDeCompra(of, frete);
    if (of.semSql) return { erro: "Falta rodar o SQL da Oficina no Supabase." };
    if (of.erro) return { erro: of.erro };
    const lote = async (id: number, situacao: Lote["situacao"] | undefined = "cotando") => {
      const [l] = Number.isSafeInteger(id) ? await carregarLotes(id) : [];
      if (!l) throw new Aviso("Não achei este lote. Atualize a tela.");
      if (l.situacao !== situacao) throw new Aviso(`O lote ${id} já mudou de fase. Atualize a tela.`);
      // A mesma escolha que a tela mostrou: conta a viagem até cada fornecedor.
      return situacao === "cotando" ? { ...l, linhas: comFrete(l.linhas, regraDoLote(r, l)) } : l;
    };
    const res = await fn({ eu, admin: clienteAdmin(), of, r, lote });
    revalidatePath("/pcp", "layout");
    revalidatePath("/gerencia", "layout");
    revalidatePath("/oficina", "layout");
    return res;
  } catch (e) {
    if (e instanceof Aviso) return { erro: e.message };
    console.error("compra acao", e instanceof Error ? e.message : e);
    return { erro: "Não consegui salvar agora. Tente de novo." };
  }
}
/** O aviso da Chavinha sobre esta compra se encerra sozinho quando ela é decidida. Melhor esforço. */
async function encerrarAvisoDaCompra(admin: Ctx["admin"], id: number): Promise<void> {
  try {
    const { data } = await admin.from("chavinha_mensagens").select("id").eq("tela", `/gerencia/compras?lote=${id}`).is("resolvido_em", null).limit(50);
    if (data?.length) await admin.rpc("chavinha_encerrar_sistema", { p_robo: await roboId(admin), p_ids: data.map((m) => m.id) });
  } catch (e) { console.error("compra aviso", e instanceof Error ? e.message : e); }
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
  return agir(async ({ admin, of, lote }) => {
    const l = await lote(id);
    if (!sim) {
      checar((await admin.from("compras_itens").update({ situacao: "tirada" }).eq("lote_id", id).eq("bling_id", osId).eq("situacao", "cotando")).error);
      return { ok: "OS tirada do lote." };
    }
    const o = of.entrada.os.find((x) => x.id === osId);
    if (!o) throw new Aviso("Esta OS não está mais na oficina.");
    if (o.st === "congelada") throw new Aviso(`A OS ${o.n} está congelada. Descongele antes de comprar.`);
    const n = await porNoLote(admin, l.id, paraItem(o));
    if (!n) throw new Aviso("Esta OS não tem peça livre para comprar. Ela pode estar em outro lote.");
    return { ok: `OS ${o.n} no lote ${id}.` };
  });
}
/** Pelo painel: põe as peças que faltam das OS marcadas no lote aberto. */
export async function comprarDasOs(ids: number[]): Promise<R & { lote?: number }> {
  return agir<R & { lote?: number }>(async ({ eu, admin, of }) => {
    const itens = of.entrada.os.filter((o) => ids.includes(o.id) && o.st !== "congelada").sort(porSaida).flatMap(paraItem);
    if (!itens.length) throw new Aviso("Nenhuma peça a comprar nestas OS. Separe primeiro e marque o que não tem.");
    const lote = await loteQueRecebe(admin, eu.id), n = await porNoLote(admin, lote, itens);
    return { lote, ok: `${n} peça${n === 1 ? "" : "s"} no lote ${lote}.` };
  });
}
export async function osDosProximosDias(id: number): Promise<R> {
  return agir(async ({ admin, of, lote }) => {
    await lote(id);
    const alvo = of.entrada.os.filter((o) => (o.st === "separar" || o.st === "oficina" || o.st === "parada") && dentroDoCorte(o, of.entrada)).sort(porSaida);
    const n = await porNoLote(admin, id, alvo.flatMap(paraItem));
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

/** Marca ou desmarca todas as peças do lote num fornecedor. O que já foi pedido ou respondido não muda. */
export async function marcarTudo(id: number, fornecedor: string, sim: boolean): Promise<R> {
  return agir(async ({ admin, lote }) => {
    const grupos = mudaTudo((await lote(id)).linhas, fornecedor, sim);
    const { data: f } = await admin.from("fornecedores").select("nome").eq("nome", fornecedor).eq("ativo", true).maybeSingle();
    if (!f) throw new Aviso("Fornecedor não cadastrado.");
    if (grupos.length) checar((await admin.from("compras_cotacoes").upsert(grupos.map((grupo) => ({ lote_id: id, grupo, fornecedor, marcado: sim, ...(sim ? {} : { escolhido: false }) })), { onConflict: "lote_id,grupo,fornecedor" })).error);
    return {};
  });
}

/** Reserva a peça de uma máquina parada para UMA OS (28/12/2026). A mesma peça em outra OS continua na compra ou usa outra máquina. */
export async function usarHunter(id: number, itemId: number, doadora: number | null): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    const i = (await lote(id)).itens.find((x) => x.id === itemId && x.situacao === "cotando");
    if (!i) throw new Aviso("Esta peça não está mais no lote. Atualize a tela.");
    if (i.os == null) throw new Aviso("O Hunter é só para peça de OS.");
    const gravar = async (d: number | null) => checar((await admin.from("compras_itens").update({ hunter_os: d, hunter_conferida_em: null, hunter_conferida_por: null }).eq("id", itemId).eq("situacao", "cotando")).error);
    if (doadora == null) {
      await gravar(null);
      return { ok: "Voltou para a compra. A peça do Hunter ficou livre." };
    }
    if (!Number.isSafeInteger(doadora) || doadora === i.os) throw new Aviso("Escolha outra máquina do Hunter.");
    const codigo = i.usado || i.codigo, presa = await presaNoHunter(doadora, codigo, i.os);
    if (presa) throw new Aviso(presa);
    await gravar(doadora);
    // Dois toques ao mesmo tempo em OS diferentes: quem descobre a outra reserva desiste da sua.
    const outra = await presaNoHunter(doadora, codigo, i.os).catch(async (e) => { await gravar(i.hunterOs); throw e; });
    if (outra) { await gravar(i.hunterOs); throw new Aviso(outra); }
    await registrar(admin, primeiro(eu.nome), `Peça do Hunter reservada: ${i.nome}`, { id: i.os, chave: i.chave, lote: id });
    return { ok: `Reservada para a OS ${i.n}, sem custo.` };
  });
}
/** Alguém olhou a peça usada: serve e segue para a sacola, ou não serve e a máquina não é mais oferecida para ela. */
export async function conferirHunter(id: number, itemId: number, serve: boolean): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    const i = (await lote(id)).itens.find((x) => x.id === itemId && x.situacao === "cotando");
    if (!i?.hunterOs) throw new Aviso("Esta peça não está mais reservada no Hunter. Atualize a tela.");
    if (serve) {
      checar((await admin.from("compras_itens").update({ hunter_conferida_em: new Date().toISOString(), hunter_conferida_por: eu.id }).eq("id", itemId).eq("hunter_os", i.hunterOs)).error);
    } else {
      checar((await admin.from("hunter_pecas_usadas").upsert({ os_bling_id: i.hunterOs, codigo: i.usado || i.codigo, destino_os_bling_id: null, nao_serve: true, usado_por: eu.id }, { onConflict: "os_bling_id,codigo" })).error);
      checar((await admin.from("compras_itens").update({ hunter_os: null, hunter_conferida_em: null, hunter_conferida_por: null }).eq("id", itemId).eq("hunter_os", i.hunterOs)).error);
    }
    if (i.os) await registrar(admin, primeiro(eu.nome), `Peça do Hunter conferida, ${serve ? "serve" : "não serve"}: ${i.nome}`, { id: i.os, chave: i.chave, lote: id });
    return { ok: serve ? "Conferida: vai para a sacola." : `Voltou para a compra. A da OS ${i.hunterN} não será mais oferecida.` };
  });
}
/** Valor real da busca neste fornecedor, só neste lote. Vazio volta para a média da loja. */
export async function mudarFrete(id: number, fornecedor: string, valor: number | null): Promise<R> {
  return agir(async ({ admin, lote }) => {
    const l = await lote(id), n = valor == null ? null : Math.round(Number(valor) * 100) / 100;
    if (n != null && !(n >= 0 && n <= 1000)) throw new Aviso("Diga um valor entre R$ 0 e R$ 1.000.");
    const { data: f } = await admin.from("fornecedores").select("nome").eq("nome", fornecedor).maybeSingle();
    if (!f) throw new Aviso("Fornecedor não cadastrado.");
    const fretes = { ...l.fretes };
    if (n == null) delete fretes[fornecedor]; else fretes[fornecedor] = n;
    checar((await admin.from("compras_lotes").update({ fretes }).eq("id", id)).error);
    return { ok: n == null ? `Busca na ${fornecedor}: voltou para a média.` : `Busca na ${fornecedor}: ${reais(n)}.` };
  });
}
export async function usarCompativel(id: number, grupo: string, compativelId: number): Promise<R> {
  return agir(async ({ admin, lote }) => {
    const l = acharLinha(await lote(id), grupo);
    const { data: c } = await admin.from("pecas_compativeis").select("compativel, original_chave").eq("id", compativelId).eq("situacao", "aprovada").maybeSingle();
    if (!c || c.original_chave !== chaveCodigo(l.original)) throw new Aviso("Esta compatível não está aprovada para a peça.");
    checar((await admin.from("compras_itens").update({ codigo_usado: c.compativel }).in("id", l.itens.filter((i) => !i.hunterOs).map((i) => i.id))).error);
    await marcarFaltantes(admin, id);
    return { ok: `Usando a compatível ${c.compativel}.` };
  });
}

export async function porEstoque(id: number, m: { codigo: string; nome: string; marca: string; qtd: number; preco: number | null; origem: "pcp" | "ia" }): Promise<R> {
  return agir(async ({ admin, lote }) => {
    await lote(id);
    const codigo = String(m.codigo ?? "").trim().slice(0, 60), chave = chaveCodigo(codigo), qtd = Math.round(Number(m.qtd));
    if (!chave || !(qtd >= 1 && qtd <= 999)) throw new Aviso("Diga o código e a quantidade.");
    const n = await porNoLote(admin, id, [{ bling_id: null, chave, codigo, nome: String(m.nome ?? "").trim().slice(0, 200), marca: String(m.marca ?? "").slice(0, 40), qtd, origem: m.origem === "ia" ? "ia" : "pcp" }]);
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
    const l = await lote(id), linhas = l.linhas.filter((x) => !soHunter(x) && x.cotacoes.some((c) => c.fornecedor === fornecedor && c.marcado) && (!pedidas.length || pedidas.includes(x.grupo)));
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
export async function enviarPedidoKommo(id: number, fornecedor: string, quantidades: Record<string, number>, textoVisto: string, repetir = false): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    if (PEDIDO_EM_TESTE && eu.perfil !== "gestor") throw new Aviso("O envio pelo Kommo ainda está em teste com o Marcus. Copie o texto e mande.");
    if (!kommoConfigurado()) throw new Aviso("O Kommo não está ligado neste endereço do sistema.");
    const contato = CONTATO_FORNECEDOR[fornecedor];
    if (!contato) throw new Aviso(`A ${fornecedor} não recebe pelo Kommo. Copie o texto e mande.`);
    const l = await lote(id);
    const linhas = l.linhas.filter((x) => Object.hasOwn(quantidades, x.grupo) && !soHunter(x) && x.cotacoes.some((c) => c.fornecedor === fornecedor && c.marcado))
      .map((x) => ({ x, qtd: Number(quantidades[x.grupo]) }));
    if (!linhas.length || linhas.length !== Object.keys(quantidades).length) throw new Aviso("A lista mudou. Feche, abra o pedido de novo e confira.");
    if (linhas.some((y) => !(y.qtd > 0 && y.qtd <= 999))) throw new Aviso("Confira as quantidades.");
    const [hoje, { data: f }] = await Promise.all([pediuHoje(admin), admin.from("fornecedores").select("contato").eq("nome", fornecedor).maybeSingle()]);
    const texto = textoPedido(fornecedor, linhas.map(({ x, qtd }) => ({ codigo: x.codigo, qtd })), { contato: f?.contato, primeiro: !hoje.includes(fornecedor) });
    if (texto !== textoVisto) throw new Aviso("O texto mudou depois que você abriu. Feche, abra de novo e confira.");
    if (!repetir) {
      const j = await jaPedidas(fornecedor, linhas.map(({ x }) => x.codigo));
      if (j) throw new Aviso(`Não mandei: ${j.codigos.join(", ")} já ${j.codigos.length === 1 ? "foi pedida" : "foram pedidas"} à ${fornecedor} na conversa do Kommo. Feche e abra o pedido de novo.`);
    }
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

/** Pedido feito por fora vale até este tempo atrás. */
const DIAS_CONVERSA = 3 * 86400000;
/** Peças já pedidas na conversa do Kommo, mesmo por fora do sistema (gestor, 28/12/2026). Sem conversa ou sem Kommo, não sabe: vazio. */
async function jaPedidas(fornecedor: string, codigos: string[]): Promise<{ quando: number; codigos: string[] } | null> {
  const contato = CONTATO_FORNECEDOR[fornecedor];
  if (!contato || !kommoConfigurado()) return null;
  const c = await lerConversa(pedidoKommo, [contato]).catch(() => null);
  return c?.ok ? pedidoNaConversa(c.conversa.mensagens, codigos, Date.now() - DIAS_CONVERSA) : null;
}
const diaHora = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
/** Aviso da janela do pedido, antes de mandar. */
export async function conferirPedido(id: number, fornecedor: string, grupos: string[]): Promise<string | null> {
  await exigirOficina();
  const [l] = Number.isSafeInteger(id) ? await carregarLotes(id) : [], codigos = (l?.linhas ?? []).filter((x) => grupos.includes(x.grupo)).map((x) => x.codigo);
  const j = codigos.length ? await jaPedidas(fornecedor, codigos) : null;
  return j && `Já ${j.codigos.length === 1 ? "foi pedida" : "foram pedidas"} à ${fornecedor} na conversa do Kommo, em ${diaHora.format(j.quando)}: ${j.codigos.join(", ")}.`;
}

/** Peças marcadas como pedidas, sem resposta, cuja mensagem deu erro de entrega no Kommo. A marca é feita segundos antes de mandar. */
function naoChegaram(l: Lote, fornecedor: string, ms: Mensagem[]): Lote["linhas"] {
  return l.linhas.filter((x) => x.cotacoes.some((c) => c.fornecedor === fornecedor && c.enviadoEm && !c.respondido && pedidoQueNaoChegou(ms, [x.codigo], Date.parse(c.enviadoEm) - 120_000).length));
}
/** O pedido não chegou: as peças voltam para "Pedido de preço". Relê a conversa aqui, não confia na tela. Não manda nada. */
export async function liberarNaoChegou(id: number, fornecedor: string): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    const l = await lote(id), contato = CONTATO_FORNECEDOR[fornecedor];
    if (!contato || !kommoConfigurado()) throw new Aviso("O Kommo não está ligado neste endereço do sistema.");
    const c = await lerConversa(pedidoKommo, [contato]);
    if (!c.ok) throw new Aviso(c.motivo);
    const linhas = naoChegaram(l, fornecedor, c.conversa.mensagens);
    if (!linhas.length) throw new Aviso("A conversa mudou. Feche, abra de novo e confira.");
    checar((await admin.from("compras_cotacoes").update({ enviado_em: null }).eq("lote_id", id).eq("fornecedor", fornecedor).in("grupo", linhas.map((x) => x.grupo)).is("respondido_em", null)).error);
    for (const o of new Set(linhas.flatMap((x) => x.itens.map((i) => i.os)))) if (o) await registrar(admin, primeiro(eu.nome), `O pedido à ${fornecedor} não chegou, liberado para mandar de novo`, { id: o, lote: id });
    return { ok: `Pronto. Em “Pedido de preço por fornecedor”, abra a ${fornecedor} para mandar de novo.` };
  });
}

/** O que o fornecedor mandou no Kommo desde o pedido, feito pelo sistema ou por fora. Só leitura: não responde nem marca como lida. */
export async function buscarNoKommo(id: number, fornecedor: string): Promise<{ texto?: string; nota?: string; anexos?: AnexoDele[]; naoChegou?: string[] }> {
  await exigirOficina();
  const contato = CONTATO_FORNECEDOR[fornecedor];
  if (!contato || !kommoConfigurado()) return {};
  try {
    const [l] = Number.isSafeInteger(id) ? await carregarLotes(id) : [];
    if (!l) return {};
    const minhas = l.linhas.filter((x) => x.cotacoes.some((c) => c.fornecedor === fornecedor && c.marcado));
    const c = await lerConversa(pedidoKommo, [contato]);
    if (!c.ok) return { nota: c.motivo };
    const naoChegou = naoChegaram(l, fornecedor, c.conversa.mensagens).map((x) => x.codigo);
    const enviados = minhas.flatMap((x) => x.cotacoes.filter((y) => y.fornecedor === fornecedor && y.enviadoEm).map((y) => Date.parse(y.enviadoEm!)));
    const porFora = pedidoNaConversa(c.conversa.mensagens, minhas.map((x) => x.codigo), Date.now() - DIAS_CONVERSA), desde = Math.min(...enviados, ...(porFora ? [porFora.quando] : []));
    if (!Number.isFinite(desde)) return { nota: "Não achei o pedido na conversa. Cole a resposta." };
    const r = respostaNaConversa(c.conversa.mensagens, desde), tem = r.texto || r.anexos.length;
    return {
      texto: r.texto.slice(0, 6000), anexos: r.anexos, naoChegou,
      nota: `${tem ? "Veio do Kommo, desde o pedido" : "Nenhuma resposta no Kommo desde o pedido"} de ${diaHora.format(desde)}.${r.mudas ? ` Há mais ${r.mudas} ${r.mudas === 1 ? "mensagem que eu não leio" : "mensagens que eu não leio"}: veja no Kommo.` : ""}`,
    };
  } catch (e) { console.error("resposta no kommo", e instanceof Error ? e.message : e); return { nota: "O Kommo não respondeu agora. Cole a resposta." }; }
}
/**
 * A IA lê a resposta que a leitura fixa não deu conta: texto, fotos e áudios. Recebe código, nome e quantidade das peças e o que o
 * fornecedor mandou: nunca cliente, OS nem valor de venda. `itens`: um por foto ou áudio, com o rótulo da tela, e o id da mensagem
 * do Kommo, o nome do arquivo no formulário ou o que já foi ouvido. O link do Kommo é relido aqui, não vem da tela.
 */
export async function lerComIa(f: FormData): Promise<{ lidas?: [string, Lida][]; ouvidos?: Record<string, string>; aviso?: string; erro?: string }> {
  const eu = await exigirOficina(), id = Number(f.get("lote")), fornecedor = String(f.get("fornecedor") ?? ""), texto = String(f.get("texto") ?? "").trim();
  let itens: { rotulo: string; id?: string; arquivo?: string; ouvido?: string }[] = [];
  try { itens = (JSON.parse(String(f.get("itens") ?? "[]")) as typeof itens).filter((x) => /^(Foto|Áudio) \d{1,2}$/.test(x.rotulo)).slice(0, MAX_ANEXOS); } catch { return { erro: "Atualize a tela e tente de novo." }; }
  if (!texto && !itens.length) return { erro: "Cole a resposta primeiro." };
  const [l] = Number.isSafeInteger(id) ? await carregarLotes(id) : [], pecas = [...new Map((l?.linhas ?? []).filter((x) => x.cotacoes.some((c) => c.fornecedor === fornecedor && c.marcado)).map((x) => [x.codigo, { codigo: x.codigo, nome: x.nome, qtd: x.qtd }])).values()].slice(0, 60);
  if (!pecas.length) return { erro: "A lista mudou. Atualize a tela." };
  const contato = CONTATO_FORNECEDOR[fornecedor], doKommo = itens.some((x) => x.id && !x.ouvido) && contato && kommoConfigurado() ? await lerConversa(pedidoKommo, [contato]) : null;
  const links = new Map(doKommo?.ok ? doKommo.conversa.mensagens.filter((m) => m.doCliente && m.anexo).map((m) => [m.id, m.anexo!.link]) : []);
  let limite = false;
  const lidos = await Promise.all(itens.map(async (x): Promise<{ rotulo: string; imagem?: ImagemIA; ouvido?: string }> => {
    const { rotulo } = x;
    if (x.ouvido) return { rotulo, ouvido: String(x.ouvido).slice(0, 3000) };
    const a = x.arquivo ? f.get(x.arquivo) : null, link = x.id ? links.get(x.id) : undefined;
    const b = a instanceof File ? new Uint8Array(await a.arrayBuffer()) : link ? await baixarAnexo(link) : null, tipo = b && tipoDoArquivo(b);
    if (!b || !tipo) return { rotulo };
    // A IA recusa foto acima de 5 MB já codificada.
    if ("foto" in tipo) return b.length > 3_700_000 ? { rotulo } : { rotulo, imagem: { rotulo, tipo: tipo.foto, base64: Buffer.from(b).toString("base64") } };
    const r = await ouvirChavinha(b, `audio.${tipo.audio}`, pecas.flatMap((p) => [p.codigo, p.nome]).slice(0, 60), eu.id);
    if ("motivo" in r) { limite ||= r.motivo === "limite"; return { rotulo }; }
    return { rotulo, ouvido: r.texto.slice(0, 3000) };
  }));
  const imagens = lidos.flatMap((x) => (x.imagem ? [x.imagem] : [])), ouvi = lidos.filter((x) => x.ouvido), nao = lidos.filter((x) => !x.imagem && !x.ouvido).map((x) => x.rotulo);
  const ouvidos = Object.fromEntries(ouvi.map((x) => [x.rotulo, x.ouvido!])), aviso = nao.length ? `Não consegui ler: ${nao.join(", ")}.` : undefined;
  if (!texto && !imagens.length && !ouvi.length) return { erro: limite ? "A IA chegou ao limite de gasto do mês." : aviso };
  const tudo = [texto, ...ouvi.map((x) => `[${x.rotulo}]\n${x.ouvido}`)].filter(Boolean).join("\n\n");
  const r = await chamarIaChavinha(INSTRUCOES_RESPOSTA, textoParaLer(tudo, pecas, imagens.length), eu.id, imagens.length ? 90_000 : 40_000, imagens);
  if ("motivo" in r) return { ouvidos, erro: r.motivo === "limite" ? "A IA chegou ao limite de gasto do mês." : "A IA não respondeu agora." };
  const lidas = lerDaIa(r.texto, tudo, pecas, lidos.filter((x) => x.imagem || x.ouvido).map((x) => x.rotulo));
  return lidas ? { lidas: [...lidas], ouvidos, aviso } : { ouvidos, erro: "A IA não conseguiu ler esta resposta." };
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
    // Em dois grupos: juntas, as linhas sem "escolhido" iriam com ele vazio e o banco recusaria tudo.
    for (const g of [linhas.filter((y) => !y.nao_tem), linhas.filter((y) => y.nao_tem)]) if (g.length) checar((await admin.from("compras_cotacoes").upsert(g, { onConflict: "lote_id,grupo,fornecedor" })).error);
    await admin.from("compras_cotacoes").update({ enviado_em: agora }).eq("lote_id", id).eq("fornecedor", fornecedor).is("enviado_em", null).not("respondido_em", "is", null);
    const novos = await abrirProximoNivel(admin, await lote(id));
    for (const x of linhas) for (const i of acharLinha(l, x.grupo).itens) if (i.os) await registrar(admin, primeiro(eu.nome), x.nao_tem ? `${fornecedor} não tem ${i.nome}` : `${fornecedor} tem ${i.nome}: ${reais(x.preco!)}, chega em ${x.prazo}`, { id: i.os, chave: i.chave, lote: id });
    return { ok: novos.length ? `Retorno salvo. Já marquei ${novos.join(" e ")} para o que faltou.` : "Retorno salvo." };
  });
}

/** Quem não tem abre a vez do próximo nível de fornecedores. Devolve os que entraram. */
async function abrirProximoNivel(admin: Ctx["admin"], l: Lote): Promise<string[]> {
  const novos = l.linhas.flatMap((x) => proximoNivel(x).map((f) => ({ lote_id: l.id, grupo: x.grupo, fornecedor: f, marcado: true })));
  if (novos.length) checar((await admin.from("compras_cotacoes").upsert(novos, { onConflict: "lote_id,grupo,fornecedor" })).error);
  return [...new Set(novos.map((n) => n.fornecedor))];
}

/** A tela chama sozinha: preenche a coluna da Makita pela planilha. Não pede nada à Makita e não troca o que uma pessoa respondeu. */
export async function preencherMakita(id: number): Promise<R> {
  return agir(async ({ admin, lote }) => {
    const l = await lote(id), agora = new Date().toISOString(), feitas: DaPlanilha[] = [];
    for (const x of await respostasDaMakita(admin, l.linhas)) {
      const c = x.linha.cotacoes.find((y) => y.fornecedor === "Makita")!;
      // Só grava se ninguém respondeu nesse meio tempo: duas telas abertas não gravam duas vezes.
      const base = admin.from("compras_cotacoes").update({ respondido_em: agora, nao_tem: x.naoTem, preco: x.preco, qtd_tem: x.qtd, prazo: x.naoTem ? null : prazoPadrao("Makita"), ...(x.naoTem ? { escolhido: false } : {}) })
        .eq("lote_id", id).eq("grupo", x.linha.grupo).eq("fornecedor", "Makita").eq("marcado", true);
      const { data, error } = await (c.daPlanilha ? base.eq("respondido_em", c.daPlanilha) : base.is("respondido_em", null)).select("grupo");
      checar(error);
      if (data?.length) feitas.push(x);
    }
    if (!feitas.length) return {};
    checar((await admin.from("compras_respostas").insert(feitas.map((x) => ({
      lote_id: id, grupo: x.linha.grupo, codigo: x.linha.codigo, fornecedor: "Makita", nao_tem: x.naoTem, preco: x.preco, qtd_tem: x.qtd, prazo: x.naoTem ? null : prazoPadrao("Makita"), respondido_em: agora, por: null,
    })))).error);
    const novos = await abrirProximoNivel(admin, await lote(id)), tem = feitas.filter((x) => !x.naoTem).length, nao = feitas.length - tem;
    for (const x of feitas) for (const i of x.linha.itens) if (i.os) await registrar(admin, "Sistema", x.naoTem ? `Makita não tem ${i.nome}, pela planilha` : `Makita tem ${i.nome}: ${reais(x.preco!)}, pela planilha`, { id: i.os, chave: i.chave, lote: id });
    return { ok: `Makita, pela planilha: ${[tem && `${tem} com preço`, nao && `${nao} ${nao === 1 ? "não tem" : "não têm"}`].filter(Boolean).join(", ")}.${novos.length ? ` Já marquei ${novos.join(" e ")} para o que faltou.` : ""}` };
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

/** Esquece os toques do Henrique e volta para a escolha do sistema, no lote todo. */
export async function escolhaDoSistema(id: number): Promise<R> {
  return agir(async ({ admin, lote }) => {
    await lote(id);
    checar((await admin.from("compras_cotacoes").update({ escolhido: false }).eq("lote_id", id)).error);
    return { ok: "Voltou à escolha do sistema." };
  });
}

/** Internet leva mais de 10 dias: o consultor renegocia o prazo antes de comprar. */
export async function pedirAceite(id: number, grupo: string): Promise<R> {
  return agir(async ({ of, lote }) => {
    const l = acharLinha(await lote(id), grupo);
    for (const i of l.itens.filter((x) => !x.hunterOs)) {
      const o = of.entrada.os.find((x) => x.id === i.os);
      if (o) await avisarEquipe("consultor", `OS ${o.n}, ${o.maq}, ${o.cli}: ${i.nome} não tem na praça. Só pela internet, mais de 10 dias. Combine o novo prazo com o cliente e avise o PCP se ele aceitar.`, { os: o.n, id: o.id });
    }
    return { ok: "O consultor foi avisado. Marque aqui quando o cliente aceitar." };
  });
}
export async function clienteAceitou(id: number, grupo: string): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    const itens = acharLinha(await lote(id), grupo).itens.filter((i) => !i.hunterOs);
    checar((await admin.from("compras_itens").update({ cliente_aceitou_em: new Date().toISOString() }).in("id", itens.map((i) => i.id))).error);
    for (const i of itens) if (i.os) await registrar(admin, primeiro(eu.nome), `Cliente aceitou esperar ${i.nome} da internet`, { id: i.os, chave: i.chave });
    return { ok: "Anotado: o cliente aceitou." };
  });
}
export async function passarAgora(id: number, grupo: string): Promise<R> {
  return agir(async ({ eu, admin, r, lote }) => {
    const l = await lote(id), n = await passarParaProximo(admin, l, acharLinha(l, grupo).itens.filter((i) => !i.hunterOs).map((i) => i.id), eu.id, r, { internet: true });
    return { ok: `Foi para o lote ${n}, com sugestão de internet.` };
  });
}

// ───────────── liberar e aprovar ─────────────

/** O PCP libera a lista completa. O que tem de quem comprar vai ao gestor, dividido entre os fornecedores quando um só
 *  não tem tudo; o que ninguém tem ainda passa para o próximo lote. */
export async function liberarLote(id: number): Promise<R> {
  return agir(async ({ eu, admin, of, r, lote }) => {
    const l = await lote(id), inteira = cobertura(l.linhas, r, true);
    // O que o gestor já não aprovou só volta para ele quando a OS puder ficar completa. Vale para a OS toda: senão a
    // mesma peça voltaria pela outra linha dela.
    const recusadas = new Set(l.itens.filter((i) => i.recusadaEm).map((i) => i.os));
    const espera = (i: ItemCompra) => { const o = i.os != null && recusadas.has(i.os) ? of.entrada.os.find((x) => x.id === i.os) : null; return Boolean(o && !atende(o, inteira.get(o.id)).tudo); };
    const linhas = l.linhas.map((x) => ({ ...x, itens: x.itens.filter((i) => !espera(i)) })), vao = linhas.filter((x) => x.itens.length && pronta(x, r)), divisao = linhas.map((x) => dividir(x, r));
    const vOs = vao.filter((x) => !x.estoque).reduce((s, x) => s + valorDaLinha(x, r), 0), vEst = vao.filter((x) => x.estoque).reduce((s, x) => s + valorDaLinha(x, r), 0);
    if (!vao.some((x) => !x.estoque)) throw new Aviso(l.itens.some(espera) ? "O que tem preço já não foi aprovado pelo Marcus e a OS ainda não fica completa." : "Ainda não há peça de OS com preço neste lote.");
    if (passaDoLimite(vOs, vEst)) throw new Aviso("As peças para o estoque passam de 10%. Tire uma ou diminua a quantidade.");
    // Primeiro divide e separa o que não vai: se algo falhar no meio, nada foi mandado ao gestor.
    const ficam: number[] = l.itens.filter(espera).map((i) => i.id), usado = new Map<string, number>(), gravar: { id: number; fornecedor: string; preco: number; prazo: string | null }[] = [];
    for (const [n, d] of divisao.entries()) for (const i of linhas[n].itens) {
      const partes = [...d.partes.filter((p) => p.item.id === i.id), ...d.sobra.filter((p) => p.item.id === i.id).map((p) => ({ ...p, fornecedor: null, preco: 0, prazo: null }))];
      let resto = i.id;
      for (const [k, p] of partes.entries()) {
        // Tira do item só esta parte; o que ainda falta repartir fica no item novo.
        const este = resto;
        if (k < partes.length - 1) resto = await dividirItem(admin, este, p.qtd);
        if (p.fornecedor == null) { ficam.push(este); continue; }
        gravar.push({ id: este, fornecedor: p.fornecedor, preco: p.preco, prazo: p.prazo });
        usado.set(`${linhas[n].grupo}|${p.fornecedor}`, (usado.get(`${linhas[n].grupo}|${p.fornecedor}`) ?? 0) + p.qtd);
      }
    }
    const [agoraLote] = await carregarLotes(id), proximo = ficam.length ? await passarParaProximo(admin, agoraLote, ficam, eu.id, r, { usado }) : null;
    for (const g of gravar) checar((await admin.from("compras_itens").update({ situacao: "marcus", fornecedor: g.fornecedor, preco: g.preco, prazo: g.prazo }).eq("id", g.id).eq("situacao", "cotando")).error);
    checar((await admin.from("compras_lotes").update({ situacao: "marcus", enviado_em: new Date().toISOString(), enviado_por: eu.id, motivo: null }).eq("id", id)).error);
    const nums = [...new Set(vao.flatMap((x) => x.itens.map((i) => i.n)).filter(Boolean))];
    // A Chavinha só avisa: valores e decisão ficam na Gerência (gestor, 26/12/2026).
    const quem = await avisarEquipe("gestores", `A compra ${id}${l.urgente ? ", URGENTE," : ""} espera a sua avaliação na Gerência: ${nums.length} OS (${nums.join(", ")}). ${primeiro(eu.nome)} já conferiu os preços.`, { tela: `/gerencia/compras?lote=${id}` });
    return { ok: `Lote ${id} enviado para o Marcus${quem.length ? "" : ", mas a Chavinha não respondeu: avise à parte"}.${proximo ? ` O que ficou sem preço foi para o lote ${proximo}.` : ""}` };
  });
}

/** Só o gestor, na Gerência. Aprova os itens escolhidos; o resto guarda o preço no próximo lote. 10% de estoque só avisa. */
export async function decidirCompra(id: number, itensOk: number[] | "devolver", motivo = ""): Promise<R> {
  return agir(async ({ eu, admin, of, r, lote }) => {
    if (eu.perfil !== "gestor") throw new Aviso("Só o Marcus aprova a compra.");
    const l = await lote(id, "marcus"), esperando = l.itens.filter((i) => i.situacao === "marcus"), agora = new Date().toISOString();
    if (itensOk === "devolver") {
      checar((await admin.from("compras_itens").update({ situacao: "cotando", fornecedor: null, preco: null, prazo: null }).eq("lote_id", id).eq("situacao", "marcus")).error);
      const rever = String(motivo ?? "").trim().slice(0, 300);
      checar((await admin.from("compras_lotes").update({ situacao: "cotando", decidido_em: agora, decidido_por: eu.id, motivo: rever || null }).eq("id", id)).error);
      await encerrarAvisoDaCompra(admin, id);
      await avisarEquipe("pcp", `Marcus devolveu a compra ${id}.${rever ? ` Para rever: ${rever}` : " Veja com ele o que mudar."}`, { tela: `/pcp/compra?lote=${id}` });
      return { ok: `Lote ${id} devolvido ao PCP.` };
    }
    const sim = esperando.filter((i) => itensOk.includes(i.id)), nao = esperando.filter((i) => !sim.includes(i));
    if (!sim.length) throw new Aviso("Escolha pelo menos uma peça.");
    if (sim.length !== new Set(itensOk).size) throw new Aviso("A compra mudou depois que você abriu. Atualize a tela e confira.");
    const v = (x: typeof sim) => x.reduce((s, i) => s + (i.preco ?? 0) * i.qtd, 0);
    // A troca de fase é a trava: duas pessoas não aprovam o mesmo lote.
    const { data: meu, error } = await admin.from("compras_lotes").update({ situacao: "comprado", decidido_em: agora, decidido_por: eu.id, motivo: null }).eq("id", id).eq("situacao", "marcus").select("id");
    checar(error);
    if (!meu?.length) throw new Aviso("Este lote já foi decidido.");
    checar((await admin.from("compras_itens").update({ situacao: "comprada", decidido_em: agora, recusada_em: null }).in("id", sim.map((i) => i.id))).error);
    await comprou(sim.filter((i) => !i.hunterOs).map((i) => ({ id: i.id, codigo: i.usado || i.codigo })));
    const usado = new Map<string, number>();
    for (const i of sim) if (i.fornecedor) { const k = `${grupoDoItem(i)}|${i.fornecedor}`; usado.set(k, (usado.get(k) ?? 0) + i.qtd); }
    const proximo = nao.length ? await passarParaProximo(admin, l, nao.map((i) => i.id), eu.id, r, { usado, recusada: true }) : null;
    for (const i of sim) if (i.os) await registrar(admin, primeiro(eu.nome), `Compra aprovada: ${i.nome}, ${i.hunterOs ? `Hunter, OS ${i.hunterN}` : `${i.fornecedor}, ${reais((i.preco ?? 0) * i.qtd)}`}`, { id: i.os, chave: i.chave, lote: id });
    await encerrarAvisoDaCompra(admin, id);
    // Chega depois do prazo: o consultor combina outra data com o cliente.
    for (const o of of.entrada.os) {
      const tarde = sim.filter((i) => i.os === o.id && !i.hunterOs && chegaTarde({ itens: [i] }, i.prazo, r).length);
      if (tarde.length) await avisarEquipe("consultor", `OS ${o.n}, ${o.maq}, ${o.cli}: ${tarde.map((i) => `${i.nome}, chega em ${i.prazo}`).join("; ")}. Passa do prazo combinado. Combine outra data com o cliente.`, { os: o.n, id: o.id });
    }
    const nums = [...new Set(sim.map((i) => i.n).filter(Boolean))];
    await avisarEquipe("pcp", `Marcus liberou ${nao.length ? "parte do" : "o"} lote ${id}: OS ${nums.join(", ")}. Faça o pedido aos fornecedores.${proximo ? ` O resto foi para o lote ${proximo}.` : ""}`, { tela: `/pcp/compra?lote=${id}` });
    return { ok: `Liberado: ${reais(v(sim))}, OS ${nums.join(", ")}.${proximo ? ` O resto foi para o lote ${proximo}.` : ""}` };
  });
}

/** Depois da aprovação: o PCP pediu ao fornecedor e marca aqui. `sim` = false desfaz. */
export async function pedidoFeito(id: number, fornecedor: string, sim: boolean, so?: number[]): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    const l = await lote(id, "comprado"), dele = l.itens.filter((i) => i.situacao === "comprada" && i.fornecedor === fornecedor && !i.hunterOs && Boolean(i.pedidoEm) !== sim && (!so || so.includes(i.id)));
    if (!dele.length) throw new Aviso(sim ? "Este pedido já foi marcado. Atualize a tela." : "Este pedido não estava marcado. Atualize a tela.");
    checar((await admin.from("compras_itens").update({ pedido_em: sim ? new Date().toISOString() : null, pedido_por: sim ? eu.id : null }).in("id", dele.map((i) => i.id)).eq("situacao", "comprada")).error);
    for (const o of new Set(dele.map((i) => i.os))) if (o) await registrar(admin, primeiro(eu.nome), sim ? `Pedido feito na ${fornecedor}` : `Pedido na ${fornecedor} desmarcado`, { id: o, lote: id });
    return { ok: sim ? `Pedido na ${fornecedor} marcado como feito.` : "Desmarcado." };
  });
}

/**
 * O pedido já aprovado, pelo Kommo, depois da prévia. Só o PCP (ou o gestor) tocando: nunca sai sozinho.
 * Em teste (PEDIDO_EM_TESTE) vai só para o celular do gestor e não marca nada.
 */
export async function enviarCompraKommo(id: number, fornecedor: string, ids: number[], textoVisto: string): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    if (PEDIDO_EM_TESTE && eu.perfil !== "gestor") throw new Aviso("O envio pelo Kommo ainda está em teste com o Marcus. Copie o texto e mande.");
    if (!kommoConfigurado()) throw new Aviso("O Kommo não está ligado neste endereço do sistema.");
    const contato = CONTATO_FORNECEDOR[fornecedor];
    if (!contato) throw new Aviso(`A ${fornecedor} não recebe pelo Kommo. Copie o texto e mande.`);
    const l = await lote(id, "comprado"), quais = new Set(ids), dele = l.itens.filter((i) => quais.has(i.id) && i.situacao === "comprada" && i.fornecedor === fornecedor && !i.hunterOs && !i.pedidoEm);
    if (!dele.length || dele.length !== quais.size) throw new Aviso("A lista mudou. Feche, abra o pedido de novo e confira.");
    const { data: f } = await admin.from("fornecedores").select("contato").eq("nome", fornecedor).maybeSingle();
    const texto = textoCompra(fornecedor, dele.map((i) => ({ codigo: i.usado || i.codigo, qtd: i.qtd, preco: i.preco })), f?.contato);
    if (texto !== textoVisto) throw new Aviso("O texto mudou depois que você abriu. Feche, abra de novo e confira.");
    if (PEDIDO_EM_TESTE) {
      const r = await enviarPedidoPeloKommo(pedidoKommo, CONTATO_KOMMO_ENSAIO, texto);
      if (!r.ok) throw new Aviso(`O teste não saiu: ${r.motivo}`);
      return { ok: `Teste da compra na ${fornecedor} mandado para o seu celular. O fornecedor não recebeu nada.` };
    }
    // Marca antes de mandar: só quem marca envia, então dois toques não compram duas vezes.
    const agora = new Date().toISOString(), itens = () => admin.from("compras_itens");
    const { data: meus, error } = await itens().update({ pedido_em: agora, pedido_por: eu.id }).in("id", [...quais]).eq("situacao", "comprada").is("pedido_em", null).select("id");
    checar(error);
    const soltar = async () => { if (meus?.length) checar((await itens().update({ pedido_em: null, pedido_por: null }).in("id", meus.map((m) => m.id)).eq("situacao", "comprada").eq("pedido_em", agora)).error); };
    if (meus?.length !== dele.length) { await soltar(); throw new Aviso("Este pedido já foi feito. Atualize a tela."); }
    const r = await enviarPedidoPeloKommo(pedidoKommo, contato, texto);
    if (!r.ok && !r.incerto) { await soltar(); throw new Aviso(`O pedido não saiu: ${r.motivo}`); }
    for (const o of new Set(dele.map((i) => i.os))) if (o) await registrar(admin, primeiro(eu.nome), `Pedido feito na ${fornecedor} pelo Kommo${r.ok ? "" : ", sem confirmação"}`, { id: o, lote: id });
    return { ok: r.ok ? `Pedido mandado para a ${fornecedor} pelo Kommo.` : `O Kommo não confirmou o envio para a ${fornecedor}. Confira na conversa antes de mandar de novo.` };
  });
}

/**
 * Na hora de pedir, o fornecedor mudou o preço. Mais barato: vale o novo. Mais caro: a peça sai desta compra e volta
 * para o Marcus aprovar, num lote dela, com o preço de antes e o de agora escritos.
 */
export async function precoMudou(id: number, fornecedor: string, precos: Record<number, number>): Promise<R> {
  return agir(async ({ eu, admin, lote }) => {
    const l = await lote(id, "comprado"), novo = (i: ItemCompra) => Math.round(Number(precos[i.id]) * 100) / 100;
    const dele = l.itens.filter((i) => Object.hasOwn(precos, i.id) && i.situacao === "comprada" && i.fornecedor === fornecedor && !i.hunterOs && !i.pedidoEm);
    if (!dele.length || dele.length !== Object.keys(precos).length) throw new Aviso("A lista mudou. Feche, abra o pedido de novo e confira.");
    if (dele.some((i) => !(novo(i) > 0 && novo(i) < 1e6))) throw new Aviso("Confira o preço novo.");
    const mudou = dele.filter((i) => novo(i) !== i.preco), sobem = mudou.filter((i) => novo(i) > (i.preco ?? 0)), descem = mudou.filter((i) => !sobem.includes(i));
    if (!mudou.length) throw new Aviso("O preço é o mesmo que já foi aprovado.");
    const agora = new Date().toISOString(), sai = new Set(sobem.map((i) => i.id));
    const guardar = async (onde: number, l1: ItemCompra[]) => {
      const porGrupo = [...new Map(l1.map((i) => [grupoDoItem(i), i])).entries()];
      checar((await admin.from("compras_respostas").insert(porGrupo.map(([grupo, i]) => ({ lote_id: onde, grupo, codigo: i.usado || i.codigo, fornecedor, nao_tem: false, preco: novo(i), qtd_tem: null, prazo: i.prazo, respondido_em: agora, por: eu.id })))).error);
    };
    for (const i of descem) checar((await admin.from("compras_itens").update({ preco: novo(i) }).eq("id", i.id).eq("situacao", "comprada").is("pedido_em", null)).error);
    if (descem.length) await guardar(id, descem);
    if (!sobem.length) return { ok: "Preço menor gravado. Pode fazer o pedido." };

    const nomes = [...new Map(sobem.map((i) => [i.usado || i.codigo, `${i.nome}, de ${reais(i.preco ?? 0)} para ${reais(novo(i))}`])).values()];
    const continua = l.itens.some((i) => i.situacao === "comprada" && i.fornecedor === fornecedor && !sai.has(i.id));
    // Nasce fora da fila de aprovação e só entra nela completo: o gestor não abre um lote pela metade.
    const para = await criarLote(admin, eu.id, l.urgente), grupos = new Set(sobem.map(grupoDoItem));
    const levar = l.linhas.filter((x) => grupos.has(x.grupo)).flatMap((x) => x.cotacoes.filter((c) => c.respondido).map((c) => {
      const este = c.fornecedor === fornecedor;
      return { lote_id: para, grupo: x.grupo, fornecedor: c.fornecedor, marcado: true, escolhido: este, enviado_em: agora, respondido_em: agora, nao_tem: c.naoTem, preco: este ? novo(sobem.find((i) => grupoDoItem(i) === x.grupo)!) : c.preco, qtd_tem: c.qtdTem, prazo: c.prazo };
    }));
    if (levar.length) checar((await admin.from("compras_cotacoes").upsert(levar, { onConflict: "lote_id,grupo,fornecedor" })).error);
    await guardar(para, sobem);
    for (const i of sobem) checar((await admin.from("compras_itens").update({ lote_id: para, situacao: "marcus", preco: novo(i), decidido_em: null }).eq("id", i.id).eq("situacao", "comprada").is("pedido_em", null)).error);
    // A viagem até o fornecedor só conta de novo se nada mais desta compra sai dele.
    checar((await admin.from("compras_lotes").update({ situacao: "marcus", enviado_em: agora, enviado_por: eu.id, motivo: `A ${fornecedor} aumentou o preço depois da sua aprovação: ${nomes.join("; ")}.`.slice(0, 300), fretes: continua ? { ...l.fretes, [fornecedor]: 0 } : l.fretes }).eq("id", para)).error);
    await fecharSeAcabou(admin, id);
    for (const i of sobem) if (i.os) await registrar(admin, primeiro(eu.nome), `A ${fornecedor} mudou o preço de ${i.nome}: ${reais(i.preco ?? 0)} para ${reais(novo(i))}. Voltou para aprovar`, { id: i.os, chave: i.chave, lote: para });
    const nums = [...new Set(sobem.map((i) => i.n).filter(Boolean))], quem = await avisarEquipe("gestores", `A ${fornecedor} mudou o preço de uma compra que você já tinha aprovado${nums.length ? `, OS ${nums.join(", ")}` : ""}. O pedido espera a sua avaliação na Gerência, compra ${para}.`, { tela: `/gerencia/compras?lote=${para}` });
    return { ok: `Voltou para o Marcus aprovar, no lote ${para}${quem.length ? "" : ", mas a Chavinha não respondeu: avise à parte"}.${descem.length ? " O que ficou mais barato já está gravado." : ""}` };
  });
}

const un = (q: number) => `${String(q).replace(".", ",")} un.`;
/**
 * Chegou a compra do fornecedor. `veio` = quantas de cada item: o que veio vai para a sacola. O que faltou vai para outro
 * fornecedor, no próximo lote, ou continua a caminho quando ele manda depois; nos dois casos a Chavinha avisa o gestor.
 * Sem nota, o PCP cobra; com nota, a Patricia dá a entrada.
 * `dif`: o que veio diferente. Preço cobrado vale daqui em diante; peça errada ou com defeito conta como não recebida.
 */
export async function chegouCompra(id: number, fornecedor: string, veio: Record<number, number>, nota: boolean, resto: "outro" | "depois" = "outro", dif: { precos?: Record<number, number>; motivos?: Record<number, MotivoFalta> } = {}): Promise<R> {
  return agir(async ({ eu, admin, of, r, lote }) => {
    const l = await lote(id, "comprado"), dele = l.itens.filter((i) => i.situacao === "comprada" && i.fornecedor === fornecedor);
    if (!dele.length) throw new Aviso("Nada a receber deste fornecedor. Atualize a tela.");
    if (Object.keys(veio).some((k) => !dele.some((i) => i.id === Number(k)))) throw new Aviso("A lista mudou. Atualize a tela e confira.");
    if (dele.some((i) => i.hunterOs && ![0, i.qtd].includes(Number(veio[i.id]) || 0))) throw new Aviso("Peça do Hunter: tire todas ou nenhuma.");
    for (const [k, v] of Object.entries(dif.precos ?? {})) if (!dele.some((i) => i.id === Number(k) && !i.hunterOs) || !(v > 0 && v <= 100000)) throw new Aviso("Confira o preço cobrado.");
    for (const [k, v] of Object.entries(dif.motivos ?? {})) if (!dele.some((i) => i.id === Number(k) && !i.hunterOs) || !["errada", "defeito"].includes(v)) throw new Aviso("A lista mudou. Atualize a tela e confira.");
    const contas = receber(dele, veio), diferente: Record<string, unknown>[] = [], recados: string[] = [], agora = new Date().toISOString(), notas: string[] = [], faltou: { id: number; qtd: number; i: (typeof dele)[number] & { motivo?: MotivoFalta } }[] = [], sim: (typeof dele) = [];
    for (const c of contas) {
      const i = { ...dele.find((x) => x.id === c.id)! }, cobrado = Math.round((dif.precos?.[c.id] ?? i.preco ?? 0) * 100) / 100, motivo = dif.motivos?.[c.id];
      const linha = { lote_id: id, bling_id: i.os, codigo: i.usado || i.codigo, nome: i.nome, fornecedor, preco_combinado: i.preco, por: eu.id }, dona = i.n ? `OS ${i.n}` : "estoque";
      if (c.veio > 0 && !i.hunterOs && cobrado > 0 && cobrado !== i.preco) {
        diferente.push({ ...linha, tipo: "preco", qtd: c.veio, preco_cobrado: cobrado });
        recados.push(`${linha.codigo}, ${dona}: cobrou ${reais(cobrado)}${i.preco ? `, o aprovado era ${reais(i.preco)}` : ""}`);
        i.preco = cobrado;
      }
      if (c.falta > 0 && motivo) {
        diferente.push({ ...linha, tipo: motivo, qtd: c.falta, preco_cobrado: null });
        recados.push(`${linha.codigo}, ${dona}: ${un(c.falta)} ${motivo === "errada" ? "de peça errada" : "com defeito"}`);
      }
      if (!(c.veio > 0)) faltou.push({ id: i.id, qtd: i.qtd, i: { ...i, motivo } });
      else if (c.falta > 0) { faltou.push({ id: await dividirItem(admin, i.id, c.veio), qtd: c.falta, i: { ...i, motivo } }); sim.push({ ...i, qtd: c.veio }); }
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
        if (i.hunterOs) await admin.from("hunter_pecas_usadas").upsert({ os_bling_id: i.hunterOs, codigo: i.usado || i.codigo, destino_os_bling_id: i.os, nao_serve: false, usado_por: eu.id }, { onConflict: "os_bling_id,codigo" });
        if (i.hunterOs) { const nota = await anotarDoacao({ doadora: i.hunterOs, codigo: i.usado || i.codigo, destino: i.os, quem: eu.nome }); if (nota) notas.push(nota); }
        if (impedida) await avisarEquipe("pcp", `Chegou ${i.nome} da OS ${o!.n}, que está impedida. Guarde no estoque.`, { os: o!.n });
        else if (o && fase(o) === "separar" && !o.esperaLavar) await darSacola(admin, o.id);
        else if (o) await avisarEquipe("pcp", `Chegou ${i.nome} da OS ${o.n}, que já está na oficina. Leve para a bancada.`, { os: o.n });
        await registrar(admin, primeiro(eu.nome), `Chegou ${i.nome}, ${un(i.qtd)}, ${origem}`, { id: i.os, chave: i.chave, lote: id });
      }
      checar((await admin.from("compras_itens").update({ situacao: "chegou", chegou_em: agora, preco: i.preco }).eq("id", i.id)).error);
    }
    const comprei = sim.filter((i) => !i.hunterOs).map((i) => i.id), guardei = await chegou(comprei, nota === true, eu.id), hunter = fornecedor === "Hunter", depois = resto === "depois" && !hunter;
    let proximo: number | null = null;
    if (faltou.length && !depois) {
      const [agoraLote] = await carregarLotes(id);
      proximo = await passarParaProximo(admin, agoraLote, faltou.map((x) => x.id), eu.id, r, { sem: fornecedor });
      if (hunter) await admin.from("compras_itens").update({ hunter_os: null }).in("id", faltou.map((x) => x.id));
    }
    // O recebimento já valeu: uma falha aqui não desfaz a entrega, e o Marcus recebe o recado do mesmo jeito.
    if (diferente.length) { const { error } = await admin.from("compras_divergencias").insert(diferente); if (error) console.error("divergencia da compra", error.message); }
    if (recados.length) await avisarEquipe("gestores", `Entrega da ${fornecedor}, lote ${id}, diferente do aprovado: ${recados.slice(0, 8).join("; ")}${recados.length > 8 ? ` e mais ${recados.length - 8}` : ""}.`, { tela: `/pcp/compra?lote=${id}` });
    if (faltou.length && !hunter) {
      for (const x of faltou) if (x.i.os) await registrar(admin, primeiro(eu.nome), `${fornecedor} ${x.i.motivo === "errada" ? "mandou errada a peça" : x.i.motivo === "defeito" ? "mandou com defeito a peça" : "não entregou"} ${x.i.nome}, ${un(x.qtd)}: ${depois ? "manda depois" : "procurar outro fornecedor"}`, { id: x.i.os, chave: x.i.chave, lote: id });
      const lista = faltou.slice(0, 8).map((x) => `${x.i.usado || x.i.codigo}, ${un(x.qtd)}${x.i.n ? `, OS ${x.i.n}` : ", estoque"}`).join("; ");
      await avisarEquipe("gestores", `Faltou peça na entrega da ${fornecedor}, lote ${id}: ${lista}${faltou.length > 8 ? ` e mais ${faltou.length - 8}` : ""}. ${depois ? "O fornecedor manda depois." : `${primeiro(eu.nome)} vai procurar outro fornecedor.`}`, { tela: `/pcp/compra?lote=${id}` });
    }
    await fecharSeAcabou(admin, id);
    return { ok: `${sim.length} peça${sim.length === 1 ? "" : "s"} recebida${sim.length === 1 ? "" : "s"}.${!comprei.length ? "" : !guardei ? " Não consegui pôr na lista de entradas: avise a Patricia." : nota ? "" : " A nota fica para cobrar."}${proximo ? ` O que não veio foi para o lote ${proximo}, com outro fornecedor.` : faltou.length ? " O que faltou continua a caminho." : ""}${notas.length ? ` ${notas.join(" ")}` : ""}` };
  });
}

/** A peça errada ou com defeito voltou ao fornecedor. */
export async function devolvida(divergencia: number): Promise<R> {
  return agir(async ({ eu, admin }) => {
    const { data, error } = await admin.from("compras_divergencias").update({ devolvida_em: new Date().toISOString(), devolvida_por: eu.id }).eq("id", divergencia).in("tipo", ["errada", "defeito"]).is("devolvida_em", null).select("fornecedor, nome");
    checar(error);
    if (!data?.length) throw new Aviso("Esta peça já foi marcada. Atualize a tela.");
    return { ok: `${data[0].nome}: devolvida à ${data[0].fornecedor}.` };
  });
}
