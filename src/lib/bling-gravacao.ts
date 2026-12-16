import "server-only";
import { blingEscrever, blingGet, clienteAdmin, ErroBling } from "@/lib/bling";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { hojeManaus, type Acessorio } from "@/lib/atendimento";
import { ehClienteTeste, faltasParaBling, LIMITE_OS_TESTE, montarCorpoOs, proximoNumeroLivre, VENDEDORES_BLING, type CorpoOsBling, type EntradaParaBling } from "@/lib/os-para-bling";

// Pedaço 5, em TESTE (gestor, 16/12/2026): gravar no Bling a OS aberta no balcão.
// Regras do protocolo de teste na conta real: só cliente "TESTE BSH", no máximo
// 3 OS, sempre CANCELADAS (nunca apagadas). Enquanto MODO_TESTE estiver ligado,
// o servidor recusa qualquer outro cliente.
export const MODO_TESTE = true;

type Lista<T> = { data?: T[] };

export type OsParaGravar = {
  id: string;
  codigo: string;
  cliente: string;
  maquina: string;
  abertaEm: string | null;
  blingOsId: number | null;
  blingNumero: string | null;
  blingSituacao: string | null;
  blingTeste: boolean;
  blingCanceladaEm: string | null;
  blingGravadaEm: string | null;
};

const CAMPOS = `id, codigo, situacao, tipo_atendimento, aberta_em, defeitos_rapidos, defeito_relatado, condicao, condicao_obs,
  acessorios, acessorios_nenhum, acessorios_obs, pedidos_cliente, servico_bling_id, servico_descricao, valor_servico,
  taxa_analise, taxa_dispensada, os_anterior_numero, garantia_fabricante, garantia_linha, nota_fiscal, prazo_cliente,
  bling_os_id, bling_numero, bling_situacao_nome, bling_teste, bling_cancelada_em, bling_gravada_em,
  clientes(nome, bling_contato_id), maquinas(tipo, marca, modelo, tensao, numero_serie)`;

type Linha = {
  id: string; codigo: string; situacao: string; tipo_atendimento: EntradaParaBling["tipoAtendimento"]; aberta_em: string | null;
  defeitos_rapidos: string[]; defeito_relatado: string | null; condicao: string[]; condicao_obs: string | null;
  acessorios: Acessorio[]; acessorios_nenhum: boolean; acessorios_obs: string | null; pedidos_cliente: string | null;
  servico_bling_id: number | null; servico_descricao: string | null; valor_servico: number | string | null;
  taxa_analise: number | string | null; taxa_dispensada: boolean; os_anterior_numero: string | null;
  garantia_fabricante: string | null; garantia_linha: string | null; nota_fiscal: string | null; prazo_cliente: string | null;
  bling_os_id: number | null; bling_numero: string | null; bling_situacao_nome: string | null; bling_teste: boolean;
  bling_cancelada_em: string | null; bling_gravada_em: string | null;
  clientes: { nome: string; bling_contato_id: number | null } | null;
  maquinas: { tipo: string; marca: string; modelo: string; tensao: string; numero_serie: string | null } | null;
};

const num = (v: number | string | null) => (v === null || v === undefined ? null : Number(v));

function resumo(l: Linha): OsParaGravar {
  const m = l.maquinas;
  return {
    id: l.id,
    codigo: l.codigo,
    cliente: l.clientes?.nome ?? "?",
    maquina: m ? `${m.tipo} ${m.marca} ${m.modelo}` : "?",
    abertaEm: l.aberta_em,
    blingOsId: l.bling_os_id,
    blingNumero: l.bling_numero,
    blingSituacao: l.bling_situacao_nome,
    blingTeste: l.bling_teste,
    blingCanceladaEm: l.bling_cancelada_em,
    blingGravadaEm: l.bling_gravada_em,
  };
}

function paraEntrada(l: Linha, vendedorBlingId: number): EntradaParaBling {
  const m = l.maquinas!;
  const nome = l.clientes?.nome ?? "";
  return {
    codigo: l.codigo,
    tipoAtendimento: l.tipo_atendimento,
    data: hojeManaus(),
    cliente: { nome, blingContatoId: l.clientes?.bling_contato_id ? Number(l.clientes.bling_contato_id) : null },
    maquina: { tipo: m.tipo, marca: m.marca, modelo: m.modelo, tensao: m.tensao, numeroSerie: m.numero_serie },
    defeitosRapidos: l.defeitos_rapidos ?? [],
    defeitoRelatado: l.defeito_relatado,
    condicao: l.condicao ?? [],
    condicaoObs: l.condicao_obs,
    acessorios: l.acessorios ?? [],
    acessoriosNenhum: l.acessorios_nenhum,
    acessoriosObs: l.acessorios_obs,
    pedidosCliente: l.pedidos_cliente,
    servicoBlingId: l.servico_bling_id ? Number(l.servico_bling_id) : null,
    servicoDescricao: l.servico_descricao,
    valorServico: num(l.valor_servico),
    taxaAnalise: num(l.taxa_analise),
    taxaDispensada: l.taxa_dispensada,
    osAnteriorNumero: l.os_anterior_numero,
    garantiaFabricante: l.garantia_fabricante,
    garantiaLinha: l.garantia_linha,
    notaFiscal: l.nota_fiscal,
    prazoCliente: l.prazo_cliente ? String(l.prazo_cliente).slice(0, 10) : null,
    vendedorBlingId,
    teste: MODO_TESTE,
  };
}

/** OS abertas no balcão (aguardando o Bling) e as já gravadas, mais recentes primeiro. */
export async function listarOsParaGravar(): Promise<{ pendentes: OsParaGravar[]; gravadas: OsParaGravar[]; testesUsados: number }> {
  const supabase = await clienteDaSessao();
  const { data } = await supabase.from("ordens_servico").select(CAMPOS)
    .eq("situacao", "aguardando_bling").order("aberta_em", { ascending: false }).limit(40);
  const linhas = (data ?? []) as unknown as Linha[];
  const { count } = await clienteAdmin().from("gravacoes_bling").select("id", { count: "exact", head: true })
    .eq("acao", "criar").eq("teste", true).in("situacao", ["ok", "incerta", "enviando"]);
  return {
    pendentes: linhas.filter((l) => !l.bling_os_id).map(resumo),
    gravadas: linhas.filter((l) => l.bling_os_id).map(resumo),
    testesUsados: count ?? 0,
  };
}

async function lerLinha(ordemId: string): Promise<Linha> {
  const supabase = await clienteDaSessao();
  const { data } = await supabase.from("ordens_servico").select(CAMPOS).eq("id", ordemId).maybeSingle();
  if (!data) throw new ErroBling("NAO_ENCONTRADO", "Atendimento não encontrado.");
  return data as unknown as Linha;
}

export type Previa = {
  os: OsParaGravar;
  vendedorId: number;
  faltas: string[];
  bloqueio: string | null;
  corpo: CorpoOsBling | null;
  /** Campos em português, na ordem da tela do Bling. */
  campos: [string, string][];
};

/** Prévia do que vai ao Bling. Nada é enviado aqui. */
export function vendedorValido(id: unknown): number {
  const n = Number(id);
  return VENDEDORES_BLING.some((v) => v.id === n) ? n : VENDEDORES_BLING[0].id;
}

/** Maior número de OS conhecido: cópia local + as mais recentes do Bling agora. */
async function proximoNumero(): Promise<{ numero: number; maior: number }> {
  const { data } = await clienteAdmin().from("os_bling").select("numero").order("bling_id", { ascending: false }).limit(300);
  const nums = ((data ?? []) as { numero: string | null }[]).map((o) => Number(o.numero)).filter((n) => Number.isSafeInteger(n));
  const recentes = (await blingGet<Lista<{ numero?: string }>>("/ordens/servico", { pagina: 1, limite: 100 })).data ?? [];
  nums.push(...recentes.map((o) => Number(o.numero)).filter((n) => Number.isSafeInteger(n)));
  if (!nums.length) throw new ErroBling("NUMERO", "Não consegui descobrir o último número de OS do Bling.");
  const maior = Math.max(...nums);
  // Confere no Bling os próximos números (o Bling recusa número repetido, mas é melhor nem tentar).
  const ocupados = new Set<number>();
  for (let n = maior + 1; n <= maior + 5; n++) {
    const l = (await blingGet<Lista<{ numero?: string }>>("/ordens/servico", { numero: String(n), limite: 100, pagina: 1 })).data ?? [];
    if (l.some((o) => Number(o.numero) === n)) ocupados.add(n); else break;
  }
  return { numero: proximoNumeroLivre(maior, ocupados), maior };
}

export async function previaGravacao(ordemId: string, vendedor?: unknown): Promise<Previa> {
  const l = await lerLinha(ordemId);
  const e = paraEntrada(l, vendedorValido(vendedor));
  const faltas = faltasParaBling(e);
  let bloqueio: string | null = null;
  if (l.situacao !== "aguardando_bling") bloqueio = "A OS ainda não foi aberta (está em rascunho ou desistiu na entrada).";
  else if (l.bling_os_id) bloqueio = `Esta OS já está no Bling (nº ${l.bling_numero}).`;
  else if (MODO_TESTE && !ehClienteTeste(e.cliente.nome)) bloqueio = "Fase de teste: só o cliente TESTE BSH pode ser gravado no Bling.";
  const corpo = faltas.length ? null : montarCorpoOs(e);
  let numeroHoje = "";
  if (corpo && !bloqueio) {
    try { numeroHoje = String((await proximoNumero()).numero); } catch { numeroHoje = "?"; }
  }
  const campos: [string, string][] = corpo ? [
    ["Cliente (contato do Bling)", `${e.cliente.nome} · ID ${corpo.contato.id}`],
    ["Data", corpo.data.split("-").reverse().join("/")],
    ["Vendedor", VENDEDORES_BLING.find((v) => v.id === corpo.vendedor.id)?.nome ?? String(corpo.vendedor.id)],
    ["Número da OS", `próximo livre, conferido na hora de gravar${numeroHoje ? ` (agora seria ${numeroHoje})` : ""}`],
    ["Situação", "Em aberto (padrão do Bling)"],
    ["Data prevista", corpo.dataPrevista ? `${corpo.dataPrevista.split("-").reverse().join("/")} (prazo que o cliente precisa; o robô troca na aprovação)` : "em branco"],
    ["Equipamento", corpo.equipamento],
    ["Nº de série + remessa", corpo.numeroSerieEquipamento ?? "—"],
    ["Descrição do problema", corpo.descricaoProblema],
    ["Observações", corpo.observacoes],
    ["Observações internas", corpo.observacoesInternas],
    ["Serviço", `${e.servicoDescricao ?? "serviço"} (ID ${corpo.servicos[0].produto.id}) · 1 hora × R$ ${corpo.servicos[0].valorUnitario.toFixed(2).replace(".", ",")}`],
    ["Total da OS", `R$ ${corpo.total.toFixed(2).replace(".", ",")}`],
  ] : [];
  return { os: resumo(l), vendedorId: e.vendedorBlingId!, faltas, bloqueio, corpo, campos };
}

let cacheSituacoes: { id: number; nome: string }[] | null = null;

/** Situações do módulo de OS no Bling (nomes e IDs). */
async function situacoesOs(): Promise<{ id: number; nome: string }[]> {
  if (cacheSituacoes) return cacheSituacoes;
  const mods = await blingGet<Lista<{ id: number; nome: string }>>("/situacoes/modulos");
  const mod = (mods.data ?? []).find((m) => /ordens?\s*de\s*servi|ordemservico/i.test(m.nome));
  if (!mod) throw new ErroBling("SITUACOES", "Não achei o módulo de Ordens de Serviço nas situações do Bling.");
  const r = await blingGet<Lista<{ id: number; nome: string }>>(`/situacoes/modulos/${mod.id}`);
  cacheSituacoes = r.data ?? [];
  return cacheSituacoes;
}

type OsLida = { id: number; numero?: string; total?: number; situacao?: { id?: number; nome?: string } };

async function lerOsBling(id: number): Promise<{ numero: string | null; situacao: string | null; situacaoId: number | null; total: number | null }> {
  const d = (await blingGet<{ data?: OsLida }>(`/ordens/servico/${id}`)).data;
  const sid = d?.situacao?.id ?? null;
  let nome = d?.situacao?.nome ?? null;
  if (!nome && sid) nome = (await situacoesOs().catch(() => [])).find((s) => s.id === sid)?.nome ?? null;
  return { numero: d?.numero ?? null, situacao: nome ?? (sid ? `ID ${sid}` : null), situacaoId: sid, total: typeof d?.total === "number" ? d.total : null };
}

export type ResultadoGravacao = { ok: true; numero: string | null; blingId: number; situacao: string | null; aviso?: string } | { ok: false; erro: string };

/**
 * Grava a OS no Bling. O "Confirmar" da tela manda de volta o corpo que o gestor
 * viu; se a OS mudou desde a prévia, recusa (para gravar exatamente o que foi visto).
 */
export async function gravarNoBling(ordemId: string, usuarioId: string, corpoVisto: string, vendedor: unknown): Promise<ResultadoGravacao> {
  const previa = await previaGravacao(ordemId, vendedor);
  if (previa.bloqueio) return { ok: false, erro: previa.bloqueio };
  if (!previa.corpo) return { ok: false, erro: `Falta: ${previa.faltas.join("; ")}.` };
  if (JSON.stringify(previa.corpo) !== corpoVisto) return { ok: false, erro: "A OS mudou desde a prévia. Veja a prévia de novo antes de confirmar." };

  // O número é decidido agora (pode ter entrado OS nova desde a prévia).
  const { numero } = await proximoNumero();
  const corpo: CorpoOsBling = { numero: String(numero), ...previa.corpo };

  const admin = clienteAdmin();
  const { data: gravacao, error: eRes } = await admin.rpc("reservar_gravacao_bling", {
    p_ordem: ordemId, p_usuario: usuarioId, p_teste: MODO_TESTE, p_corpo: corpo,
  });
  if (eRes) {
    const m = eRes.message.match(/GRAVACAO: (.*)/);
    return { ok: false, erro: m ? m[1] : "Não consegui reservar a gravação (banco). Avise o suporte." };
  }
  const idGravacao = Number(gravacao);

  let blingId: number;
  try {
    const r = await blingEscrever<{ data?: { id?: number } }>("POST", "/ordens/servico", corpo);
    const id = r.json?.data?.id;
    if (!id) {
      await admin.rpc("soltar_gravacao_bling", { p_ordem: ordemId, p_gravacao: idGravacao, p_incerta: true, p_status: r.status, p_erro: "Bling respondeu sem o ID da OS" });
      return { ok: false, erro: "O Bling respondeu, mas sem o ID da OS. Confira no Bling se a OS foi criada antes de tentar de novo." };
    }
    blingId = Number(id);
  } catch (e) {
    const incerta = e instanceof ErroBling && e.codigo === "INCERTO";
    const status = e instanceof ErroBling ? e.status ?? 0 : 0;
    const msg = e instanceof ErroBling ? e.message : "Erro inesperado ao gravar no Bling.";
    await admin.rpc("soltar_gravacao_bling", { p_ordem: ordemId, p_gravacao: idGravacao, p_incerta: incerta, p_status: status, p_erro: msg });
    return { ok: false, erro: msg };
  }

  // Confere no Bling o número e a situação que a OS recebeu.
  let lida: { numero: string | null; situacao: string | null; total?: number | null } = { numero: null, situacao: null };
  try { lida = await lerOsBling(blingId); } catch { lida = { numero: String(numero), situacao: null }; }
  // Confere o total: o Bling já gravou OS com serviço e total R$ 0,00 (95032, 95033).
  const esperado = previa.corpo.total;
  const aviso = typeof lida.total === "number" && Math.abs(lida.total - esperado) > 0.009
    ? `Atenção: no Bling o total ficou R$ ${lida.total.toFixed(2).replace(".", ",")} (esperado R$ ${esperado.toFixed(2).replace(".", ",")}). Confira a OS no Bling.`
    : undefined;
  const { error: eReg } = await admin.rpc("registrar_os_bling", {
    p_ordem: ordemId, p_bling_id: blingId, p_numero: lida.numero, p_situacao_nome: lida.situacao,
    p_usuario: usuarioId, p_teste: MODO_TESTE, p_gravacao: idGravacao,
  });
  if (eReg) {
    console.error("registrar_os_bling", ordemId, blingId, eReg.message);
    return { ok: false, erro: `A OS FOI criada no Bling (ID ${blingId}${lida.numero ? `, nº ${lida.numero}` : ""}), mas não consegui anotar no sistema. Não tente de novo: avise o suporte.` };
  }
  return { ok: true, numero: lida.numero, blingId, situacao: lida.situacao, aviso };
}

/**
 * Encerra no Bling uma OS de TESTE gravada pelo sistema: muda a situação para
 * SITUACAO_FIM_TESTE; nunca apaga, por causa da numeração repetida.
 * O Bling da loja não tem "Cancelada" e, de "Em aberto", só aceita Orçada,
 * aguardando peça, Sucata e DUMMY. Marcus escolheu Sucata (16/12/2026), como na OS 95005.
 */
export const SITUACAO_FIM_TESTE = "Sucata";

export async function cancelarTesteNoBling(ordemId: string, usuarioId: string): Promise<{ ok: true; situacao: string } | { ok: false; erro: string }> {
  const l = await lerLinha(ordemId);
  if (!l.bling_os_id) return { ok: false, erro: "Esta OS não está no Bling." };
  if (!l.bling_teste) return { ok: false, erro: "Só OS de teste podem ser encerradas por aqui." };
  if (l.bling_cancelada_em) return { ok: false, erro: "Esta OS de teste já foi encerrada." };
  const situacoes = await situacoesOs();
  const alvo = situacoes.find((s) => s.nome.trim().toLowerCase() === SITUACAO_FIM_TESTE.toLowerCase());
  if (!alvo) return { ok: false, erro: `Não achei a situação "${SITUACAO_FIM_TESTE}" no Bling (situações: ${situacoes.map((s) => s.nome).join(", ")}). Mude à mão no Bling.` };
  // Se alguém já mudou à mão no Bling, só anota no sistema (o Bling recusa mudar para a mesma situação).
  const antes = await lerOsBling(Number(l.bling_os_id)).catch(() => null);
  if (antes?.situacaoId !== alvo.id) {
    try {
      await blingEscrever("PATCH", `/ordens/servico/${l.bling_os_id}/situacoes/${alvo.id}`);
    } catch (e) {
      return { ok: false, erro: e instanceof ErroBling ? e.message : "Erro ao mudar a situação no Bling." };
    }
  }
  const lida = await lerOsBling(Number(l.bling_os_id)).catch(() => ({ situacao: alvo.nome, situacaoId: alvo.id, numero: null }));
  const { error } = await clienteAdmin().rpc("registrar_cancelamento_bling", { p_ordem: ordemId, p_situacao_nome: lida.situacao ?? alvo.nome, p_usuario: usuarioId });
  if (error) return { ok: false, erro: `Mudou para ${alvo.nome} no Bling, mas não consegui anotar no sistema.` };
  return { ok: true, situacao: lida.situacao ?? alvo.nome };
}

export { LIMITE_OS_TESTE };
