"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { registrar } from "@/lib/oficina-servidor";
import { tensaoNoTexto } from "@/lib/biblioteca";
import { perguntarIA, type ImagemIA } from "@/lib/ia-porta";
import { lerLocais } from "@/lib/local-maquina";
import { chaveCodigo } from "@/lib/makita";
import { nomesDosClientes } from "@/lib/nomes-clientes";
import { lerMarca } from "@/lib/padronizacao";
import { CONTATO_TESTE } from "@/lib/os-teste";
import { semDadosPessoais } from "@/lib/ia-precos";
import { INSTRUCOES_LAUDO, impedimentos, lerRespostaLaudo, mesmoCodigo, textoDoLaudo, type ConteudoOrc, type PerguntaLaudo } from "@/lib/orcamento-tecnico";
import { ACESSORIOS } from "@/lib/atendimento";
import { equivalentes, type Equivalente } from "@/lib/pecas-base";
import { anotarMotivo, ligar, lerRelogios, pausar, pausarOutra, type Relogio } from "@/lib/relogio-orcamento";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { conferirVista, procurarNaBosch, procurarVistas, trazerDaBosch, vistasDaOs, type MaquinaDaOs, type NaBosch, type SituacaoVista, type VistaDaOs } from "@/lib/vistas-servidor";
import { abrirOrc, AvisoOrc, concluirOrc, lerConfigOrc, lerOrc, ligadoPara, processarFila, reabrirOrc, salvarOrc, type Orc } from "@/lib/orcamento-tecnico-servidor";
import { buscarPecas, pecasPorCodigo, type PecaAchada } from "@/lib/pecas-base";
import { clienteAdmin } from "@/lib/supabase/admin";
import { exigirOficina, type UsuarioAtual } from "@/lib/usuario";

// Orçamento do técnico dentro da Oficina (gestor, 01/01/2027). Só gestor e PCP, como o resto da Oficina. Só consulta
// estoque: nada é reservado, baixado nem comprado. A gravação no Bling vai pela fila, depois de responder a tela.

export type Falha = { erro: string; tipo?: AvisoOrc["tipo"] };
const ID = (id: number) => Number.isSafeInteger(id) && id > 0;
const ABA = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

async function agir<T extends object>(fn: (eu: UsuarioAtual) => Promise<T>): Promise<T | Falha> {
  const eu = await exigirOficina();
  try { return await fn(eu); } catch (e) {
    if (e instanceof AvisoOrc) return { erro: e.message, tipo: e.tipo };
    console.error("orçamento técnico", e instanceof Error ? e.message : e);
    return { erro: "Não consegui falar com o sistema agora. O que você fez está guardado neste computador." };
  }
}
/** Quem está na bancada, e não só o login do computador da oficina. */
async function quem(eu: UsuarioAtual, pessoa: string) {
  const { data } = await clienteAdmin().from("oficina_equipe").select("nome").eq("id", pessoa).maybeSingle();
  return { id: eu.id, nome: String(data?.nome ?? eu.nome), gestor: eu.perfil === "gestor" };
}
const conferir = (id: number, aba: string) => { if (!ID(id) || !ABA(aba)) throw new AvisoOrc("Pedido inválido. Atualize a tela."); };
/** O que vem da tela é refeito campo a campo. */
function limpar(c: ConteudoOrc): ConteudoOrc {
  const t = (v: unknown, n: number) => String(v ?? "").slice(0, n), num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    pecas: (Array.isArray(c.pecas) ? c.pecas : []).slice(0, 150).map((p) => ({
      uid: t(p.uid, 60), produtoId: p.produtoId == null ? null : num(p.produtoId), codigo: t(p.codigo, 60).trim(), nome: t(p.nome, 200).trim(), qtd: num(p.qtd), lista: p.lista == null ? null : num(p.lista),
      ...(p.desc ? { desc: num(p.desc) } : {}), ...(p.precoDoConsultor ? { precoDoConsultor: true } : {}), ...(p.posicao ? { posicao: t(p.posicao, 30) } : {}), ...(p.desenho ? { desenho: t(p.desenho, 60) } : {}),
      ...(p.fora ? { fora: true } : {}), ...(p.original?.codigo ? { original: { codigo: t(p.original.codigo, 60), nome: t(p.original.nome, 200), ...(p.original.origem ? { origem: t(p.original.origem, 200) } : {}) } } : {}), ...(p.troca?.codigo ? { troca: { codigo: t(p.troca.codigo, 60), origem: t(p.troca.origem, 200) } } : {}), ...(p.porque ? { porque: t(p.porque, 200) } : {}),
    })),
    servicos: c.servicos, desconto: c.desconto, laudo: t(c.laudo, 6000), laudoOrigem: c.laudoOrigem === "ia" ? "ia" : "manual",
    respostas: (Array.isArray(c.respostas) ? c.respostas : []).slice(0, 20).map((r) => ({ pergunta: t(r.pergunta, 200), resposta: t(r.resposta, 300) })), observacao: t(c.observacao, 2000), local: t(c.local, 20),
    ...(c.laudoOk ? { laudoOk: true } : {}), ...(c.servicoErrado ? { servicoErrado: t(c.servicoErrado, 200) } : {}),
  };
}

/** Tudo o que identifica a OS, para o técnico não procurar em outra tela. */
export type Cabecalho = {
  numero: string; cliente: string; marca: string; modelo: string; tensao: string; codigo: string; acessorios: string[]; problema: string; servico: string; combinado: string;
  fotos: { url: string; nome: string }[]; /** Última posição conhecida. Só informa: o técnico diz onde guardou desta vez. */ ultimoLocal: string;
};
const FOTO: Record<string, string> = { maquina: "Máquina", acessorios: "Acessórios", avaria: "Avaria", serie: "Plaqueta", outra: "Outra" };
async function lerEntrada(id: number) {
  const admin = clienteAdmin();
  const [os, ordem, pad] = await Promise.all([
    admin.from("os_bling").select("numero, equipamento, problema, cliente_id, contato_bling_id, cliente:bruto->contato->>nome").eq("bling_id", id).maybeSingle(),
    admin.from("ordens_servico").select("id, acessorios, acessorios_nenhum, acessorios_obs, pedidos_cliente, prazo_cliente, servico_descricao, maquinas(id, marca, modelo, tensao, codigo_produto)").eq("bling_os_id", id).limit(1).maybeSingle(),
    admin.from("os_bling_padrao").select("modelo, tensao, marca").eq("os_bling_id", id).maybeSingle(),
  ]);
  const equip = String(os.data?.equipamento ?? "").split(/\r?\n/)[0].trim(), m = (ordem.data?.maquinas ?? null) as unknown as { id: string; marca: string; modelo: string; tensao: string; codigo_produto: string | null } | null;
  // O que está escrito na OS do Bling vale mais; o resto completa.
  const maquina: MaquinaDaOs = { modelo: equip || m?.modelo || "", tensao: tensaoNoTexto(equip) || (m ? textoTensao(m.tensao) : "") || String(pad.data?.tensao ?? ""), codigo: chaveCodigo(m?.codigo_produto ?? ""), marca: lerMarca(equip) || m?.marca || String(pad.data?.marca ?? ""), maquinaId: m?.id ?? null };
  return { os: os.data, ordem: ordem.data, maquina };
}
const textoTensao = (v: unknown) => { const t = String(v ?? ""); return /127|110/.test(t) ? "127V" : /220/.test(t) ? "220V" : /bater/i.test(t) ? "Bateria" : ""; };

export type Vistas = Awaited<ReturnType<typeof vistasDaOs>>;
export async function abrirOrcamento(id: number, aba: string, pessoa: string, forcar = false): Promise<{ orc: Orc; cab: Cabecalho; vistas: Vistas; relogio: Relogio | null } | Falha> {
  return agir(async (eu) => {
    conferir(id, aba);
    const orc = await abrirOrc(id, aba, await quem(eu, pessoa), forcar), admin = clienteAdmin(), { os, ordem, maquina } = await lerEntrada(id);
    const [locais, vistas, relogios, fotos, nome] = await Promise.all([
      lerLocais(admin, [id]), vistasDaOs(id, maquina), lerRelogios(admin, [id]),
      ordem ? admin.from("fotos").select("caminho, categoria").eq("ordem_id", ordem.id).neq("categoria", "nota_fiscal").order("criado_em").limit(12) : Promise.resolve({ data: [] }),
      os ? nomesDosClientes(admin, [os]).then((f) => f(os)).catch(() => "") : "",
    ]);
    const l = fotos.data ?? [], urls = l.length ? (await (await clienteDaSessao()).storage.from("fotos-os").createSignedUrls(l.map((f) => String(f.caminho)), 3600)).data : [];
    const servico = orc.conteudo.servicos[0];
    return { orc, vistas, relogio: relogios.get(id) ?? null, cab: {
      numero: orc.numero, cliente: nome || String((os as { cliente?: string } | null)?.cliente ?? ""), marca: maquina.marca, modelo: maquina.modelo, tensao: maquina.tensao, codigo: maquina.codigo, problema: String(os?.problema ?? "").trim(),
      servico: [servico?.nome, ordem?.servico_descricao && ordem.servico_descricao !== servico?.nome ? ordem.servico_descricao : ""].filter(Boolean).join(". "),
      combinado: [ordem?.pedidos_cliente, ordem?.prazo_cliente ? `Cliente quer para ${String(ordem.prazo_cliente).split("-").reverse().join("/")}` : ""].filter(Boolean).join(" · "),
      acessorios: !ordem ? [] : ordem.acessorios_nenhum ? ["Nenhum"] : [...((ordem.acessorios ?? []) as { item: string; quantidade?: number; qtd?: number }[]).map((a) => { const r = ACESSORIOS.find((x) => x.valor === a.item)?.rotulo ?? a.item, q = a.quantidade ?? a.qtd ?? 1; return q > 1 ? `${r} (${q})` : r; }), ...(ordem.acessorios_obs ? [String(ordem.acessorios_obs)] : [])],
      fotos: l.flatMap((f, i) => (urls?.[i]?.signedUrl ? [{ url: urls[i].signedUrl, nome: FOTO[String(f.categoria)] ?? "Foto" }] : [])), ultimoLocal: (locais.get(id) ?? "").toUpperCase(),
    } };
  });
}

// ───────────── cronômetro ─────────────

/** Começa ou retoma. O que a pessoa estava fazendo pausa sozinho, sem mudar nada no Bling. */
export async function comecarOrcamento(id: number, pessoa: string, plano: { s: number; e: number } | null = null): Promise<{ ok: string; relogio: Relogio | null } | Falha> {
  return agir(async (eu) => {
    if (!ID(id)) throw new AvisoOrc("OS inválida.");
    const admin = clienteAdmin(), q = await quem(eu, pessoa), { data: os } = await admin.from("os_bling").select("numero, situacao_id, contato_bling_id").eq("bling_id", id).maybeSingle();
    if (!os) throw new AvisoOrc("Não achei esta OS na cópia do Bling.");
    if ((Number(os.contato_bling_id) === CONTATO_TESTE) !== (pessoa === "teste")) throw new AvisoOrc(pessoa === "teste" ? "A tela de teste só abre OS TESTE BSH." : "OS de teste só abre na tela de teste.");
    const antes = (await lerRelogios(admin, [id])).get(id), { data: aberto } = await admin.from("oficina_trabalhos").select("pessoa, oficina_equipe(nome)").eq("bling_id", id).is("fim", null).maybeSingle();
    if (aberto && aberto.pessoa !== pessoa) throw new AvisoOrc(`Esta OS está em andamento com ${(aberto.oficina_equipe as unknown as { nome: string } | null)?.nome ?? "outra pessoa"}.`);
    const outra = await pausarOutra(admin, pessoa, id), p = !antes && plano && Number.isSafeInteger(plano.s) && Number.isSafeInteger(plano.e) && plano.s > 0 && plano.e > plano.s ? { s: plano.s, e: plano.e } : null, r = await ligar(admin, id, pessoa, eu.id, p);
    if (r === "sql") throw new AvisoOrc("Falta rodar o SQL desta entrega para o cronômetro da tela de teste funcionar.");
    if (r === "outra") throw new AvisoOrc("Esta OS está em andamento com outra pessoa.");
    if (outra) await registrar(admin, q.nome, `Pausou: começou a OS ${os.numero}`, { id: outra });
    if (!aberto) await registrar(admin, q.nome, antes ? "Retomou o orçamento" : "Começou o orçamento", { id });
    revalidatePath("/oficina", "layout"); revalidatePath("/pcp", "layout");
    return { ok: antes ? `OS ${os.numero} retomada.` : `OS ${os.numero} começou.`, relogio: (await lerRelogios(admin, [id])).get(id) ?? null };
  });
}
export async function pausarOrcamento(id: number, pessoa: string, motivo: string): Promise<{ ok: string; relogio: Relogio | null } | Falha> {
  return agir(async (eu) => {
    if (!ID(id)) throw new AvisoOrc("OS inválida.");
    const admin = clienteAdmin(), m = String(motivo ?? "").trim().slice(0, 120);
    if (await pausar(admin, id, m)) await registrar(admin, (await quem(eu, pessoa)).nome, m ? `Pausou o orçamento: ${m}` : "Pausou o orçamento", { id });
    revalidatePath("/oficina", "layout"); revalidatePath("/pcp", "layout");
    return { ok: "Pausado. O rascunho está guardado.", relogio: (await lerRelogios(admin, [id])).get(id) ?? null };
  });
}

/** Motivo da pausa, se a pessoa quiser dizer. */
export async function motivoDaPausa(id: number, pessoa: string, motivo: string): Promise<{ ok: string } | Falha> {
  return agir(async (eu) => {
    const m = String(motivo ?? "").trim().slice(0, 120);
    if (!ID(id) || !m) throw new AvisoOrc("Escolha o motivo.");
    const admin = clienteAdmin();
    if (await anotarMotivo(admin, id, pessoa, m)) await registrar(admin, (await quem(eu, pessoa)).nome, `Motivo da pausa: ${m}`, { id });
    revalidatePath("/oficina", "layout"); revalidatePath("/pcp", "layout");
    return { ok: "Motivo anotado." };
  });
}

// ───────────── vista explodida ─────────────

/** O técnico diz se a vista é desta máquina. Fica guardado e vale para as próximas iguais. */
export async function marcarVista(id: number, versaoId: string | null, situacao: SituacaoVista, anterior: string | null, pessoa: string): Promise<{ ok: string; vistas: Vistas } | Falha> {
  return agir(async (eu) => {
    const o = await osDe(id), UUID = /^[0-9a-f-]{36}$/i, q = await quem(eu, pessoa);
    if (!["correta", "incompativel", "indisponivel"].includes(situacao) || (versaoId && !UUID.test(versaoId)) || (anterior && !UUID.test(anterior)) || (situacao !== "indisponivel" && !versaoId)) throw new AvisoOrc("Escolha a vista antes.");
    const { maquina } = await lerEntrada(id);
    if (await conferirVista(id, maquina, versaoId, situacao, anterior, q) === "sql") throw new AvisoOrc("Falta rodar o SQL desta entrega para guardar a conferência da vista. O orçamento continua normalmente.");
    await registrar(clienteAdmin(), q.nome, { correta: "Vista explodida conferida: é desta máquina", incompativel: "Vista explodida incompatível com a máquina", indisponivel: "Sem vista explodida para esta máquina" }[situacao], { id });
    return { ok: { correta: "Guardado. A próxima máquina igual já abre nesta vista.", incompativel: "Anotado. Esta vista não aparece mais para máquina igual. Procure a certa.", indisponivel: `Anotado. Lance as peças da OS ${o.numero} pelo código ou pelo nome.` }[situacao], vistas: await vistasDaOs(id, maquina) };
  });
}
export async function buscarVista(texto: string): Promise<{ nossas: VistaDaOs[]; bosch: NaBosch[]; semBosch: boolean } | Falha> {
  return agir(async () => {
    const t = String(texto).trim().slice(0, 60);
    if (t.length < 3) throw new AvisoOrc("Escreva o número técnico da plaqueta ou o modelo.");
    let semBosch = false;
    const [nossas, bosch] = await Promise.all([procurarVistas(t), procurarNaBosch(t).catch((e) => { console.error("Bosch", e instanceof Error ? e.message : e); semBosch = true; return []; })]);
    return { nossas, bosch: bosch.filter((b) => !nossas.some((n) => mesmoCodigo(n.codigo, b.codigo))), semBosch };
  });
}
/** Traz do site oficial e deixa pronta para conferir. Não muda a associação até o técnico confirmar. */
export async function buscarNaBosch(origemId: string): Promise<{ vista: VistaDaOs } | Falha> {
  return agir(async (eu) => {
    const r = await trazerDaBosch(String(origemId), eu.id).catch((e) => { console.error("Bosch", e instanceof Error ? e.message : e); throw new AvisoOrc("O site da Bosch não entregou esta vista agora. Lance as peças pelo código ou tente de novo daqui a pouco."); });
    return { vista: { id: r.versaoId, nome: r.texto, codigo: "", etiqueta: null, conferida: null } };
  });
}
/** Sugestões para o lugar da peça original. Quem troca é o técnico. */
export async function verEquivalentes(id: number, original: { codigo: string; nome: string }): Promise<{ pecas: Equivalente[] } | Falha> {
  return agir(async () => { const o = await osDe(id); return { pecas: await equivalentes({ codigo: String(original?.codigo ?? "").slice(0, 60), nome: String(original?.nome ?? "").slice(0, 200) }, { id, n: o.numero }) }; });
}

export async function salvarOrcamento(id: number, aba: string, revisao: number, conteudo: ConteudoOrc, semResposta = false): Promise<{ revisao: number } | Falha> {
  return agir(async () => { conferir(id, aba); return { revisao: await salvarOrc(id, aba, revisao, limpar(conteudo), semResposta === true) }; });
}
export async function concluirOrcamento(id: number, aba: string, revisao: number, conteudo: ConteudoOrc, pessoa: string): Promise<{ ok: string } | Falha> {
  return agir(async (eu) => {
    conferir(id, aba);
    const q = await quem(eu, pessoa), r = await concluirOrc(id, aba, revisao, limpar(conteudo), q), admin = clienteAdmin(), agora = new Date().toISOString();
    // O relógio do orçamento para aqui. Falhar nisso não desfaz o orçamento.
    const { data, error } = await admin.from("oficina_trabalhos").update({ fim: agora, resultado: "terminou" }).eq("bling_id", id).eq("tipo", "o").is("fim", null).select("id");
    // Terminou com o cronômetro em pausa: marca o fim, sem somar tempo.
    if (!error && !data.length) await admin.from("oficina_trabalhos").insert({ bling_id: id, tipo: "o", pessoa, inicio: agora, fim: agora, resultado: "terminou", por: eu.id });
    after(() => processarFila(id).catch((e) => console.error("fila das OS", e instanceof Error ? e.message : e)));
    revalidatePath("/oficina", "layout");
    return { ok: `Orçamento concluído.${r.pendencias ? ` ${r.pendencias === 1 ? "1 pendência foi" : `${r.pendencias} pendências foram`} para o consultor.` : ""} Aguardando sincronização com o Bling.` };
  });
}
export async function reabrirOrcamento(id: number, aba: string, pessoa: string): Promise<{ orc: Orc } | Falha> {
  return agir(async (eu) => { conferir(id, aba); const orc = await reabrirOrc(id, aba, await quem(eu, pessoa)); revalidatePath("/oficina", "layout"); return { orc }; });
}
async function osDe(id: number) {
  const o = ID(id) ? await lerOrc(clienteAdmin(), id) : null;
  if (!o) throw new AvisoOrc("Abra o orçamento antes.");
  return o;
}
export async function procurarPecas(id: number, texto: string): Promise<{ pecas: PecaAchada[] } | Falha> {
  return agir(async () => { const o = await osDe(id); return { pecas: await buscarPecas(String(texto), { id, n: o.numero }).catch(() => { throw new AvisoOrc("O Bling não respondeu à busca. Lance em “Peça sem cadastro” ou tente de novo."); }) }; });
}
export async function verPecas(id: number, codigos: string[]): Promise<{ pecas: Record<string, PecaAchada> } | Falha> {
  return agir(async () => { const o = await osDe(id); return { pecas: Object.fromEntries(await pecasPorCodigo((Array.isArray(codigos) ? codigos : []).map(String), { id, n: o.numero })) }; });
}

/** Até 3 fotos da máquina na entrada. Plaqueta, nota e acessórios não ajudam o laudo e podem ter dado do cliente. */
async function fotosParaIA(id: number): Promise<ImagemIA[]> {
  const admin = clienteAdmin(), { data: o } = await admin.from("ordens_servico").select("id, fotos(caminho, categoria, criado_em)").eq("bling_os_id", id).limit(1).maybeSingle();
  const l = ((o?.fotos ?? []) as { caminho: string; categoria: string }[]).filter((f) => ["avaria", "maquina"].includes(f.categoria)).sort((a, b) => a.categoria.localeCompare(b.categoria)).slice(0, 3), saida: ImagemIA[] = [];
  for (const [i, f] of l.entries()) {
    const { data } = await admin.storage.from("fotos-os").download(f.caminho), tipo = data?.type as ImagemIA["tipo"];
    if (data && data.size < 3_000_000 && ["image/jpeg", "image/png", "image/webp"].includes(tipo)) saida.push({ rotulo: `Foto ${i + 1}, na entrada`, tipo, base64: Buffer.from(await data.arrayBuffer()).toString("base64") });
  }
  return saida;
}
/** A IA pergunta ou escreve. Nunca mexe nas peças, e o texto só vale depois que o técnico confirma. */
export async function laudoDaIA(id: number, conteudo: ConteudoOrc, soEscrever: boolean): Promise<{ perguntas: PerguntaLaudo[]; laudo: string } | Falha> {
  return agir(async (eu) => {
    const o = await osDe(id), c = limpar(conteudo);
    if (!ligadoPara(await lerConfigOrc(), o.numero)) throw new AvisoOrc("O orçamento pelo sistema está desligado para esta OS.");
    const { data: os } = await clienteAdmin().from("os_bling").select("equipamento, problema").eq("bling_id", id).maybeSingle(), imagens = await fotosParaIA(id).catch(() => []);
    const r = await perguntarIA({
      tarefa: "tecnico", instrucoes: INSTRUCOES_LAUDO, usuarioId: eu.id, tempoMs: 40_000, imagens, padrao: { provedor: "anthropic", modelo: "claude-sonnet-5-5" },
      texto: semDadosPessoais(textoDoLaudo({ maquina: String(os?.equipamento ?? "").split("\n")[0], problema: String(os?.problema ?? ""), pecas: c.pecas, respostas: c.respostas, observacao: c.observacao, soEscrever, servico: o.conteudo.servicos[0]?.nome })),
    });
    const lido = r.ok ? lerRespostaLaudo(r.texto) : null;
    if (!lido) throw new AvisoOrc("A IA não respondeu agora. Seu trabalho está guardado: escreva o laudo à mão ou tente de novo daqui a pouco.");
    return lido;
  });
}

export type NaTela = { ligado: boolean; estado: "nada" | "rascunho" | "fila" | "confirmado" | "divergente"; pendencias: number; relogio: Relogio | null; /** O que falta para finalizar. */ falta: string[] };
/** Como está o orçamento de cada OS da tela. Sem o SQL, tudo segue como era. */
export async function orcamentosDaTela(l: { id: number; n: string }[]): Promise<Record<number, NaTela>> {
  await exigirOficina();
  const admin = clienteAdmin(), c = await lerConfigOrc(admin).catch(() => null);
  if (!c || c.modo === "desligado" || !l.length) return {};
  const [{ data, error }, relogios] = await Promise.all([admin.from("orcamentos_tecnicos").select("bling_id, estado, envio, pendencias, conteudo").in("bling_id", l.map((o) => o.id)), lerRelogios(admin, l.map((o) => o.id)).catch(() => new Map<number, Relogio>())]);
  if (error) return {};
  const m = new Map(data.map((x) => [Number(x.bling_id), x]));
  return Object.fromEntries(l.map((o) => { const x = m.get(o.id); return [o.id, { ligado: ligadoPara(c, o.n), estado: !x ? "nada" : x.estado === "rascunho" ? "rascunho" : x.envio, pendencias: Number(x?.pendencias ?? 0), relogio: relogios.get(o.id) ?? null, falta: x?.estado === "rascunho" ? impedimentos(x.conteudo as ConteudoOrc) : [] }]; }));
}
