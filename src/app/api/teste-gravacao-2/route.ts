import { exigirGestor } from "@/lib/usuario";
import { blingEscrever, blingGet, ErroBling } from "@/lib/bling";
import { proximoNumero } from "@/lib/bling-gravacao";
import { corpoParaPut } from "@/lib/revisao-ia-servidor";
import { hojeManaus } from "@/lib/atendimento";
import { CATEGORIA_VENDA_SERVICOS, MARCA_BSH_FLOW, MARCA_TESTE, VENDEDORES_BLING } from "@/lib/os-para-bling";
import { campos, caminho, conferir2, CONTATO_TESTE, MARCA2, somaDaTela, T2, type Estado, type Lida } from "@/lib/teste-gravacao";
import { daqui, ler, pausa, procurar, resumo, rota, saldos } from "@/lib/teste-gravacao-servidor";

// Teste 2 (gestor, 01/01/2027): envio repetido e interrompido, só na OS criada aqui. Um passo por pedido.
export const maxDuration = 120;

const ver = (o: Lida) => ({ ...resumo(o), somaDaTela: somaDaTela(o) });
const enviar = (id: number, antes: Lida, e: Estado, limite?: number) =>
  blingEscrever("PUT", `/ordens/servico/${id}`, { ...corpoParaPut(antes, String(antes.observacoesInternas ?? "")), ...campos(e) }, limite);

/** Quantas OS de hoje do TESTE BSH têm a marca deste teste (tem que ser 1). */
async function quantas(): Promise<number> {
  const hoje = hojeManaus(); let n = 0;
  const l = (await blingGet<{ data?: { id: number }[] }>("/ordens/servico", { idContato: CONTATO_TESTE, dataInicial: hoje, dataFinal: hoje, limite: 100, pagina: 1 })).data ?? [];
  for (const o of l.slice(0, 10)) if (daqui(await ler(o.id), MARCA2)) n++;
  return n;
}

/** Corta a ligação no meio do envio, relê e só manda de novo se o Bling não tiver gravado. */
async function cortar(id: number, antes: Lida, alvo: Estado, limite: number) {
  let corte = "o Bling respondeu antes do corte";
  try { await enviar(id, antes, alvo, limite); } catch (e) { if (!(e instanceof ErroBling) || e.codigo !== "INCERTO") throw e; corte = "ligação cortada, resultado incerto"; }
  await new Promise((r) => setTimeout(r, 5000));
  const achada = await ler(id), gravou = !conferir2(alvo, achada).length;
  // Nem o novo nem o anterior inteiro = gravação pela metade.
  const intacta = JSON.stringify([achada.pecas, achada.servicos, achada.total, achada.observacoesServico]) === JSON.stringify([antes.pecas, antes.servicos, antes.total, antes.observacoesServico]);
  if (!gravou && !intacta) return { ok: false, corte, encontrei: "gravação pela metade", lida: ver(achada), difs: conferir2(alvo, achada) };
  if (!gravou) { await pausa(); await enviar(id, achada, alvo); }
  const lida = await ler(id), difs = conferir2(alvo, lida);
  return { ok: !difs.length, corte, encontrei: gravou ? "já estava gravado, não reenviei" : "não tinha gravado, enviei de novo", difs, lida: ver(lida) };
}

export async function POST(req: Request) {
  await exigirGestor();
  if (req.headers.get("x-teste-gravacao") !== "1") return Response.json({ ok: false, erro: "Pedido recusado." }, { status: 400 });
  const { passo, id: pedido } = (await req.json()) as { passo: string; id?: number };
  try {
    if (passo === "preparar") {
      const achada = await procurar(MARCA2), r = await rota();
      const aberto = r.id("Em aberto"), orcada = r.id("Orçada"), sucata = r.id("Sucata"), cons = r.id("Aguardando consultor");
      const c = [caminho(r.ts, aberto, orcada, []), caminho(r.ts, orcada, sucata, [aberto]), caminho(r.ts, cons, sucata, [aberto]), caminho(r.ts, aberto, sucata, [])];
      return Response.json({ ok: c.every(Boolean), id: achada?.id ?? null, existente: achada ? ver(achada.os) : null, saldos: await saldos() });
    }
    if (passo === "criar" || passo === "criar-de-novo") {
      const achada = await procurar(MARCA2);
      if (achada) return Response.json({ ok: passo === "criar" || (await quantas()) === 1, id: achada.id, jaExistia: true, lida: ver(achada.os) });
      if (passo === "criar-de-novo") throw new Error("Não achei a OS que já devia existir. Nada foi gravado.");
      const c = (await blingGet<{ data?: { nome?: string } }>(`/contatos/${CONTATO_TESTE}`)).data;
      if (!/TESTE\s*BSH/i.test(c?.nome ?? "")) throw new Error("O contato não é o TESTE BSH. Nada foi gravado.");
      const numero = String((await proximoNumero()).numero);
      const r = await blingEscrever<{ data?: { id?: number } }>("POST", "/ordens/servico", {
        numero, data: hojeManaus(), vendedor: { id: VENDEDORES_BLING[0].id }, contato: { id: CONTATO_TESTE }, categoria: { id: CATEGORIA_VENDA_SERVICOS },
        equipamento: "FURADEIRA DE TESTE 127V", descricaoProblema: "TESTE DO SISTEMA, NAO E SERVICO REAL", observacoes: "Acessórios: nenhum",
        observacoesInternas: [MARCA_TESTE, MARCA2, MARCA_BSH_FLOW].join("\n"), ...campos(T2.inicial),
      });
      const id = Number(r.json?.data?.id);
      if (!id) throw new Error("O Bling não devolveu o ID da OS.");
      const lida = await ler(id), difs = conferir2(T2.inicial, lida);
      return Response.json({ ok: !difs.length, id, difs, lida: ver(lida) });
    }
    const id = Number(pedido);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Falta a OS do teste.");
    const antes = await ler(id);
    if (!daqui(antes, MARCA2)) throw new Error("Esta OS não é a do teste 2. Nada foi gravado.");
    const r = await rota(), sit = Number(antes.situacao?.id);
    if (passo !== "sucata" && sit !== r.id("Em aberto")) throw new Error("A OS do teste não está Em aberto. Nada foi gravado.");
    await pausa();
    if (passo === "orcamento") {
      await enviar(id, antes, T2.orcamento);
      const lida = await ler(id), difs = conferir2(T2.orcamento, lida);
      return Response.json({ ok: !difs.length, id, difs, lida: ver(lida) });
    }
    if (passo === "repetir") {
      // Duas vezes seguidas, sem reler no meio, como um clique duplo.
      await enviar(id, antes, T2.orcamento); await pausa(); await enviar(id, antes, T2.orcamento);
      const lida = await ler(id), difs = conferir2(T2.orcamento, lida);
      return Response.json({ ok: !difs.length, id, difs, lida: ver(lida) });
    }
    if (passo === "corte-curto") return Response.json({ id, ...(await cortar(id, antes, T2.corteCurto, 60)) });
    if (passo === "corte-longo") return Response.json({ id, ...(await cortar(id, antes, T2.corteLongo, 350)) });
    if (passo === "so-situacao" || passo === "sucata") {
      // Conteúdo já gravado e situação parada no meio: confere o conteúdo e manda só a situação.
      const difsAntes = conferir2(T2.corteLongo, antes);
      if (passo === "so-situacao" && difsAntes.length) return Response.json({ ok: false, id, erro: "Conteúdo diferente do esperado: não mudei a situação.", difs: difsAntes });
      const alvo = passo === "sucata" ? r.id("Sucata") : r.id("Orçada");
      const por = caminho(r.ts, sit, alvo, passo === "sucata" ? [r.id("Em aberto"), r.id("Aguardando consultor")] : []);
      if (!por) throw new Error(`O Bling não permite ir de ${r.nome(sit)} para ${r.nome(alvo)}.`);
      for (const s of por) { await pausa(); await blingEscrever("PATCH", `/ordens/servico/${id}/situacoes/${s}`); }
      const lida = await ler(id), difs = passo === "sucata" ? [] : conferir2(T2.corteLongo, lida);
      return Response.json({ ok: Number(lida.situacao?.id) === alvo && !difs.length, id, difs, lida: ver(lida), ...(passo === "sucata" ? { saldos: await saldos(), osComAMarca: await quantas() } : {}) });
    }
    throw new Error("Passo desconhecido.");
  } catch (e) {
    return Response.json({ ok: false, codigo: e instanceof ErroBling ? e.codigo : "ERRO", erro: e instanceof Error ? e.message : "erro" });
  }
}
