import { exigirGestor } from "@/lib/usuario";
import { blingEscrever, blingGet, ErroBling } from "@/lib/bling";
import { proximoNumero } from "@/lib/bling-gravacao";
import { corpoParaPut } from "@/lib/revisao-ia-servidor";
import { hojeManaus } from "@/lib/atendimento";
import { CATEGORIA_GARANTIA, CATEGORIA_VENDA_SERVICOS, MARCA_BSH_FLOW, MARCA_TESTE, VENDEDORES_BLING } from "@/lib/os-para-bling";
import { campos, caminho, comLocalizacao, conferir2, CONTATO_TESTE, difsGerais, MARCA4, MUDAM, somaDaTela, somaParcelas, T4, type Estado, type Lida, type Os4 } from "@/lib/teste-gravacao";
import { daqui, ler, pausa, procurar, resumo, rota, saldos } from "@/lib/teste-gravacao-servidor";

// Teste 4 (gestor, 01/01/2027): preservação de dados, valores e casos especiais. Três OS TESTE BSH (A, B, C),
// cada passo só mexe na OS com a marca do teste. Não há baixa nem reserva de estoque.
export const maxDuration = 120;

const DIAS = 7, COD_SEM_CADASTRO = "TESTE-SEM-CADASTRO-4B";
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ver = (o: Lida) => ({ ...resumo(o), somaDaTela: somaDaTela(o), parcelas: o.parcelas ?? null, somaParcelas: somaParcelas(o) });
const enviar = (id: number, antes: Lida, e: Estado, extra: Record<string, unknown> = {}, limite?: number) =>
  blingEscrever("PUT", `/ordens/servico/${id}`, { ...corpoParaPut(antes, String(antes.observacoesInternas ?? "")), ...campos(e), ...extra }, limite);

async function gravarEConferir(id: number, antes: Lida, e: Estado, marca: string, extra: Record<string, unknown> = {}) {
  await pausa();
  await enviar(id, antes, e, extra);
  const lida = await ler(id);
  const difs = [...conferir2(e, lida, marca), ...difsGerais(antes, lida, [...MUDAM, ...Object.keys(extra)])];
  return { ok: !difs.length, id, difs, parcelasAntes: antes.parcelas ?? null, lida: ver(lida) };
}

async function criar(os: Os4, marca: string) {
  const achada = await procurar(marca, DIAS);
  if (achada) return { ok: achada.quantas === 1, id: achada.id, jaExistia: true, quantas: achada.quantas, lida: ver(achada.os) };
  const c = (await blingGet<{ data?: { nome?: string } }>(`/contatos/${CONTATO_TESTE}`)).data;
  if (!/TESTE\s*BSH/i.test(c?.nome ?? "")) throw new Error("O contato não é o TESTE BSH. Nada foi gravado.");
  const corpo = {
    numero: String((await proximoNumero()).numero), data: hojeManaus(), dataPrevista: hojeManaus(), vendedor: { id: VENDEDORES_BLING[0].id }, contato: { id: CONTATO_TESTE },
    categoria: { id: CATEGORIA_VENDA_SERVICOS }, equipamento: os === "D" || os === "F" || os === "G" || os === "H" ? "MARTELETE GBH 2-24 D 127V BOSCH" : os === "E" ? "ESMERILHADEIRA GWS 850 127V BOSCH" : "FURADEIRA DE TESTE 127V", descricaoProblema: "TESTE DO SISTEMA, NAO E SERVICO REAL",
    observacoes: "Acessórios: nenhum", observacoesInternas: [MARCA_TESTE, marca, MARCA_BSH_FLOW].join("\n"), ...campos(T4.inicial),
  };
  let corte: string | undefined;
  // Na OS C a ligação é cortada de propósito no meio da criação.
  try { await blingEscrever("POST", "/ordens/servico", corpo, os === "C" ? 60 : undefined); if (os === "C") corte = "o Bling respondeu antes do corte"; }
  catch (e) {
    if (os !== "C" || !(e instanceof ErroBling) || e.codigo !== "INCERTO") throw e;
    corte = "ligação cortada na criação, resultado incerto";
  }
  // Nunca cria de novo sem procurar: uma procura logo depois e outra com folga.
  let nova: Awaited<ReturnType<typeof procurar>> = null;
  for (const ms of os === "C" ? [5000, 15000] : [1000, 5000]) { await espera(ms); nova = await procurar(marca, DIAS); if (nova) break; }
  if (!nova) return { ok: false, corte, erro: "A OS não apareceu no Bling. Não criei outra: confira lá antes de repetir este passo." };
  const difs = conferir2(T4.inicial, nova.os, marca);
  return { ok: !difs.length && nova.quantas === 1, id: nova.id, corte, quantas: nova.quantas, difs, lida: ver(nova.os) };
}

/** Produto criado sem querer pelo item sem cadastro? Só leitura. */
async function produtosSoltos() {
  await pausa();
  return ((await blingGet<{ data?: { id: number; codigo?: string }[] }>("/produtos", { codigo: COD_SEM_CADASTRO, limite: 10, pagina: 1 })).data ?? []).filter((x) => x.codigo === COD_SEM_CADASTRO).length;
}

export async function POST(req: Request) {
  await exigirGestor();
  if (req.headers.get("x-teste-gravacao") !== "1") return Response.json({ ok: false, erro: "Pedido recusado." }, { status: 400 });
  const os = new URL(req.url).searchParams.get("os") as Os4;
  if (!["A", "B", "C", "D", "E", "F", "G", "H"].includes(os)) return Response.json({ ok: false, erro: "Falta dizer qual OS do teste." }, { status: 400 });
  const marca = MARCA4[os];
  const { passo, id: pedido } = (await req.json()) as { passo: string; id?: number };
  try {
    if (passo === "preparar") {
      const achada = await procurar(marca, DIAS), r = await rota();
      const aberto = r.id("Em aberto"), orcada = r.id("Orçada"), sucata = r.id("Sucata"), cons = r.id("Aguardando consultor");
      const c = [caminho(r.ts, aberto, orcada, []), caminho(r.ts, orcada, sucata, [aberto]), caminho(r.ts, cons, sucata, [aberto]), caminho(r.ts, aberto, sucata, [])];
      return Response.json({ ok: c.every(Boolean), id: achada?.id ?? null, existente: achada ? ver(achada.os) : null, saldos: await saldos() });
    }
    if (passo === "criar") return Response.json(await criar(os, marca));

    const id = Number(pedido);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Falta a OS do teste.");
    const antes = await ler(id);
    if (!daqui(antes, marca)) throw new Error("Esta OS não é a deste teste. Nada foi gravado.");
    const r = await rota(), sit = Number(antes.situacao?.id);
    if (passo !== "sucata" && sit !== r.id("Em aberto")) throw new Error("A OS do teste não está Em aberto. Nada foi gravado.");

    if (passo === "orcada" || passo === "sucata") {
      const alvo = r.id(passo === "sucata" ? "Sucata" : "Orçada");
      if (passo === "sucata" && sit === alvo) return Response.json({ ok: true, id, jaEstava: true, lida: ver(antes) });
      const por = caminho(r.ts, sit, alvo, passo === "sucata" ? [r.id("Em aberto"), r.id("Aguardando consultor")] : []);
      if (!por) throw new Error(`O Bling não permite ir de ${r.nome(sit)} para ${r.nome(alvo)}.`);
      const saldosAntes = await saldos();
      for (const s of por) { await pausa(); await blingEscrever("PATCH", `/ordens/servico/${id}/situacoes/${s}`); }
      const lida = await ler(id), depois = await saldos();
      // Mudar a situação não pode mexer em mais nada, nem no saldo.
      const difs = difsGerais(antes, lida, passo === "sucata" ? ["situacao", "dataConclusao"] : ["situacao"]); // Sucata preenche a conclusão
      const igual = JSON.stringify(saldosAntes) === JSON.stringify(depois);
      if (!igual) difs.push({ campo: "saldo das peças", enviado: JSON.stringify(saldosAntes), noBling: JSON.stringify(depois) });
      return Response.json({ ok: Number(lida.situacao?.id) === alvo && !difs.length, id, difs, saldos: depois, lida: ver(lida) });
    }

    if (os === "A" && passo === "gravar") return Response.json(await gravarEConferir(id, antes, T4.preservar, marca));
    // Segunda gravação, diferente da que está na tela aberta no Bling: prova os campos próprios e a tela antiga.
    if (os === "A" && passo === "gravar-2") return Response.json(await gravarEConferir(id, antes, T4.reenvio, marca));
    if (os === "A" && passo === "tela-antiga-2") return Response.json({ ok: true, id, perdido: conferir2(T4.reenvio, antes, marca), lida: ver(antes) });
    if (os === "A" && passo === "tela-antiga") {
      // Só leitura: depois de a pessoa salvar no Bling o formulário que estava aberto desde antes.
      const difs = conferir2(T4.preservar, antes, marca);
      return Response.json({ ok: true, id, resultado: difs.length ? "A tela antiga do Bling apagou o que o sistema tinha gravado" : "O que o sistema gravou continuou na OS", perdido: difs, lida: ver(antes) });
    }

    if (os === "B" && passo === "so-servico") return Response.json(await gravarEConferir(id, antes, T4.soServico, marca));
    if (os === "B" && (passo === "centavos" || passo === "voltar")) return Response.json(await gravarEConferir(id, antes, T4.centavos, marca));
    if (os === "B" && passo === "sem-cadastro") {
      const base = campos(T4.centavos) as { pecas: unknown[]; total: number; totalPecas: number };
      const soltosAntes = await produtosSoltos();
      await pausa();
      let resposta = "o Bling aceitou", recusa: string | null = null;
      try {
        await enviar(id, antes, T4.centavos, { pecas: [...base.pecas, { produto: { codigo: COD_SEM_CADASTRO, nome: "PECA DE TESTE SEM CADASTRO" }, quantidade: 1, precoLista: 0, valorUnitario: 0, desconto: 0 }] });
      } catch (e) {
        if (!(e instanceof ErroBling) || e.codigo === "INCERTO") throw e;
        resposta = "o Bling recusou"; recusa = e.message;
      }
      const lida = await ler(id), nasceram = (await produtosSoltos()) - soltosAntes;
      const linhas = (lida.pecas ?? []).length;
      // Não há resposta certa: o teste registra o que o Bling faz. Só um produto criado sem querer é erro.
      return Response.json({ ok: nasceram === 0, id, resposta, recusa, linhasDePeca: linhas, entrouNaLista: linhas === base.pecas.length + 1, produtosCriados: nasceram, lida: ver(lida) });
    }

    if (os === "C" && passo === "nao-chega") {
      // 1 milésimo de segundo: a ligação cai antes de o pedido sair.
      let corte = "o Bling respondeu antes do corte";
      await pausa();
      try { await enviar(id, antes, T4.reenvio, {}, 1); } catch (e) { if (!(e instanceof ErroBling) || e.codigo !== "INCERTO") throw e; corte = "ligação cortada antes de o envio sair"; }
      await espera(5000);
      const achada = await ler(id), gravou = !conferir2(T4.reenvio, achada, marca).length;
      if (!gravou && difsGerais(antes, achada, []).length) return Response.json({ ok: false, id, corte, encontrei: "gravação pela metade", lida: ver(achada) });
      if (gravou) return Response.json({ ok: true, id, corte, encontrei: "já estava gravado, não reenviei", lida: ver(achada) });
      return Response.json({ corte, encontrei: "não tinha gravado, enviei de novo", ...(await gravarEConferir(id, achada, T4.reenvio, marca)) });
    }
    if (os === "C" && passo === "zerados") {
      const r1 = await gravarEConferir(id, antes, T4.zerados, marca, { categoria: { id: CATEGORIA_GARANTIA } });
      const cat = Number((await ler(id) as { categoria?: { id?: number } }).categoria?.id);
      return Response.json({ ...r1, ok: r1.ok && cat === CATEGORIA_GARANTIA, categoria: cat });
    }
    if (os === "C" && passo === "outra-marca") {
      // Decisão de 01/01/2027: peça de outra marca, sem cadastro, com o preço que o consultor definiu.
      const avulsa = { produto: { codigo: COD_SEM_CADASTRO, nome: "PECA DE TESTE OUTRA MARCA" }, quantidade: 2, precoLista: 45.5, valorUnitario: 45.5, desconto: 0 };
      const base = campos(T4.reenvio) as { pecas: unknown[]; total: number; totalPecas: number };
      const soltosAntes = await produtosSoltos(), certo = Math.round((base.total + 91) * 100) / 100;
      await pausa();
      await enviar(id, antes, T4.reenvio, { pecas: [...base.pecas, avulsa], total: certo, totalPecas: Math.round((base.totalPecas + 91) * 100) / 100 });
      const lida = await ler(id), nasceram = (await produtosSoltos()) - soltosAntes, soma = somaDaTela(lida);
      return Response.json({ ok: nasceram === 0 && soma === certo && Number(lida.total) === certo, id, certo, produtosCriados: nasceram, lida: ver(lida) });
    }
    if (os === "C" && passo === "localizacao") {
      let atual = antes; const passos: string[] = [];
      for (const local of ["B-03", "C-07"]) {
        const obs = comLocalizacao(String(atual.observacoesInternas ?? ""), local);
        await pausa();
        await blingEscrever("PUT", `/ordens/servico/${id}`, corpoParaPut(atual, obs));
        const lida = await ler(id), lidas = String(lida.observacoesInternas ?? "").replace(/\r\n/g, "\n");
        const difs = difsGerais(atual, lida, ["observacoesInternas"]);
        if (lidas.trim() !== obs.replace(/\r\n/g, "\n").trim()) difs.push({ campo: "observações internas", enviado: obs, noBling: lidas });
        if (difs.length) return Response.json({ ok: false, id, local, difs, lida: ver(lida) });
        passos.push(local); atual = lida;
      }
      return Response.json({ ok: true, id, passos, observacoesInternas: atual.observacoesInternas });
    }
    throw new Error("Passo desconhecido.");
  } catch (e) {
    return Response.json({ ok: false, codigo: e instanceof ErroBling ? e.codigo : "ERRO", erro: e instanceof Error ? e.message : "erro" });
  }
}
