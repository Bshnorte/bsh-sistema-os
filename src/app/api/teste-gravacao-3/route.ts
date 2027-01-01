import { exigirGestor } from "@/lib/usuario";
import { blingEscrever, blingGet, ErroBling } from "@/lib/bling";
import { proximoNumero } from "@/lib/bling-gravacao";
import { corpoParaPut } from "@/lib/revisao-ia-servidor";
import { hojeManaus } from "@/lib/atendimento";
import { CATEGORIA_VENDA_SERVICOS, MARCA_BSH_FLOW, MARCA_TESTE, VENDEDORES_BLING } from "@/lib/os-para-bling";
import { campos, caminho, conferir2, CONTATO_TESTE, MARCA3, retrato, somaDaTela, T3, type Estado, type Lida } from "@/lib/teste-gravacao";
import { daqui, ler, pausa, procurar, resumo, rota, saldos } from "@/lib/teste-gravacao-servidor";

// Teste 3 (gestor, 01/01/2027): duas pessoas alterando a mesma OS, só na OS criada aqui.
// A fila abaixo vale dentro deste pedido: prova a regra, não é a fila definitiva (essa fica no banco).
export const maxDuration = 120;

const ver = (o: Lida) => ({ ...resumo(o), somaDaTela: somaDaTela(o) });
/** Salva a OS inteira a partir do que a pessoa tinha aberto na tela dela. */
const salvar = (id: number, aberta: Lida, e: Estado) =>
  blingEscrever("PUT", `/ordens/servico/${id}`, { ...corpoParaPut(aberta, String(aberta.observacoesInternas ?? "")), ...campos(e) });

const fila = new Map<number, Promise<unknown>>();
/** Um envio por vez em cada OS; relê antes e não grava se a OS mudou desde que a pessoa abriu. */
function salvarProtegido(id: number, aberta: Lida, e: Estado): Promise<"gravou" | "barrada"> {
  const vez = (fila.get(id) ?? Promise.resolve()).catch(() => null).then(async () => {
    if (retrato(await ler(id)) !== retrato(aberta)) return "barrada" as const;
    await pausa(); await salvar(id, aberta, e);
    return "gravou" as const;
  });
  fila.set(id, vez);
  return vez;
}
const igual = (e: Estado, l: Lida) => !conferir2(e, l, MARCA3).length;
const quem = (l: Lida) => igual(T3.ambos, l) ? "as duas alterações" : igual(T3.um, l) ? "só a da pessoa 1" : igual(T3.dois, l) ? "só a da pessoa 2" : igual(T3.base, l) ? "nenhuma" : "MISTURA";
/** Volta a OS ao ponto de partida e devolve o que as duas pessoas têm aberto. */
async function comecar(id: number, antes: Lida): Promise<Lida> {
  await salvar(id, antes, T3.base);
  const l = await ler(id);
  if (!igual(T3.base, l)) throw new Error("A OS não voltou ao ponto de partida.");
  await pausa();
  return l;
}

/** Quantas OS de hoje do TESTE BSH têm a marca deste teste (tem que ser 1). */
async function quantas(): Promise<number> {
  const hoje = hojeManaus(); let n = 0;
  const l = (await blingGet<{ data?: { id: number }[] }>("/ordens/servico", { idContato: CONTATO_TESTE, dataInicial: hoje, dataFinal: hoje, limite: 100, pagina: 1 })).data ?? [];
  for (const o of l.slice(0, 10)) if (daqui(await ler(o.id), MARCA3)) n++;
  return n;
}

export async function POST(req: Request) {
  await exigirGestor();
  if (req.headers.get("x-teste-gravacao") !== "1") return Response.json({ ok: false, erro: "Pedido recusado." }, { status: 400 });
  const { passo, id: pedido } = (await req.json()) as { passo: string; id?: number };
  try {
    if (passo === "preparar") {
      const achada = await procurar(MARCA3), r = await rota();
      const aberto = r.id("Em aberto"), orcada = r.id("Orçada"), sucata = r.id("Sucata"), cons = r.id("Aguardando consultor");
      const c = [caminho(r.ts, aberto, orcada, []), caminho(r.ts, orcada, sucata, [aberto]), caminho(r.ts, cons, sucata, [aberto]), caminho(r.ts, aberto, sucata, [])];
      return Response.json({ ok: c.every(Boolean), id: achada?.id ?? null, existente: achada ? ver(achada.os) : null, saldos: await saldos() });
    }
    if (passo === "criar") {
      const achada = await procurar(MARCA3);
      if (achada) return Response.json({ ok: true, id: achada.id, jaExistia: true, lida: ver(achada.os) });
      const c = (await blingGet<{ data?: { nome?: string } }>(`/contatos/${CONTATO_TESTE}`)).data;
      if (!/TESTE\s*BSH/i.test(c?.nome ?? "")) throw new Error("O contato não é o TESTE BSH. Nada foi gravado.");
      const numero = String((await proximoNumero()).numero);
      const r = await blingEscrever<{ data?: { id?: number } }>("POST", "/ordens/servico", {
        numero, data: hojeManaus(), vendedor: { id: VENDEDORES_BLING[0].id }, contato: { id: CONTATO_TESTE }, categoria: { id: CATEGORIA_VENDA_SERVICOS },
        equipamento: "FURADEIRA DE TESTE 127V", descricaoProblema: "TESTE DO SISTEMA, NAO E SERVICO REAL", observacoes: "Acessórios: nenhum",
        observacoesInternas: [MARCA_TESTE, MARCA3, MARCA_BSH_FLOW].join("\n"), ...campos(T3.inicial),
      });
      const id = Number(r.json?.data?.id);
      if (!id) throw new Error("O Bling não devolveu o ID da OS.");
      const lida = await ler(id), difs = conferir2(T3.inicial, lida, MARCA3);
      return Response.json({ ok: !difs.length, id, difs, lida: ver(lida) });
    }
    const id = Number(pedido);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Falta a OS do teste.");
    const antes = await ler(id);
    if (!daqui(antes, MARCA3)) throw new Error("Esta OS não é a do teste 3. Nada foi gravado.");
    const r = await rota(), sit = Number(antes.situacao?.id);
    if (passo !== "sucata" && sit !== r.id("Em aberto")) throw new Error("A OS do teste não está Em aberto. Nada foi gravado.");
    await pausa();
    if (passo === "atrasado-sem") {
      const aberta = await comecar(id, antes);
      await salvar(id, aberta, T3.um); await pausa(); await salvar(id, aberta, T3.dois);
      const lida = await ler(id), ficou = quem(lida);
      return Response.json({ ok: ficou !== "MISTURA", id, ficou, avisoDoBling: "nenhum, os dois envios foram aceitos", lida: ver(lida) });
    }
    if (passo === "juntos-sem") {
      const aberta = await comecar(id, antes);
      const res = await Promise.allSettled([salvar(id, aberta, T3.um), salvar(id, aberta, T3.dois)]);
      await new Promise((s) => setTimeout(s, 3000));
      const lida = await ler(id), ficou = quem(lida);
      return Response.json({ ok: ficou !== "MISTURA", id, ficou, envios: res.map((x) => (x.status === "fulfilled" ? `aceito (${x.value.status})` : String(x.reason))), lida: ver(lida) });
    }
    if (passo === "atrasado-com" || passo === "juntos-com") {
      const aberta = await comecar(id, antes);
      const res = passo === "juntos-com"
        ? await Promise.all([salvarProtegido(id, aberta, T3.um), salvarProtegido(id, aberta, T3.dois)])
        : [await salvarProtegido(id, aberta, T3.um), await salvarProtegido(id, aberta, T3.dois)];
      const meio = await ler(id), ficouAntes = quem(meio);
      // A pessoa barrada reabre a OS atual e refaz a alteração dela por cima.
      const depois = await salvarProtegido(id, meio, T3.ambos);
      const lida = await ler(id), ficou = quem(lida);
      return Response.json({ ok: res.join() === "gravou,barrada" && ficouAntes === "só a da pessoa 1" && depois === "gravou" && ficou === "as duas alterações", id, pessoa1: res[0], pessoa2: res[1], ficouAntes, pessoa2DepoisDeReabrir: depois, ficou, difs: conferir2(T3.ambos, lida, MARCA3), lida: ver(lida) });
    }
    if (passo === "situacao") {
      const aberta = await comecar(id, antes);
      const por = caminho(r.ts, sit, r.id("Orçada"), []);
      if (!por) throw new Error("O Bling não permite ir para Orçada.");
      for (const s of por) { await pausa(); await blingEscrever("PATCH", `/ordens/servico/${id}/situacoes/${s}`); }
      const comProtecao = await salvarProtegido(id, aberta, T3.dois);
      await pausa(); await salvar(id, aberta, T3.dois);
      const lida = await ler(id), ficou = quem(lida);
      // O que interessa aqui é observar: a situação nova sobrevive a quem salva a OS antiga?
      return Response.json({ ok: comProtecao === "barrada" && ficou === "só a da pessoa 2", id, comProtecao, semProtecao: ficou, situacaoDepois: r.nome(Number(lida.situacao?.id)), lida: ver(lida) });
    }
    if (passo === "sucata") {
      const por = caminho(r.ts, sit, r.id("Sucata"), [r.id("Em aberto"), r.id("Aguardando consultor")]);
      if (!por) throw new Error(`O Bling não permite ir de ${r.nome(sit)} para Sucata.`);
      for (const s of por) { await pausa(); await blingEscrever("PATCH", `/ordens/servico/${id}/situacoes/${s}`); }
      const lida = await ler(id);
      return Response.json({ ok: Number(lida.situacao?.id) === r.id("Sucata"), id, lida: ver(lida), saldos: await saldos(), osComAMarca: await quantas() });
    }
    throw new Error("Passo desconhecido.");
  } catch (e) {
    return Response.json({ ok: false, codigo: e instanceof ErroBling ? e.codigo : "ERRO", erro: e instanceof Error ? e.message : "erro" });
  }
}
