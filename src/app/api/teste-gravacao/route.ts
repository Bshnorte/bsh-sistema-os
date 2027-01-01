import { exigirGestor } from "@/lib/usuario";
import { blingEscrever, blingGet, ErroBling } from "@/lib/bling";
import { proximoNumero } from "@/lib/bling-gravacao";
import { corpoParaPut } from "@/lib/revisao-ia-servidor";
import { hojeManaus } from "@/lib/atendimento";
import { CATEGORIA_VENDA_SERVICOS, MARCA_BSH_FLOW, MARCA_TESTE, VENDEDORES_BLING } from "@/lib/os-para-bling";
import { campos, caminho, comparar, CONTATO_TESTE, INICIAL, MARCA, PASSOS } from "@/lib/teste-gravacao";
import { daqui, ler, pausa, procurar, resumo, rota, saldos } from "@/lib/teste-gravacao-servidor";

// Teste 1 (gestor, 01/01/2027), só na OS do cliente TESTE BSH criada aqui. Um passo por pedido.
// Não faz parte das telas da equipe: fica só no endereço de teste desta branch.
export const maxDuration = 120;

export async function POST(req: Request) {
  await exigirGestor();
  if (req.headers.get("x-teste-gravacao") !== "1") return Response.json({ ok: false, erro: "Pedido recusado." }, { status: 400 });
  const { passo, id: pedido } = (await req.json()) as { passo: string; id?: number };
  try {
    if (passo === "preparar") {
      const achada = await procurar();
      const r = await rota();
      const aberto = r.id("Em aberto"), orcada = r.id("Orçada"), sucata = r.id("Sucata"), cons = r.id("Aguardando consultor");
      const meios = [aberto, cons];
      const ida = caminho(r.ts, aberto, orcada, []), volta = caminho(r.ts, orcada, sucata, meios), voltaConsultor = caminho(r.ts, cons, sucata, meios), direta = caminho(r.ts, aberto, sucata, []);
      return Response.json({ ok: Boolean(ida && volta && voltaConsultor && direta), id: achada?.id ?? null, existente: achada ? resumo(achada.os) : null, caminhos: { ida, volta, voltaConsultor, direta }, saldos: await saldos() });
    }
    if (passo === "criar") {
      const achada = await procurar();
      if (achada) return Response.json({ ok: true, id: achada.id, jaExistia: true, lida: resumo(achada.os) });
      const c = (await blingGet<{ data?: { nome?: string } }>(`/contatos/${CONTATO_TESTE}`)).data;
      if (!/TESTE\s*BSH/i.test(c?.nome ?? "")) throw new Error("O contato não é o TESTE BSH. Nada foi gravado.");
      const numero = String((await proximoNumero()).numero);
      const r = await blingEscrever<{ data?: { id?: number } }>("POST", "/ordens/servico", {
        numero, data: hojeManaus(), vendedor: { id: VENDEDORES_BLING[0].id }, contato: { id: CONTATO_TESTE }, categoria: { id: CATEGORIA_VENDA_SERVICOS },
        equipamento: "FURADEIRA DE TESTE 127V", descricaoProblema: "TESTE DO SISTEMA, NAO E SERVICO REAL", observacoes: "Acessórios: nenhum",
        observacoesInternas: [MARCA_TESTE, MARCA, MARCA_BSH_FLOW].join("\n"), ...campos(INICIAL),
      });
      const id = Number(r.json?.data?.id);
      if (!id) throw new Error("O Bling não devolveu o ID da OS.");
      const lida = await ler(id);
      return Response.json({ ok: true, id, difs: comparar(INICIAL, null, lida), lida: resumo(lida) });
    }
    const id = Number(pedido);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Falta a OS do teste.");
    const antes = await ler(id);
    if (!daqui(antes)) throw new Error("Esta OS não é a do teste. Nada foi gravado.");
    const r = await rota();
    if (/^\d$/.test(passo)) {
      const p = PASSOS[Number(passo)];
      if (!p) throw new Error("Passo desconhecido.");
      if (Number(antes.situacao?.id) !== r.id("Em aberto")) throw new Error("A OS do teste não está Em aberto. Nada foi gravado.");
      await pausa();
      await blingEscrever("PUT", `/ordens/servico/${id}`, { ...corpoParaPut(antes, String(antes.observacoesInternas ?? "")), ...campos(p.estado) });
      const lida = await ler(id), difs = comparar(p.estado, antes, lida);
      return Response.json({ ok: !difs.length, id, difs, lida: resumo(lida) });
    }
    if (passo === "orcada" || passo === "sucata") {
      const alvo = passo === "orcada" ? r.id("Orçada") : r.id("Sucata");
      const por = caminho(r.ts, Number(antes.situacao?.id), alvo, passo === "orcada" ? [] : [r.id("Em aberto"), r.id("Aguardando consultor")]);
      if (!por) throw new Error(`O Bling não permite ir de ${r.nome(Number(antes.situacao?.id))} para ${r.nome(alvo)}.`);
      const avisos: unknown[] = [];
      for (const s of por) { await pausa(); const x = await blingEscrever<{ data?: { alertas?: unknown } }>("PATCH", `/ordens/servico/${id}/situacoes/${s}`); if (x.json?.data?.alertas) avisos.push(x.json.data.alertas); }
      const lida = await ler(id);
      // Mudar a situação não pode mexer no conteúdo.
      const igual = JSON.stringify([antes.pecas, antes.servicos, antes.total, antes.desconto, antes.observacoesServico]) === JSON.stringify([lida.pecas, lida.servicos, lida.total, lida.desconto, lida.observacoesServico]);
      const chegou = Number(lida.situacao?.id) === alvo;
      return Response.json({ ok: chegou && igual, id, caminho: por.map(r.nome), chegou, conteudoIgual: igual, avisos, lida: resumo(lida), ...(passo === "sucata" ? { saldos: await saldos() } : {}) });
    }
    throw new Error("Passo desconhecido.");
  } catch (e) {
    return Response.json({ ok: false, codigo: e instanceof ErroBling ? e.codigo : "ERRO", erro: e instanceof Error ? e.message : "erro" });
  }
}
