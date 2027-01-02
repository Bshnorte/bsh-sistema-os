import "server-only";
import { hojeManaus } from "@/lib/atendimento";
import { blingEscrever } from "@/lib/bling";
import { situacoesOs } from "@/lib/bling-gravacao";
import { relerUmaOs } from "@/lib/bling-situacoes";
import { lerCombinado } from "@/lib/cobranca-servidor";
import { travaDoEnvio } from "@/lib/autorizacao-orcamento";
import { minutosDoPrazo, niveis, prazoPadrao } from "@/lib/compras";
import { chegadaDaPeca, diasDaEntrega } from "@/lib/data-entrega";
import { alvoDaAprovacao, camposDoValor, comLinhas, conferirAprovacao, decisaoLigada, lerConfigDecisao, linhasDaAprovacao, opcoesDeValor, passoDaDecisao, pendenciasParaAprovar, valoresDaOs, type Alvo, type Aprovacao, type ConfigDecisao, type OpcaoValor, type PedidoAprovacao } from "@/lib/decisao";
import { momentoDa, passosDaRecusa, type Destino, type FormaPagamento } from "@/lib/fechamento";
import { alertasDoBling, demolidorGrande, filaDaSituacao, mesmaSituacao, porteDaMaquina, quando } from "@/lib/oficina";
import { avisarEquipe, quadroDaOficina, registrar } from "@/lib/oficina-servidor";
import { canonicoDaOs, diferencas, perdidos, type Canonico, type OsDoBling } from "@/lib/orcamento-tecnico";
import { impressao, lerOrc, lerOs } from "@/lib/orcamento-tecnico-servidor";
import { CONTATO_TESTE } from "@/lib/os-teste";
import { diaManaus, lerPagamento, situacaoDoPainel, taxaNoBling } from "@/lib/painel";
import { lerMarca } from "@/lib/padronizacao";
import { proximoAberto } from "@/lib/painel-filtros";
import { decisaoDaOs } from "@/lib/painel";
import { ficaPronta } from "@/lib/programacao";
import { piorou, textoDoDia, type Entrega, type EntregaDaOs, type Peca } from "@/lib/recomendacao-entrega";
import { pecasPorCodigo } from "@/lib/pecas-base";
import { corpoParaPut } from "@/lib/revisao-ia-servidor";
import { clienteAdmin } from "@/lib/supabase/admin";

// Aprovação comercial (gestor, 01/01/2027): "Serviço aprovado" e "Serviço não aprovado" gravados no Bling pela fila das OS.
// Muda só desconto e total (o valor fechado), observações internas, Data prevista e situação. NUNCA estoque, compra ou
// financeiro. Quem chama confere o acesso. Começa desligado em parametros_loja.aprovacao_comercial.

type Admin = ReturnType<typeof clienteAdmin>;
export type Falha = { ok: false; erro: string; /** A programação mudou: os dias lidos agora. */ entrega?: EntregaDaOs };
const falha = (erro: string): Falha => ({ ok: false, erro });
const SEM_SQL = ["42P01", "PGRST205", "PGRST202", "42883", "42703", "PGRST204"];

/** null = falta rodar o SQL. */
export async function lerConfigDecisoes(admin: Admin = clienteAdmin()): Promise<ConfigDecisao | null> {
  const [{ data, error }, t] = await Promise.all([admin.from("parametros_loja").select("valor").eq("chave", "aprovacao_comercial").maybeSingle(), admin.from("fechamento_aprovacoes").select("id").limit(1)]);
  if (t.error && SEM_SQL.includes(t.error.code)) return null;
  if (error || t.error) throw new Error((error ?? t.error)!.message);
  return lerConfigDecisao(data?.valor);
}

// ───────────── leitura da OS ─────────────

const nomeDaSituacao = async (os: OsDoBling): Promise<string> => os.situacao?.nome || ((await situacoesOs()).find((s) => s.id === Number(os.situacao?.id))?.nome ?? "");
const maquinaDa = (os: OsDoBling) => String(os.equipamento ?? "").split(/\r?\n/)[0].trim() || "máquina sem nome";

/** A OS lida agora no Bling, com o que impede de aprovar. */
async function lerParaAprovar(blingId: number) {
  const admin = clienteAdmin(), [os, orc, combinado, trava] = await Promise.all([lerOs(blingId), lerOrc(admin, blingId), lerCombinado(blingId), travaDoEnvio(blingId)]);
  const situacao = await nomeDaSituacao(os), negocia = momentoDa({ chave: situacaoDoPainel(situacao).chave, situacao }) === "negociar";
  const v = valoresDaOs(os), p = lerPagamento(String(os.observacoesInternas ?? "")), base = canonicoDaOs(os), numero = String(os.numero ?? blingId);
  const pagamentoDuvidoso = p.conferir || p.osCitadas.some((n) => n !== numero);
  const pendencias = [...pendenciasParaAprovar(os, orc), ...(trava ? [trava] : [])];
  return { os, situacao, negocia, v, base, numero, combinado, pendencias, opcoes: opcoesDeValor(v, combinado), jaPago: pagamentoDuvidoso ? 0 : p.pago, pagamentoDuvidoso, impressao: impressao(base) };
}

/** A aprovação que ainda vale. `gravada`: já foi ao Bling, e não trava de novo se a OS voltou para a negociação. */
async function aprovacaoValendo(admin: Admin, blingId: number): Promise<{ id: number; gravada: boolean } | null> {
  const { data, error } = await admin.from("fechamento_aprovacoes").select("id, envio").eq("bling_id", blingId).is("desfeito_em", null).maybeSingle();
  if (error) throw new Error(error.message);
  return data && { id: Number(data.id), gravada: data.envio === "feito" };
}

// ───────────── a janela "Serviço aprovado" ─────────────

export type ParaAprovar = {
  ok: true; numero: string; impressao: string; pendencias: string[]; opcoes: OpcaoValor[]; jaPago: number; pagamentoDuvidoso: boolean;
  data: EntregaDaOs;
};
type PecaDaOs = { codigo: string; nome: string; qtd: number };
const pecasDoBling = (os: OsDoBling): PecaDaOs[] => (os.pecas ?? []).map((p) => ({ codigo: String(p.produto?.codigo ?? p.codigo ?? "").trim(), nome: String(p.produto?.nome ?? p.nome ?? p.descricao ?? "").trim(), qtd: Number(p.quantidade ?? 0) }));
const DIAS_RESPOSTA = 60;
/** O que falta na loja e em quantos minutos chega: a resposta mais rápida dos fornecedores nos últimos 60 dias ou, sem ela, o prazo de costume da marca. */
async function pecasQueFaltam(admin: Admin, pedidas: PecaDaOs[], marca: string, os: { id: number; n: string }): Promise<{ faltam: Peca[]; minutos: number } | null> {
  try {
    const m = await pecasPorCodigo(pedidas.map((p) => p.codigo), os);
    const sem = pedidas.filter((p) => { const d = m.get(p.codigo)?.disp; return !d || d.livre == null || d.livre < p.qtd; });
    if (!sem.length) return { faltam: [], minutos: 0 };
    const { data } = await admin.from("compras_respostas").select("codigo, fornecedor, nao_tem, prazo").in("codigo", sem.map((p) => p.codigo)).gte("respondido_em", new Date(Date.now() - DIAS_RESPOSTA * 864e5).toISOString()).order("id", { ascending: false }).limit(500);
    let minutos = 0;
    const faltam = sem.map((p) => {
      // Só a última palavra de cada fornecedor. Se todos disseram que não têm, sobra a internet.
      const ult = new Map<string, { nao_tem: boolean; prazo: string | null }>();
      for (const x of data ?? []) if (x.codigo === p.codigo && !ult.has(x.fornecedor)) ult.set(x.fornecedor, x);
      const tem = [...ult.values()].filter((x) => !x.nao_tem).map((x) => minutosDoPrazo(x.prazo)).filter((x): x is number => x != null);
      minutos = Math.max(minutos, tem.length ? Math.min(...tem) : minutosDoPrazo(prazoPadrao(ult.size && [...ult.values()].every((x) => x.nao_tem) ? "Internet" : niveis(marca)[0][0]))!);
      return { nome: p.nome || p.codigo || "peça sem nome", confirmada: tem.length > 0 };
    });
    return { faltam, minutos };
  } catch (e) { console.error("[aprovação] saldo:", e instanceof Error ? e.message : e); return null; }
}
/** Primeira data possível, a recomendada e o que falta na loja. Só lê. `dia`: o escolhido, para também ser conferido. */
async function datasDaOs(admin: Admin, o: { id: number; n: string; maquina: string; contato: number; pecas: PecaDaOs[] }, dia?: string): Promise<EntregaDaOs> {
  const [quadro, falta, hist] = await Promise.all([
    quadroDaOficina().catch((e) => { console.error("[aprovação] programação:", e instanceof Error ? e.message : e); return null; }),
    pecasQueFaltam(admin, o.pecas, lerMarca(o.maquina), { id: o.id, n: o.n }),
    o.contato > 0 && o.contato !== CONTATO_TESTE ? admin.from("os_bling").select("situacao_nome, observacoes_internas").eq("contato_bling_id", o.contato).neq("bling_id", o.id).order("data", { ascending: false }).limit(50) : null,
  ]);
  const aprovadas = (hist?.data ?? []).filter((x) => decisaoDaOs(x.situacao_nome) === "aprovada"), pagas = aprovadas.filter((x) => lerPagamento(x.observacoes_internas).pago > 0).length;
  let entrega: Entrega | null = null;
  if (quadro && !quadro.of.semSql && !quadro.of.erro) entrega = diasDaEntrega(quadro.q, { id: o.id, n: o.n, maq: o.maquina, porte: porteDaMaquina(o.maquina), demolidor: demolidorGrande(o.maquina) }, { chegada: falta?.faltam.length ? chegadaDaPeca(quadro.q, falta.minutos) : null, incluir: dia });
  return { entrega, faltam: falta?.faltam ?? null, adianta: pagas >= 2 && pagas * 2 >= aprovadas.length };
}
const daLida = (o: Awaited<ReturnType<typeof lerParaAprovar>>, blingId: number) => ({ id: blingId, n: o.numero, maquina: maquinaDa(o.os), contato: Number((o.os.contato as { id?: number } | null | undefined)?.id ?? 0), pecas: pecasDoBling(o.os) });

/** Ao abrir a OS na Central, pela cópia do Bling que já temos: não gasta leitura no Bling. */
export async function entregaDaOs(blingId: number): Promise<EntregaDaOs> {
  const admin = clienteAdmin(), [{ data: o, error }, { data: itens, error: e2 }] = await Promise.all([
    admin.from("os_bling").select("numero, equipamento, contato_bling_id").eq("bling_id", blingId).single(),
    admin.from("os_bling_itens").select("codigo, nome, quantidade").eq("os_bling_id", blingId).eq("tipo", "peca"),
  ]);
  if (error || e2) throw new Error((error ?? e2)!.message);
  return datasDaOs(admin, { id: blingId, n: String(o.numero), maquina: String(o.equipamento ?? "").split(/\r?\n/)[0].trim() || "máquina sem nome", contato: Number(o.contato_bling_id ?? 0), pecas: (itens ?? []).map((i) => ({ codigo: String(i.codigo ?? "").trim(), nome: String(i.nome ?? "").trim(), qtd: Number(i.quantidade ?? 0) })) });
}
export async function abrirAprovacao(blingId: number): Promise<ParaAprovar | Falha> {
  const o = await lerParaAprovar(blingId);
  if (!o.negocia) return falha(`A OS está em "${o.situacao}" no Bling. Só se aprova em Liberado para negociação ou Aguardando aprovação.`);
  const resto = { ok: true as const, numero: o.numero, impressao: o.impressao, pendencias: o.pendencias, opcoes: o.opcoes, jaPago: o.jaPago, pagamentoDuvidoso: o.pagamentoDuvidoso };
  return { ...resto, data: o.pendencias.length ? { entrega: null, faltam: null, adianta: false } : await datasDaOs(clienteAdmin(), daLida(o, blingId)) };
}

const FRASES: Record<string, string> = {
  DECISAO_RECUSADA: "Esta OS tem uma recusa registrada. Desfaça a recusa antes de aprovar.", DECISAO_APROVADA: "Esta OS já tem uma aprovação registrada. Desfaça a aprovação antes.",
  DECISAO_ENVIANDO: "Estou gravando no Bling agora. Espere um minuto e tente de novo.",
};
export const fraseDoErro = (m: string): string | null => Object.entries(FRASES).find(([k]) => m.includes(k))?.[1] ?? null;

/** Registra a aprovação e põe na fila do Bling. Tudo conferido com a OS lida agora, e não com o que a tela mandou. */
export async function aprovar(blingId: number, p: PedidoAprovacao, quem: { id: string; nome: string }, feriados: ReadonlySet<string>): Promise<{ ok: true; id: number; a: Aprovacao } | Falha> {
  const admin = clienteAdmin(), hoje = hojeManaus(), [o, ja, cfg] = await Promise.all([lerParaAprovar(blingId), aprovacaoValendo(admin, blingId), lerConfigDecisoes(admin)]);
  if (!cfg || !decisaoLigada(cfg, o.numero)) return falha("A aprovação pelo sistema ainda não está ligada para esta OS.");
  if (!o.negocia) return falha(`A OS está em "${o.situacao}" no Bling. Atualize a tela.`);
  if (ja && !ja.gravada) return falha("Esta OS já foi aprovada. Atualize a tela.");
  if (o.pendencias.length) return falha(`Não dá para aprovar ainda. ${o.pendencias.join(" ")}`);
  if (p.impressao !== o.impressao) return falha("O orçamento mudou no Bling desde que você abriu. Feche, confira e abra de novo.");
  const c = conferirAprovacao(p, o.opcoes, o.jaPago, hoje, feriados);
  if (!c.ok) return c;
  const a = c.a, alvo = alvoDaAprovacao(o.base, o.v, a), data = await datasDaOs(admin, daLida(o, blingId), a.dia), d = data.entrega?.dias.find((x) => x.iso === a.dia);
  // A oficina mudou enquanto a pessoa negociava: mostra e espera ela confirmar de novo.
  if (d && piorou(p.visto, d.estado)) return { ok: false, erro: `Pela programação de agora, com esse dia ${textoDoDia(d)}. Combine com o PCP ou escolha outro dia. Se o cliente fizer questão, confirme de novo.`, entrega: data };
  const aviso = d?.estado === "nao" ? "A programação não dava conta deste dia." : d?.estado === "aperta" ? `Neste dia, ${d.atrasa} ${d.atrasa === 1 ? "cliente passaria" : "clientes passariam"} a esperar.` : null;
  const { data: id, error } = await admin.rpc("fechamento_aprovar", {
    p_usuario: quem.id,
    p: {
      bling_id: blingId, numero: o.numero, base: o.base, impressao_base: o.impressao, canonico: alvo, impressao: impressao(alvo), cheio: a.cheio, desconto: a.desconto, valor: a.valor, brinde: a.brinde, condicao: a.condicao,
      ja_pago: a.jaPago, recebido: a.recebido, a_receber: a.aReceber, receber_em: a.receberEm, dia: a.dia, dia_sugerido: data.entrega?.sugerida ?? null, aviso_data: aviso, obs: a.obs, substitui: ja?.id ?? null,
      obs_contato: [`Paga: ${a.condicao}`, a.obs].filter(Boolean).join(". ").slice(0, 300), volta: proximoAberto(hoje, feriados),
    },
  });
  if (error || id == null) {
    if (error?.code === "23505") return falha("Outra pessoa acabou de aprovar esta OS. Atualize a tela.");
    const f = fraseDoErro(error?.message ?? "");
    if (!f) console.error("[aprovação] registrar:", error?.message);
    return falha(f ?? "Não consegui salvar. Tente de novo.");
  }
  await registrar(admin, quem.nome.split(" ")[0], `Serviço aprovado pelo cliente, retirada ${a.dia.split("-").reverse().join("/")}`, { id: blingId }).catch(() => {});
  return { ok: true, id: Number(id), a };
}

// ───────────── a fila no Bling ─────────────

export type EnvioDecisao = { id: number; bling_id: number; tipo: "aprovacao" | "recusa"; aprovacao_id: number | null; recusa_id: number | null; tentativas: number };
type Fim = { estado: "feito" | "pendente" | "divergente"; erro?: string; minutos?: number; detalhe?: Record<string, unknown> };
type Ordem = { base: Canonico | null; canonico: Canonico | null; linhas: string[]; dia: string | null; destino: string };
const pausa = () => new Promise((r) => setTimeout(r, 350));
const semCR = (s: unknown) => String(s ?? "").replace(/\r\n/g, "\n").trim();
const nomeDe = async (admin: Admin, id: string) => String((await admin.from("usuarios").select("nome").eq("id", id).maybeSingle()).data?.nome ?? "BSH");

async function ordemDaFila(admin: Admin, f: EnvioDecisao, os: OsDoBling): Promise<Ordem> {
  if (f.tipo === "aprovacao") {
    const { data: a, error } = await admin.from("fechamento_aprovacoes").select("*").eq("id", f.aprovacao_id!).single();
    if (error) throw new Error(error.message);
    const ap: Aprovacao = { valor: Number(a.valor), desconto: Number(a.desconto), cheio: Number(a.cheio), brinde: a.brinde, condicao: a.condicao, jaPago: Number(a.ja_pago), recebido: Number(a.recebido), aReceber: Number(a.a_receber), receberEm: a.receber_em, dia: a.dia, obs: a.obs };
    return { base: a.base as Canonico, canonico: a.canonico as Canonico, linhas: linhasDaAprovacao(ap, await nomeDe(admin, a.feito_por), diaManaus(a.feito_em)), dia: ap.dia, destino: "Aprovada" };
  }
  const { data: r, error } = await admin.from("fechamento_recusas").select("*").eq("id", f.recusa_id!).single();
  if (error) throw new Error(error.message);
  const quando = diaManaus(r.feito_em), passos = passosDaRecusa({ motivo: r.motivo, detalhe: r.detalhe, destino: r.destino as Destino, dia: r.dia, isenta: r.isenta, porqueIsentou: r.porque_isentou, taxa: Number(r.taxa), motoboy: Number(r.motoboy), pagamento: r.pagamento as FormaPagamento | null }, await nomeDe(admin, r.feito_por), quando);
  // A remontagem só entra na programação com a taxa resolvida nas observações: sem nada a cobrar, isso fica escrito.
  if (r.destino !== "fica" && !passos.linhas.some(taxaNoBling) && !taxaNoBling(String(os.observacoesInternas ?? ""))) passos.linhas.push("TAXA DISPENSADA, sem valor a cobrar");
  return { base: null, canonico: null, linhas: passos.linhas, dia: r.dia, destino: passos.situacao };
}
/** As situações do Bling, pelos nomes que já existem lá. */
async function situacoesDaDecisao(tipo: EnvioDecisao["tipo"], destino: string): Promise<Pick<Alvo, "destino" | "origens" | "adiante">> {
  const l = await situacoesOs(), alvo = l.find((s) => mesmaSituacao(s.nome, destino));
  if (!alvo) throw new Error(`Não achei a situação "${destino}" no Bling.`);
  const momento = (nome: string) => momentoDa({ chave: situacaoDoPainel(nome).chave, situacao: nome }), chave = (nome: string) => situacaoDoPainel(nome).chave;
  return {
    destino: alvo.id,
    origens: l.filter((s) => s.id !== alvo.id && (momento(s.nome) === "negociar" || (tipo === "recusa" && ["nao_aprovada", "montar"].includes(chave(s.nome))))).map((s) => s.id),
    adiante: l.filter((s) => s.id !== alvo.id && (tipo === "aprovacao" ? ["aprovada", "oficina"].includes(filaDaSituacao(s.nome) ?? "") : destino !== "Não aprovada" && chave(s.nome) === "remontado")).map((s) => s.id),
  };
}

/** Leva uma decisão ao Bling: relê a OS, grava o que falta, muda a situação e só dá por feita depois de reler. */
export async function enviarDecisao(admin: Admin, f: EnvioDecisao): Promise<Fim> {
  let antes: OsDoBling | null = null, sits: Awaited<ReturnType<typeof situacoesDaDecisao>> | null = null, ordem: Ordem | null = null, alertas = "";
  for (let volta = 0; volta < 4; volta++) {
    const os = await lerOs(f.bling_id);
    ordem ??= await ordemDaFila(admin, f, os); sits ??= await situacoesDaDecisao(f.tipo, ordem.destino);
    const obs = comLinhas(String(os.observacoesInternas ?? ""), ordem.linhas), agora = canonicoDaOs(os), detalhe = { ...(antes ? { antes } : {}), ...(alertas ? { alertas } : {}) };
    const passo = passoDaDecisao({ ...sits, base: ordem.base, canonico: ordem.canonico, agora, obsCertas: semCR(obs) === semCR(os.observacoesInternas), dataCerta: !ordem.dia || String(os.dataPrevista ?? "").slice(0, 10) === ordem.dia, situacao: Number(os.situacao?.id) });
    if (passo === "pronto") return { estado: "feito", detalhe };
    if (passo === "divergente") {
      const chegou = [sits.destino, ...sits.origens, ...sits.adiante].includes(Number(os.situacao?.id)), difs = ordem.base ? diferencas(ordem.base, agora) : [];
      return { estado: "divergente", erro: chegou ? `O orçamento mudou no Bling depois da decisão (${difs.map((d) => d.campo).join(", ")}).` : `A OS está em "${await nomeDaSituacao(os)}" no Bling.`, detalhe: { ...detalhe, difs } };
    }
    await pausa();
    if (passo === "situacao") { alertas = alertasDoBling((await blingEscrever("PATCH", `/ordens/servico/${f.bling_id}/situacoes/${sits.destino}`)).json); continue; }
    antes ??= os;
    await blingEscrever("PUT", `/ordens/servico/${f.bling_id}`, { ...corpoParaPut(os, obs), ...(ordem.canonico ? camposDoValor(os, ordem.canonico) : {}), ...(ordem.dia ? { dataPrevista: ordem.dia } : {}) });
    const depois = await lerOs(f.bling_id), mudam = new Set(["observacoesInternas", "dataPrevista", "situacao", ...(ordem.canonico ? ["desconto", "total"] : [])]);
    const difs = [...diferencas(ordem.canonico ?? agora, canonicoDaOs(depois)), ...perdidos(os, depois, mudam)];
    if (semCR(depois.observacoesInternas) !== semCR(obs)) difs.push({ campo: "observações internas", esperado: semCR(obs).slice(-600), noBling: semCR(depois.observacoesInternas).slice(-600) });
    if (ordem.dia && String(depois.dataPrevista ?? "").slice(0, 10) !== ordem.dia) difs.push({ campo: "data prevista", esperado: ordem.dia, noBling: String(depois.dataPrevista ?? "") });
    if (difs.length) return { estado: "divergente", erro: `Ficou diferente no Bling: ${[...new Set(difs.map((d) => d.campo))].join(", ")}.`, detalhe: { difs, antes } };
  }
  return { estado: "pendente", erro: "O Bling aceitou, mas a OS ainda não aparece como foi gravada.", minutos: 2, detalhe: { antes } };
}

/** O que acontece depois de cada tentativa: a OS relida aparece no PCP e quem precisa agir é avisado. Sem valores. */
/** A OS já entrou sozinha na lavagem, na separação e na fila da montagem: diz quando deve ficar pronta. */
async function naProgramacao(blingId: number): Promise<string> {
  try {
    const { of, q } = await quadroDaOficina(), o = of.entrada.os.find((x) => x.id === blingId), f = o && ficaPronta(o, q);
    return f ? ` Já está na programação: pronta ${quando(f.t, of.entrada.agora)}, se a separação sair a tempo.` : "";
  } catch { return ""; }
}
export async function depoisDaDecisao(admin: Admin, f: EnvioDecisao, fim: Fim): Promise<void> {
  const aprovou = f.tipo === "aprovacao", oQue = aprovou ? "a aprovação" : "a recusa";
  if (fim.estado === "feito") await relerUmaOs(f.bling_id).catch(() => false);
  const { data: o } = await admin.from("os_bling").select("numero, equipamento, contato_bling_id, data_prevista").eq("bling_id", f.bling_id).maybeSingle();
  const n = String(o?.numero ?? f.bling_id), maq = String(o?.equipamento ?? "").split(/\r?\n/)[0], teste = Number(o?.contato_bling_id) === CONTATO_TESTE, meta = { os: n, id: f.bling_id };
  const dia = o?.data_prevista ? String(o.data_prevista).slice(0, 10).split("-").reverse().slice(0, 2).join("/") : "";
  // OS de teste não incomoda a equipe: só o gestor recebe.
  const avisar = (para: "pcp" | "consultor" | "gestores", texto: string, tela: string) => avisarEquipe(teste ? "gestores" : para, teste ? `TESTE. ${texto}` : texto, { ...meta, tela });
  if (fim.estado === "feito") {
    const alertas = String(fim.detalhe?.alertas ?? "");
    await registrar(admin, "BSH Flow", `${aprovou ? "Aprovação gravada e conferida no Bling, OS em Aprovada" : "Recusa gravada e conferida no Bling"}${alertas ? `. O Bling avisou: ${alertas}` : ""}`, { id: f.bling_id }).catch(() => {});
    if (aprovou) await avisar("pcp", `OS ${n}, ${maq}: o cliente aprovou. Liberada para separar as peças${dia ? `, retirada ${dia}` : ""}.${await naProgramacao(f.bling_id)}`, "/pcp");
    else {
      const { data: r } = await admin.from("fechamento_recusas").select("destino").eq("id", f.recusa_id!).maybeSingle();
      if (r && r.destino !== "fica") await avisar("pcp", `OS ${n}, ${maq}: o cliente não aprovou. Remontar sem conserto${dia ? `, ${r.destino === "motoboy" ? "motoboy leva" : "cliente busca"} ${dia}` : ""}.`, "/pcp");
    }
  }
  if (fim.estado === "divergente" || (fim.estado === "pendente" && f.tentativas === 4)) {
    const texto = fim.estado === "divergente" ? `OS ${n}: ${oQue} está registrada aqui, mas não foi confirmada no Bling. ${fim.erro} Abra a OS na Central de Fechamento.` : `OS ${n}: ${oQue} ainda não entrou no Bling depois de 4 tentativas. ${fim.erro} Vou continuar tentando.`;
    await avisar("gestores", texto, `/fechamento?os=${f.bling_id}`);
    if (!teste) await avisar("consultor", texto, `/fechamento?os=${f.bling_id}`);
  }
}

// ───────────── desfazer e tentar de novo ─────────────

/** Já gravada: só se desfaz depois que a OS voltar para a negociação no Bling. null = pode. */
export async function impedeDesfazer(blingId: number, envio: string): Promise<string | null> {
  if (envio !== "feito") return null;
  const os = await lerOs(blingId), situacao = await nomeDaSituacao(os);
  return momentoDa({ chave: situacaoDoPainel(situacao).chave, situacao }) === "negociar" ? null : `Já está em "${situacao}" no Bling. Volte a OS para Aguardando aprovação no Bling e desfaça aqui.`;
}
/** Manda de novo uma decisão que parou. A fila relê a OS antes de gravar. */
export async function tentarDeNovo(tipo: EnvioDecisao["tipo"], id: number): Promise<boolean> {
  const { data, error } = await clienteAdmin().from("os_fila").update({ estado: "pendente", erro: null, tentativas: 0, proxima_em: new Date().toISOString(), atualizado_em: new Date().toISOString() }).eq(tipo === "aprovacao" ? "aprovacao_id" : "recusa_id", id).eq("estado", "divergente").select("id");
  if (error) throw new Error(error.message);
  return data.length > 0;
}
