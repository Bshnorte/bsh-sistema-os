import { exigirGestor } from "@/lib/usuario";
import { blingEscrever, blingGet } from "@/lib/bling";
import { proximoNumero } from "@/lib/bling-gravacao";
import { relerUmaOs } from "@/lib/bling-situacoes";
import { hojeManaus } from "@/lib/atendimento";
import { CATEGORIA_VENDA_SERVICOS, MARCA_BSH_FLOW, MARCA_TESTE, VENDEDORES_BLING } from "@/lib/os-para-bling";
import { campos, caminho, conferir2, CONTATO_TESTE, difsGerais, somaDaTela, T2, type Estado, type Lida } from "@/lib/teste-gravacao";
import { daqui, ler, pausa, procurar, resumo, rota, saldos } from "@/lib/teste-gravacao-servidor";

// TEMPORÁRIO, só no endereço de teste (não mesclar): cria e encerra as 3 OS TESTE BSH da homologação da aprovação comercial.
// Não manda mensagem, não imprime, não baixa estoque: só usa passagens do Bling sem ação.
export const maxDuration = 120;
const MARCAS = { "1": "HOMOLOGACAO DECISAO 1 - 01/2027", "2": "HOMOLOGACAO DECISAO 2 - 01/2027", "3": "HOMOLOGACAO DECISAO 3 - 01/2027" };
const ESTADO: Estado = { ...T2.orcamento, desconto: { valor: 0, unidade: "REAL" } };
const MEIOS = ["Em aberto", "Orçada", "Aguardando consultor", "Liberado para negociação"];
const ver = (o: Lida) => ({ ...resumo(o), soma: somaDaTela(o), obs: o.observacoesInternas, dataPrevista: o.dataPrevista, dataConclusao: o.dataConclusao });

export async function POST(req: Request) {
  if (process.env.VERCEL_ENV === "production") return new Response(null, { status: 404 });
  await exigirGestor();
  if (req.headers.get("x-teste-gravacao") !== "1") return Response.json({ ok: false, erro: "Pedido recusado." }, { status: 400 });
  const { os, passo } = (await req.json()) as { os: keyof typeof MARCAS; passo: string }, marca = MARCAS[os];
  if (!marca) return Response.json({ ok: false, erro: "Falta dizer qual OS do teste." }, { status: 400 });
  try {
    const achada = await procurar(marca, 7);
    if (passo === "ver") return Response.json({ ok: true, id: achada?.id ?? null, quantas: achada?.quantas ?? 0, lida: achada && ver(achada.os), saldos: await saldos() });
    const r = await rota(), meios = MEIOS.flatMap((n) => { try { return [r.id(n)]; } catch { return []; } });
    if (passo === "passagens") {
      const ids = ["Liberado para negociação", "Aguardando aprovação", "Aprovada", "Não aprovada", "Montar equipamento"].flatMap((n) => { try { return [r.id(n)]; } catch { return []; } });
      return Response.json({ ok: true, passagens: r.ts.filter((t) => ids.includes(Number(t.situacaoOrigem.id))).map((t) => ({ de: r.nome(Number(t.situacaoOrigem.id)), para: r.nome(Number(t.situacaoDestino.id)), ativo: t.ativo, acoes: t.acoes })) });
    }
    if (passo === "criar") {
      if (achada) return Response.json({ ok: achada.quantas === 1, jaExistia: true, id: achada.id, lida: ver(achada.os) });
      const c = (await blingGet<{ data?: { nome?: string } }>(`/contatos/${CONTATO_TESTE}`)).data;
      if (!/TESTE\s*BSH/i.test(c?.nome ?? "")) throw new Error("O contato não é o TESTE BSH. Nada foi gravado.");
      await blingEscrever("POST", "/ordens/servico", {
        numero: String((await proximoNumero()).numero), data: hojeManaus(), dataPrevista: hojeManaus(), vendedor: { id: VENDEDORES_BLING[0].id }, contato: { id: CONTATO_TESTE }, categoria: { id: CATEGORIA_VENDA_SERVICOS },
        equipamento: "FURADEIRA DE TESTE 127V", descricaoProblema: "TESTE DO SISTEMA, NAO E SERVICO REAL", observacoes: "Acessórios: nenhum", observacoesInternas: [MARCA_TESTE, marca, MARCA_BSH_FLOW].join("\n"), ...campos(ESTADO),
      });
      await pausa(); await new Promise((s) => setTimeout(s, 2000));
      const nova = await procurar(marca, 7);
      if (!nova) return Response.json({ ok: false, erro: "A OS não apareceu no Bling. Confira lá antes de repetir." });
      const difs = conferir2(ESTADO, nova.os, marca);
      return Response.json({ ok: !difs.length && nova.quantas === 1, id: nova.id, difs, lida: ver(nova.os) });
    }
    if (!achada || achada.quantas !== 1 || !daqui(achada.os, marca)) throw new Error("Não achei a OS deste teste. Nada foi gravado.");
    if (passo !== "negociar" && passo !== "sucata") throw new Error("Passo desconhecido.");
    const { id, os: antes } = achada, sit = Number(antes.situacao?.id), alvo = r.id(passo === "sucata" ? "Sucata" : "Aguardando aprovação");
    const por = caminho(r.ts, sit, alvo, meios);
    if (!por) throw new Error(`O Bling não tem passagem sem ação de ${r.nome(sit)} para ${r.nome(alvo)}.`);
    const s0 = await saldos();
    for (const s of por) { await pausa(); await blingEscrever("PATCH", `/ordens/servico/${id}/situacoes/${s}`); }
    const lida = await ler(id), s1 = await saldos();
    await relerUmaOs(id);
    const difs = difsGerais(antes, lida, ["situacao", "dataConclusao"]);
    return Response.json({ ok: Number(lida.situacao?.id) === alvo && !difs.length && JSON.stringify(s0) === JSON.stringify(s1), id, caminho: por.map(r.nome), difs, saldos: s1, lida: ver(lida) });
  } catch (e) { return Response.json({ ok: false, erro: e instanceof Error ? e.message : String(e) }, { status: 500 }); }
}
