import "server-only";
import { blingEscrever, blingGet, clienteAdmin, ErroBling } from "@/lib/bling";
import { salvarPrimeiro } from "@/lib/bling-prioridade";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { hojeManaus, type Acessorio } from "@/lib/atendimento";
import { paraLinha, normalizar } from "@/lib/bling-leitura";
import { naListaDeExcecao } from "@/lib/orcamento-servidor";
import {
  CATEGORIA_GARANTIA, CONTATO_NOVO, ehClienteTeste, faltasParaBling, LIMITE_OS_TESTE, montarCorpoOs, proximoDoRodizio, proximoNumeroLivre, semWhatsappPorExcecao,
  RODIZIO_VENDEDORES, VENDEDORES_BLING, conferirOsGravada, ehOsDoAtendimento, type CorpoOsBling, type Divergencia, type EntradaParaBling,
} from "@/lib/os-para-bling";

// Pedaço 5 (gestor, 16/12/2026): gravar no Bling a OS aberta no balcão.
// Teste com 3 OS do cliente "TESTE BSH" aprovado por Marcus ("o teste ficou bom").
// MODO_TESTE desligado no mesmo dia: qualquer usuário grava, sempre com prévia e Confirmar.
// Religar = só TESTE BSH, máx. 3, encerrar em Sucata.
export const MODO_TESTE = false;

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
  taxa_analise, taxa_dispensada, os_anterior_numero, retorno_dentro_prazo, mau_uso, garantia_fabricante, garantia_linha, nota_fiscal, prazo_cliente,
  bling_os_id, bling_numero, bling_situacao_nome, bling_teste, bling_cancelada_em, bling_gravada_em, vendedor_bling_id, cliente_id,
  clientes(nome, bling_contato_id, celular, documento), mensagens:contatos_cliente!mensagens_contato_id(nome, telefone), maquinas(tipo, marca, modelo, tensao, numero_serie)`;

type Linha = {
  id: string; codigo: string; situacao: string; tipo_atendimento: EntradaParaBling["tipoAtendimento"]; aberta_em: string | null;
  defeitos_rapidos: string[]; defeito_relatado: string | null; condicao: string[]; condicao_obs: string | null;
  acessorios: Acessorio[]; acessorios_nenhum: boolean; acessorios_obs: string | null; pedidos_cliente: string | null;
  servico_bling_id: number | null; servico_descricao: string | null; valor_servico: number | string | null;
  taxa_analise: number | string | null; taxa_dispensada: boolean; os_anterior_numero: string | null;
  retorno_dentro_prazo: boolean | null; mau_uso: boolean | null;
  garantia_fabricante: string | null; garantia_linha: string | null; nota_fiscal: string | null; prazo_cliente: string | null;
  bling_os_id: number | null; bling_numero: string | null; bling_situacao_nome: string | null; bling_teste: boolean;
  bling_cancelada_em: string | null; bling_gravada_em: string | null; vendedor_bling_id: number | null; cliente_id: string;
  clientes: { nome: string; bling_contato_id: number | null; celular: string; documento: string | null } | null;
  mensagens: { nome: string; telefone: string | null } | null;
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

function paraEntrada(l: Linha, vendedorBlingId: number, contatoId: number | null, nomes: Record<string, string>): EntradaParaBling {
  const m = l.maquinas!;
  const nome = l.clientes?.nome ?? "";
  return {
    codigo: l.codigo,
    tipoAtendimento: l.tipo_atendimento,
    data: hojeManaus(),
    cliente: { nome, blingContatoId: contatoId },
    nomesEquipamento: nomes,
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
    retornoDentroPrazo: l.retorno_dentro_prazo,
    mauUso: l.mau_uso,
    garantiaFabricante: l.garantia_fabricante,
    garantiaLinha: l.garantia_linha,
    notaFiscal: l.nota_fiscal,
    prazoCliente: l.prazo_cliente ? String(l.prazo_cliente).slice(0, 10) : null,
    mensagensPara: l.mensagens?.telefone ? { nome: l.mensagens.nome, telefone: l.mensagens.telefone } : null,
    vendedorBlingId,
    teste: MODO_TESTE,
    envioPeloSistema: true, // virada: toda OS gravada aqui leva a marca BSH FLOW e o Make pula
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

export function vendedorValido(id: unknown): number | null {
  const n = Number(id);
  return VENDEDORES_BLING.some((v) => v.id === n) ? n : null;
}

/**
 * Último vendedor que o RODÍZIO usou: a OS gravada (fora do teste) mais recente
 * sem vendedor escolhido no Atendimento. Sem histórico, null (começa por Marcus).
 */
async function ultimoDoRodizio(): Promise<number | null> {
  const { data } = await clienteAdmin().from("gravacoes_bling").select("ordem_id, corpo")
    .eq("acao", "criar").eq("teste", false).eq("situacao", "ok").order("id", { ascending: false }).limit(30);
  const linhas = (data ?? []) as { ordem_id: string; corpo: { vendedor?: { id?: number } } | null }[];
  if (!linhas.length) return null;
  const supabase = await clienteDaSessao();
  const { data: oss } = await supabase.from("ordens_servico").select("id, vendedor_bling_id").in("id", linhas.map((l) => l.ordem_id));
  const escolhido = new Map(((oss ?? []) as { id: string; vendedor_bling_id: number | null }[]).map((o) => [o.id, o.vendedor_bling_id]));
  for (const l of linhas) {
    const v = Number(l.corpo?.vendedor?.id);
    if (!escolhido.get(l.ordem_id) && RODIZIO_VENDEDORES.includes(v)) return v;
  }
  return null;
}

/** Tabela "tipo do catálogo -> nome da loja" (ajustável pelo gestor nesta tela). */
export async function nomesEquipamento(): Promise<Record<string, string>> {
  const supabase = await clienteDaSessao();
  const { data } = await supabase.from("nomes_equipamento_bling").select("de, para");
  return Object.fromEntries(((data ?? []) as { de: string; para: string }[]).map((r) => [r.de, r.para]));
}

export async function listarNomesEquipamento(): Promise<{ de: string; para: string }[]> {
  const supabase = await clienteDaSessao();
  const { data } = await supabase.from("nomes_equipamento_bling").select("de, para").order("de");
  return (data ?? []) as { de: string; para: string }[];
}

type ContatoAchado = { id: number; nome: string; celular: string; documento: string };

/**
 * Contato do Bling para o cliente. Já ligado: usa. Senão procura duplicado no Bling
 * (pelo celular e pelo nome) antes de criar um novo (Marcus, 16/12/2026).
 * escolha: "novo" (criar mesmo assim) ou o ID de um contato achado.
 */
export type PlanoContato =
  | { tipo: "ligado"; id: number }
  | { tipo: "achado"; id: number; nome: string; motivo: string }
  | { tipo: "novo" }
  | { tipo: "escolher"; candidatos: ContatoAchado[] };

const so = (t: string | null | undefined) => String(t ?? "").replace(/\D/g, "");

async function procurarContato(nome: string, celular: string): Promise<{ porCelular: ContatoAchado[]; porNome: ContatoAchado[] }> {
  type C = { id: number; nome?: string; fantasia?: string; celular?: string; telefone?: string; numeroDocumento?: string; situacao?: string };
  const conv = (c: C): ContatoAchado => ({ id: c.id, nome: (c.nome || c.fantasia || "").trim(), celular: c.celular || c.telefone || "", documento: so(c.numeroDocumento) });
  const vivos = (l: C[]) => l.filter((c) => c.situacao !== "E");
  const cel = so(celular);
  const porCelular = cel.length >= 10 ? vivos((await blingGet<Lista<C>>("/contatos", { telefone: cel, limite: 20, pagina: 1 })).data ?? []) : [];
  const palavras = normalizar(nome).split(" ").filter((w) => w.length >= 2);
  let porNome: C[] = [];
  if (palavras.length) {
    porNome = vivos((await blingGet<Lista<C>>("/contatos", { pesquisa: palavras[0], limite: 100, pagina: 1 })).data ?? [])
      .filter((c) => { const n = normalizar(`${c.nome ?? ""} ${c.fantasia ?? ""}`); return palavras.every((w) => n.includes(w)); });
  }
  // Sem repetir o mesmo contato (achado pelo celular E pelo nome): o upsert recusa linha repetida.
  const todos = [...new Map([...porCelular, ...porNome].map((c) => [c.id, c])).values()];
  if (todos.length) {
    const { error } = await clienteAdmin().from("contatos_bling").upsert(todos.map((c) => paraLinha(c)));
    if (error) console.error("contatos_bling upsert", error.message);
  }
  const idsCel = new Set(porCelular.map((c) => c.id));
  return { porCelular: porCelular.map(conv), porNome: porNome.filter((c) => !idsCel.has(c.id)).map(conv).slice(0, 8) };
}

async function planoContato(l: Linha, escolha?: string): Promise<PlanoContato> {
  if (l.clientes?.bling_contato_id) return { tipo: "ligado", id: Number(l.clientes.bling_contato_id) };
  const { porCelular, porNome } = await procurarContato(l.clientes?.nome ?? "", l.clientes?.celular ?? "");
  const achados = [...porCelular, ...porNome];
  if (escolha === "novo") return { tipo: "novo" };
  const escolhido = achados.find((c) => String(c.id) === escolha);
  if (escolhido) return { tipo: "achado", id: escolhido.id, nome: escolhido.nome, motivo: "escolhido na prévia" };
  if (porCelular.length === 1) return { tipo: "achado", id: porCelular[0].id, nome: porCelular[0].nome, motivo: "mesmo celular" };
  if (achados.length) return { tipo: "escolher", candidatos: achados };
  return { tipo: "novo" };
}

/** Liga o cliente ao contato do Bling (achado ou recém-criado). */
async function ligarCliente(clienteId: string, contatoId: number): Promise<void> {
  const supabase = await clienteDaSessao();
  const { error } = await supabase.rpc("ligar_cliente_bling", { p_cliente: clienteId, p_bling_id: contatoId });
  if (error && !error.message.includes("CLIENTE_JA_LIGADO")) {
    if (error.message.includes("CONTATO_JA_LIGADO")) throw new ErroBling("CONTATO", "Esse contato do Bling já está ligado a outro cliente do sistema. Confira o cadastro antes de gravar.");
    throw new ErroBling("CONTATO", "Não consegui ligar o cliente ao contato do Bling.");
  }
}

/** Cria o contato no Bling com o mínimo (nome + celular, CPF/CNPJ se houver). */
async function criarContato(l: Linha): Promise<number> {
  const c = l.clientes!;
  const doc = so(c.documento);
  const corpo: Record<string, unknown> = { nome: c.nome.trim(), tipo: doc.length === 14 ? "J" : "F", situacao: "A", celular: so(c.celular) };
  if (doc) corpo.numeroDocumento = doc;
  let r: { json: { data?: { id?: number } } | null };
  try {
    r = await blingEscrever<{ data?: { id?: number } }>("POST", "/contatos", corpo);
  } catch (e) {
    if (e instanceof ErroBling && e.codigo === "SEM_PERMISSAO") {
      throw new ErroBling("SEM_PERMISSAO", "O Bling não deixou criar o cliente: falta a permissão \"Clientes e Fornecedores: Gerenciar Contatos\" no aplicativo do sistema. Peça ao gestor para liberar e clicar em Reconectar no Diagnóstico. Nada foi gravado.", 403);
    }
    if (e instanceof ErroBling && e.codigo === "INCERTO") {
      throw new ErroBling("INCERTO", "A ligação caiu ao criar o cliente no Bling. Veja a prévia de novo: o sistema procura o cliente pelo celular antes de criar outro.");
    }
    throw e;
  }
  const id = Number(r.json?.data?.id);
  if (!id) throw new ErroBling("CONTATO", "O Bling não devolveu o ID do cliente criado. Veja a prévia de novo antes de tentar.");
  await clienteAdmin().from("contatos_bling").upsert([paraLinha({ id, nome: c.nome.trim(), celular: so(c.celular), numeroDocumento: doc || undefined, tipo: corpo.tipo as string })]);
  return id;
}

/** Maior número de OS conhecido: cópia local + as mais recentes do Bling agora. */
export async function proximoNumero(): Promise<{ numero: number; maior: number }> {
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

/** OS gravadas hoje (Manaus) cuja etiqueta e boas-vindas ainda não saíram pelo sistema. */
export async function gravadasHojeSemAviso(): Promise<{ id: string; blingNumero: string | null; cliente: string }[]> {
  const { gravadas } = await listarOsParaGravar();
  const dia = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Manaus" }) : "");
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
  const doDia = gravadas.filter((o) => o.blingOsId && dia(o.blingGravadaEm) === hoje);
  if (doDia.length === 0) return [];
  const { data } = await clienteAdmin().from("envios_os").select("bling_id").in("bling_id", doDia.map((o) => o.blingOsId!));
  const comEnvio = new Set(((data ?? []) as { bling_id: number }[]).map((e) => e.bling_id));
  return doDia.filter((o) => !comEnvio.has(o.blingOsId!)).map((o) => ({ id: o.id, blingNumero: o.blingNumero, cliente: o.cliente }));
}

export type Previa = {
  os: OsParaGravar;
  vendedorId: number;
  /** De onde veio o vendedor: escolhido no Atendimento, aqui na prévia ou rodízio. */
  vendedorOrigem: "atendimento" | "previa" | "rodizio";
  contato: PlanoContato | null;
  faltas: string[];
  bloqueio: string | null;
  corpo: CorpoOsBling | null;
  /** Empresa da lista de exceção sem pessoa de contato: só a etiqueta sai. */
  semWhatsapp: boolean;
  /** Campos em português, na ordem da tela do Bling. */
  campos: [string, string][];
};

/** Prévia do que vai ao Bling. Nada é gravado aqui (só leituras no Bling). Passa na frente das leituras automáticas. */
export const previaGravacao = (ordemId: string, vendedor?: unknown, contatoEscolha?: string): Promise<Previa> =>
  salvarPrimeiro(() => montarPrevia(ordemId, vendedor, contatoEscolha));

async function montarPrevia(ordemId: string, vendedor?: unknown, contatoEscolha?: string): Promise<Previa> {
  let l = await lerLinha(ordemId);
  // Tentativa anterior sem resposta: confere no Bling antes de qualquer coisa (nunca libera às cegas).
  let pendente: TentativaPendente | null = null;
  if (l.situacao === "aguardando_bling" && !l.bling_os_id) {
    const r = await resolverTentativasPendentes(ordemId).catch(() => null);
    pendente = await tentativaPendente(ordemId);
    if (r?.achadas) l = await lerLinha(ordemId);
  }
  let vendedorId = vendedorValido(vendedor);
  let vendedorOrigem: Previa["vendedorOrigem"] = "previa";
  if (!vendedorId && vendedorValido(l.vendedor_bling_id)) { vendedorId = Number(l.vendedor_bling_id); vendedorOrigem = "atendimento"; }
  if (!vendedorId) { vendedorId = proximoDoRodizio(await ultimoDoRodizio()); vendedorOrigem = "rodizio"; }

  let bloqueio: string | null = null;
  if (l.situacao !== "aguardando_bling") bloqueio = "A OS ainda não foi aberta (está em rascunho ou desistiu na entrada).";
  else if (l.bling_os_id) bloqueio = `Esta OS já está no Bling (nº ${l.bling_numero}).`;
  else if (pendente) bloqueio = textoPendente(pendente);
  else if (MODO_TESTE && !ehClienteTeste(l.clientes?.nome ?? "")) bloqueio = "Fase de teste: só o cliente TESTE BSH pode ser gravado no Bling.";

  const contato = bloqueio ? null : await planoContato(l, contatoEscolha);
  if (contato?.tipo === "escolher") bloqueio = "Achei no Bling cliente(s) parecido(s). Escolha abaixo se é um deles ou se é cliente novo.";
  const contatoId = !contato ? (l.clientes?.bling_contato_id ? Number(l.clientes.bling_contato_id) : null)
    : contato.tipo === "ligado" || contato.tipo === "achado" ? contato.id : contato.tipo === "novo" ? CONTATO_NOVO : null;

  const e = paraEntrada(l, vendedorId, contatoId, await nomesEquipamento());
  const faltas = faltasParaBling(e).filter((f) => !(contato?.tipo === "escolher" && f.includes("contato do Bling")));
  const corpo = faltas.length || contatoId === null ? null : montarCorpoOs(e);
  // Só para mostrar na prévia: quem decide é o envio, que lê a lista de novo.
  const semWhatsapp = contatoId !== null && contatoId !== CONTATO_NOVO
    && semWhatsappPorExcecao(await naListaDeExcecao(contatoId).catch(() => false), l.mensagens?.telefone);
  let numeroHoje = "";
  if (corpo && !bloqueio) {
    try { numeroHoje = String((await proximoNumero()).numero); } catch { numeroHoje = "?"; }
  }
  const nomeVendedor = VENDEDORES_BLING.find((v) => v.id === vendedorId)?.nome ?? String(vendedorId);
  const origem = { atendimento: "escolhido no Atendimento", previa: "escolhido aqui", rodizio: "rodízio Marcus/Neto" }[vendedorOrigem];
  const textoContato = !contato ? "" : contato.tipo === "ligado" ? `${e.cliente.nome} · contato do Bling ID ${contato.id}`
    : contato.tipo === "achado" ? `${contato.nome} · já existe no Bling (ID ${contato.id}, ${contato.motivo}): será ligado`
    : contato.tipo === "novo" ? `${e.cliente.nome} · CLIENTE NOVO: será criado no Bling (nome, celular${l.clientes?.documento ? ", CPF/CNPJ" : ""})` : "";
  const campos: [string, string][] = corpo ? [
    ["Cliente (contato do Bling)", textoContato],
    ["Data", corpo.data.split("-").reverse().join("/")],
    ["Vendedor", `${nomeVendedor} (${origem})`],
    ["Número da OS", `próximo livre, conferido na hora de gravar${numeroHoje ? ` (agora seria ${numeroHoje})` : ""}`],
    ["Situação", "Em aberto (padrão do Bling)"],
    ["Categoria", corpo.categoria.id === CATEGORIA_GARANTIA ? "Garantia" : "Venda de Serviços"],
    ["Data prevista", corpo.dataPrevista ? `${corpo.dataPrevista.split("-").reverse().join("/")} (prazo que o cliente precisa; o robô troca na aprovação)` : "em branco"],
    ["Equipamento", corpo.equipamento],
    ["Nº de série + remessa", corpo.numeroSerieEquipamento ?? "—"],
    ["Descrição do problema", corpo.descricaoProblema],
    ["Observações", corpo.observacoes],
    ["Mensagens (WhatsApp) para", l.mensagens?.telefone ? `${l.mensagens.nome} · ${l.mensagens.telefone} (marca WHATSAPP nas obs internas)` : `celular do cadastro do cliente${l.clientes?.celular ? ` (${l.clientes.celular})` : ""}`],
    ["Observações internas", corpo.observacoesInternas],
    ["Serviço", `${e.servicoDescricao ?? "serviço"} (ID ${corpo.servicos[0].produto.id}) · 1 hora × R$ ${corpo.servicos[0].valorUnitario.toFixed(2).replace(".", ",")}`],
    ["Total da OS", `R$ ${corpo.total.toFixed(2).replace(".", ",")}`],
  ] : [];
  return { os: resumo(l), vendedorId, vendedorOrigem, contato, faltas, bloqueio, corpo, semWhatsapp, campos };
}

let cacheSituacoes: { id: number; nome: string }[] | null = null;

/** Situações do módulo de OS no Bling (nomes e IDs). */
export async function situacoesOs(): Promise<{ id: number; nome: string }[]> {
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

export type ResultadoGravacao =
  | { ok: true; numero: string | null; blingId: number; situacao: string | null; conferencia: Conferencia; aviso?: string }
  | { ok: false; erro: string };

export type Conferencia = "confirmada" | "divergente" | "nao_conferida";

// ───────────── travas contra OS duplicada e conferência depois de gravar (20/12/2026) ─────────────

/** Tentativa "incerta" (o envio falhou no meio): espera o Bling terminar antes de procurar. */
const ESPERA_INCERTA_MS = 60_000;
/** Tentativa "enviando" sem fim: só é tratada como morta depois do tempo máximo da tela + folga. */
const ESPERA_ENVIANDO_MS = 5 * 60_000;

type LinhaGravacao = {
  id: number; ordem_id: string; situacao: string; corpo: (CorpoOsBling & { numero?: string }) | null; criado_por: string | null;
  criado_em: string; terminado_em: string | null; teste: boolean; bling_os_id: number | null;
};

export type TentativaPendente = { id: number; situacao: string; numero: string | null; criadoEm: string; liberaEm: number };

const prontaParaConferir = (g: Pick<LinhaGravacao, "situacao" | "criado_em" | "terminado_em">) =>
  g.situacao === "incerta"
    ? new Date(g.terminado_em ?? g.criado_em).getTime() + ESPERA_INCERTA_MS
    : new Date(g.criado_em).getTime() + ESPERA_ENVIANDO_MS;

async function pendentesDaOs(ordemId: string): Promise<LinhaGravacao[]> {
  const { data } = await clienteAdmin().from("gravacoes_bling")
    .select("id, ordem_id, situacao, corpo, criado_por, criado_em, terminado_em, teste, bling_os_id")
    .eq("ordem_id", ordemId).eq("acao", "criar").in("situacao", ["enviando", "incerta"]).order("id");
  return (data ?? []) as LinhaGravacao[];
}

async function tentativaPendente(ordemId: string): Promise<TentativaPendente | null> {
  const g = (await pendentesDaOs(ordemId))[0];
  return g ? { id: g.id, situacao: g.situacao, numero: g.corpo?.numero ?? null, criadoEm: g.criado_em, liberaEm: prontaParaConferir(g) } : null;
}

function horaManaus(ms: number): string {
  return new Date(ms).toLocaleTimeString("pt-BR", { timeZone: "America/Manaus", hour: "2-digit", minute: "2-digit" });
}

function textoPendente(p: TentativaPendente): string {
  const quando = p.liberaEm > Date.now() ? ` O sistema confere no Bling a partir das ${horaManaus(p.liberaEm)}: abra a prévia de novo depois disso.` : " O sistema não conseguiu conferir no Bling agora: tente abrir a prévia de novo em instantes.";
  return `A última tentativa de gravar esta OS (nº ${p.numero ?? "?"}) ficou sem resposta do Bling. Para não criar OS duplicada, nada é gravado até conferir se ela foi criada.${quando} Não crie esta OS à mão no Bling. O gestor também pode resolver no quadro "Gravações para conferir".`;
}

type OsCompleta = Record<string, unknown> & {
  id?: number; numero?: string; observacoesInternas?: string; situacao?: { id?: number; nome?: string }; total?: number;
};

async function lerOsCompleta(id: number): Promise<OsCompleta> {
  const d = (await blingGet<{ data?: OsCompleta }>(`/ordens/servico/${id}`)).data;
  if (!d) throw new ErroBling("NAO_ENCONTRADO", "O Bling não encontrou a OS.");
  if (!d.situacao?.nome && d.situacao?.id) {
    const nome = (await situacoesOs().catch(() => [])).find((s) => s.id === d.situacao!.id)?.nome;
    if (nome) d.situacao = { ...d.situacao, nome };
  }
  return d;
}

type Procura = { tipo: "achada"; os: OsCompleta } | { tipo: "nao_existe" } | { tipo: "outra"; numero: string };

/**
 * Procura no Bling a OS que uma tentativa pode ter criado: pelo número tentado (filtro do Bling,
 * as 100 OS mais recentes e a cópia local) e confirma pelo código ATD nas observações internas.
 */
async function procurarOsDaTentativa(numero: string, codigo: string): Promise<Procura> {
  const ids = new Set<number>();
  const doNumero = (l: { id?: number; numero?: string }[]) => l.filter((o) => String(o.numero) === numero && o.id).forEach((o) => ids.add(Number(o.id)));
  doNumero((await blingGet<Lista<{ id?: number; numero?: string }>>("/ordens/servico", { numero, limite: 100, pagina: 1 })).data ?? []);
  doNumero((await blingGet<Lista<{ id?: number; numero?: string }>>("/ordens/servico", { limite: 100, pagina: 1 })).data ?? []);
  const { data: local } = await clienteAdmin().from("os_bling").select("bling_id").eq("numero", numero);
  ((local ?? []) as { bling_id: number }[]).forEach((o) => ids.add(Number(o.bling_id)));
  let outra = false;
  for (const id of ids) {
    const os = await lerOsCompleta(id).catch((e) => { if (e instanceof ErroBling && e.codigo === "NAO_ENCONTRADO") return null; throw e; });
    if (!os) continue;
    if (ehOsDoAtendimento(os.observacoesInternas, codigo)) return { tipo: "achada", os };
    outra = true;
  }
  return outra ? { tipo: "outra", numero } : { tipo: "nao_existe" };
}

/** Compara o que foi enviado com a OS relida e guarda o resultado na gravação. */
async function anotarConferencia(idGravacao: number, corpo: CorpoOsBling | null, os: OsCompleta | null, usuarioId: string | null): Promise<{ conferencia: Conferencia; divergencias: Divergencia[] }> {
  let conferencia: Conferencia = "nao_conferida";
  let divergencias: Divergencia[] = [];
  if (corpo && os) {
    divergencias = conferirOsGravada(corpo, os);
    conferencia = divergencias.length ? "divergente" : "confirmada";
  }
  const { error } = await clienteAdmin().from("gravacoes_bling").update({
    conferencia, conferencia_detalhe: divergencias.length ? divergencias : null, conferida_em: new Date().toISOString(), conferida_por: usuarioId,
  }).eq("id", idGravacao);
  if (error) console.error("anotar conferencia", idGravacao, error.message);
  return { conferencia, divergencias };
}

async function registrar(ordemId: string, idGravacao: number, os: OsCompleta, blingId: number, usuarioId: string | null, teste: boolean): Promise<string | null> {
  const args = {
    p_ordem: ordemId, p_bling_id: blingId, p_numero: os.numero ?? null, p_situacao_nome: os.situacao?.nome ?? null,
    p_usuario: usuarioId, p_teste: teste, p_gravacao: idGravacao,
  };
  let { error } = await clienteAdmin().rpc("registrar_os_bling", args);
  if (error && !/GRAVACAO:/.test(error.message)) {
    await new Promise((r) => setTimeout(r, 1000));
    ({ error } = await clienteAdmin().rpc("registrar_os_bling", args));
  }
  if (error) console.error("registrar_os_bling", ordemId, blingId, error.message);
  return error ? error.message : null;
}

export type ResolucaoTentativas = { achadas: number; liberadas: number; aguardando: number; problemas: string[] };

/**
 * Resolve as tentativas sem resposta de uma OS: procura no Bling; se a OS existe (com o código ATD),
 * liga ao sistema e confere; se não existe, libera nova tentativa. Nunca antes do tempo de espera.
 * usuarioId null = conferência automática (abrir a prévia).
 */
export async function resolverTentativasPendentes(ordemId: string, usuarioId: string | null = null, nota?: string): Promise<ResolucaoTentativas> {
  const res: ResolucaoTentativas = { achadas: 0, liberadas: 0, aguardando: 0, problemas: [] };
  const pend = await pendentesDaOs(ordemId);
  if (!pend.length) return res;
  const l = await lerLinha(ordemId);
  for (const g of pend) {
    if (prontaParaConferir(g) > Date.now()) { res.aguardando++; continue; }
    const numero = g.corpo?.numero;
    if (!numero) { res.problemas.push(`Tentativa ${g.id} sem número anotado: confira no Bling pelo código ${l.codigo}.`); continue; }
    const achou = await procurarOsDaTentativa(String(numero), l.codigo);
    if (achou.tipo === "achada") {
      const blingId = Number(achou.os.id);
      const erro = await registrar(ordemId, g.id, achou.os, blingId, g.criado_por, g.teste);
      if (erro) { res.problemas.push(`A OS nº ${achou.os.numero} existe no Bling com o código ${l.codigo}, mas não consegui ligar: ${erro.replace(/^.*GRAVACAO: /, "")}`); continue; }
      await clienteAdmin().from("gravacoes_bling").update({ nota: `Sem resposta na hora; achada no Bling na conferência ${usuarioId ? "do gestor" : "automática"} (${new Date().toISOString()}).` }).eq("id", g.id);
      await anotarConferencia(g.id, g.corpo, achou.os, usuarioId);
      res.achadas++;
    } else {
      const motivo = achou.tipo === "outra" ? `o nº ${numero} existe no Bling, mas é de outra OS (sem o código ${l.codigo})` : `não existe OS nº ${numero} no Bling`;
      const { error } = await clienteAdmin().rpc("liberar_gravacao_bling", {
        p_ordem: ordemId, p_gravacao: g.id, p_usuario: usuarioId,
        p_nota: `${nota ?? (usuarioId ? "Gestor pediu liberar" : "Conferência automática")}: ${motivo}. Nova tentativa liberada.`,
      });
      if (error) res.problemas.push(error.message.replace(/^.*GRAVACAO: /, "")); else res.liberadas++;
    }
  }
  return res;
}

/** Grava a OS no Bling, na frente das leituras automáticas. */
export const gravarNoBling = (ordemId: string, usuarioId: string, corpoVisto: string, vendedor: unknown, contatoEscolha?: string): Promise<ResultadoGravacao> =>
  salvarPrimeiro(() => gravar(ordemId, usuarioId, corpoVisto, vendedor, contatoEscolha));

/**
 * Grava a OS no Bling. O "Confirmar" da tela manda de volta o corpo que o gestor
 * viu; se a OS mudou desde a prévia, recusa (para gravar exatamente o que foi visto).
 */
async function gravar(ordemId: string, usuarioId: string, corpoVisto: string, vendedor: unknown, contatoEscolha?: string): Promise<ResultadoGravacao> {
  const previa = await montarPrevia(ordemId, vendedor, contatoEscolha);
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
    if (!m && /gravacoes_bling_numero_vivo|duplicate key/i.test(eRes.message)) return { ok: false, erro: `O número ${numero} acabou de ser usado por outra gravação. Clique em Confirmar de novo.` };
    return { ok: false, erro: m ? m[1] : "Não consegui reservar a gravação (banco). Avise o suporte." };
  }
  const idGravacao = Number(gravacao);

  // Cliente: liga ao contato achado ou cria no Bling (só depois do Confirmar).
  const plano = previa.contato;
  if (plano && plano.tipo !== "ligado") {
    try {
      const l = await lerLinha(ordemId);
      const contatoId = plano.tipo === "achado" ? plano.id : await criarContato(l);
      await ligarCliente(l.cliente_id, contatoId);
      corpo.contato = { id: contatoId };
    } catch (e) {
      const msg = e instanceof ErroBling ? e.message : "Erro ao preparar o cliente no Bling.";
      await admin.rpc("soltar_gravacao_bling", { p_ordem: ordemId, p_gravacao: idGravacao, p_incerta: false, p_status: e instanceof ErroBling ? e.status ?? 0 : 0, p_erro: msg });
      return { ok: false, erro: msg };
    }
  }
  if (!corpo.contato.id) {
    await admin.rpc("soltar_gravacao_bling", { p_ordem: ordemId, p_gravacao: idGravacao, p_incerta: false, p_status: 0, p_erro: "sem contato" });
    return { ok: false, erro: "O cliente não tem contato no Bling. Veja a prévia de novo." };
  }
  // O diário guarda exatamente o que vai ao Bling (com o contato real do cliente novo).
  if (plano && plano.tipo !== "ligado") {
    const { error } = await admin.from("gravacoes_bling").update({ corpo }).eq("id", idGravacao);
    if (error) console.error("corpo final da gravação", idGravacao, error.message);
  }

  let blingId: number;
  try {
    const r = await blingEscrever<{ data?: { id?: number } }>("POST", "/ordens/servico", corpo);
    const id = r.json?.data?.id;
    if (!id) throw new ErroBling("INCERTO", "O Bling respondeu, mas sem o ID da OS.", r.status);
    blingId = Number(id);
  } catch (e) {
    const incerta = e instanceof ErroBling && e.codigo === "INCERTO";
    const status = e instanceof ErroBling ? e.status ?? 0 : 0;
    const msg = e instanceof ErroBling ? e.message : "Erro inesperado ao gravar no Bling.";
    await admin.rpc("soltar_gravacao_bling", { p_ordem: ordemId, p_gravacao: idGravacao, p_incerta: incerta, p_status: status, p_erro: msg });
    if (!incerta) return { ok: false, erro: msg };
    // Incerto: dá uns segundos ao Bling e procura a OS pelo número + código ATD.
    await new Promise((r) => setTimeout(r, 4000));
    try {
      const achou = await procurarOsDaTentativa(String(numero), previa.os.codigo);
      if (achou.tipo === "achada") {
        const id = Number(achou.os.id);
        const erro = await registrar(ordemId, idGravacao, achou.os, id, usuarioId, MODO_TESTE);
        if (!erro) {
          await admin.from("gravacoes_bling").update({ nota: "Resposta do Bling falhou; OS achada pelo número e código ATD logo em seguida." }).eq("id", idGravacao);
          const c = await anotarConferencia(idGravacao, corpo, achou.os, usuarioId);
          return { ok: true, numero: achou.os.numero ?? null, blingId: id, situacao: achou.os.situacao?.nome ?? null, conferencia: c.conferencia, aviso: avisoConferencia(c) };
        }
      }
    } catch { /* fica incerta: a conferência automática resolve depois */ }
    return { ok: false, erro: `${msg} Para não duplicar, esta OS fica travada até o sistema conferir no Bling (a partir das ${horaManaus(Date.now() + ESPERA_INCERTA_MS)}). Não crie a OS à mão no Bling.` };
  }

  // Conferência: relê a OS inteira e compara com o que foi enviado.
  let os: OsCompleta | null = null;
  try { os = await lerOsCompleta(blingId); } catch { os = null; }
  const erroReg = await registrar(ordemId, idGravacao, os ?? { numero: String(numero) }, blingId, usuarioId, MODO_TESTE);
  if (erroReg) {
    return { ok: false, erro: `A OS FOI criada no Bling (ID ${blingId}, nº ${os?.numero ?? numero}), mas não consegui anotar no sistema. Não tente de novo e não crie à mão: o sistema liga sozinho na próxima conferência (em até 5 minutos, ao abrir a prévia) ou o gestor resolve no quadro "Gravações para conferir".` };
  }
  const c = await anotarConferencia(idGravacao, corpo, os, usuarioId);
  return { ok: true, numero: os?.numero ?? String(numero), blingId, situacao: os?.situacao?.nome ?? null, conferencia: c.conferencia, aviso: avisoConferencia(c) };
}

function avisoConferencia(c: { conferencia: Conferencia; divergencias: Divergencia[] }): string | undefined {
  if (c.conferencia === "confirmada") return undefined;
  if (c.conferencia === "nao_conferida") return "Não consegui reler a OS no Bling para conferir. Ela aparece no quadro \"Gravações para conferir\".";
  return `CONFIRA NO BLING: depois de gravar, ${c.divergencias.length} campo(s) ficaram diferentes do que foi enviado (${c.divergencias.map((d) => d.campo).join(", ")}). Detalhes no quadro "Gravações para conferir".`;
}

// ───────────── quadro "Gravações para conferir" (pedaço 3, 20/12/2026) ─────────────

export const PRAZO_RECONFERIR_MS = 2 * 60 * 60_000;

export type ItemConferir = {
  id: number; ordemId: string; codigo: string; cliente: string; situacao: string; conferencia: string | null;
  numeroTentado: string | null; blingNumero: string | null; blingOsId: number | null; criadoEm: string;
  erro: string | null; nota: string | null; divergencias: Divergencia[]; liberaEm: number | null;
  /** Ainda dentro da espera (o Bling pode estar terminando de gravar). */
  cedo: boolean;
  /** Ainda vale reler e comparar (até 2 h da gravação). */
  podeReconferir: boolean;
};

/** Gravações que pedem atenção: sem resposta, divergentes ou não conferidas. Mais as últimas conferências. */
export async function listarParaConferir(): Promise<{ atencao: ItemConferir[]; recentes: ItemConferir[] }> {
  const sel = "id, ordem_id, situacao, conferencia, conferencia_detalhe, corpo, bling_numero, bling_os_id, criado_em, terminado_em, erro, nota, ordens_servico(codigo, clientes(nome))";
  const admin = clienteAdmin();
  const [{ data: a }, { data: r }] = await Promise.all([
    admin.from("gravacoes_bling").select(sel).eq("acao", "criar").or("situacao.in.(enviando,incerta),conferencia.in.(divergente,nao_conferida)").order("id", { ascending: false }).limit(50),
    admin.from("gravacoes_bling").select(sel).eq("acao", "criar").not("conferencia", "is", null).order("id", { ascending: false }).limit(15),
  ]);
  type L = { id: number; ordem_id: string; situacao: string; conferencia: string | null; conferencia_detalhe: Divergencia[] | null; corpo: { numero?: string } | null;
    bling_numero: string | null; bling_os_id: number | null; criado_em: string; terminado_em: string | null; erro: string | null; nota: string | null;
    ordens_servico: { codigo: string; clientes: { nome: string } | null } | null };
  const agora = Date.now();
  const conv = (g: L): ItemConferir => ({
    id: g.id, ordemId: g.ordem_id, codigo: g.ordens_servico?.codigo ?? "?", cliente: g.ordens_servico?.clientes?.nome ?? "?",
    situacao: g.situacao, conferencia: g.conferencia, numeroTentado: g.corpo?.numero ?? null, blingNumero: g.bling_numero, blingOsId: g.bling_os_id,
    criadoEm: g.criado_em, erro: g.erro, nota: g.nota, divergencias: g.conferencia_detalhe ?? [],
    liberaEm: g.situacao === "enviando" || g.situacao === "incerta" ? prontaParaConferir(g) : null,
    cedo: (g.situacao === "enviando" || g.situacao === "incerta") && prontaParaConferir(g) > agora,
    podeReconferir: agora - new Date(g.criado_em).getTime() <= PRAZO_RECONFERIR_MS,
  });
  return { atencao: ((a ?? []) as unknown as L[]).map(conv), recentes: ((r ?? []) as unknown as L[]).map(conv) };
}

async function gravacaoPorId(id: number): Promise<LinhaGravacao & { conferencia: string | null }> {
  const { data } = await clienteAdmin().from("gravacoes_bling")
    .select("id, ordem_id, situacao, corpo, criado_por, criado_em, terminado_em, teste, bling_os_id, conferencia").eq("id", id).eq("acao", "criar").maybeSingle();
  if (!data) throw new ErroBling("NAO_ENCONTRADO", "Gravação não encontrada.");
  return data as LinhaGravacao & { conferencia: string | null };
}

/** Gestor: "Conferi no Bling, é a OS nº X". Só liga se a OS tiver o código ATD desta entrada. */
export async function ligarAOsDoBling(idGravacao: number, numero: string, usuarioId: string): Promise<string> {
  const g = await gravacaoPorId(idGravacao);
  if (g.situacao !== "enviando" && g.situacao !== "incerta") throw new ErroBling("RESOLVIDA", "Esta tentativa já foi resolvida.");
  const l = await lerLinha(g.ordem_id);
  const achou = await procurarOsDaTentativa(numero, l.codigo);
  if (achou.tipo !== "achada") {
    throw new ErroBling("NAO_E", achou.tipo === "outra"
      ? `A OS nº ${numero} do Bling não tem o código ${l.codigo} nas observações internas: não é desta entrada. Nada foi ligado.`
      : `Não achei a OS nº ${numero} no Bling. Nada foi ligado.`);
  }
  const erro = await registrar(g.ordem_id, g.id, achou.os, Number(achou.os.id), g.criado_por, g.teste);
  if (erro) throw new ErroBling("LIGAR", erro.replace(/^.*GRAVACAO: /, ""));
  await clienteAdmin().from("gravacoes_bling").update({ nota: `Gestor conferiu no Bling: é a OS nº ${achou.os.numero}.` }).eq("id", g.id);
  const c = await anotarConferencia(g.id, g.corpo, achou.os, usuarioId);
  return `Ligada à OS nº ${achou.os.numero} do Bling (conferência: ${c.conferencia === "confirmada" ? "tudo igual" : c.conferencia === "divergente" ? `${c.divergencias.length} diferença(s)` : "não relida"}).`;
}

/** Gestor: "Conferir no Bling agora" / "Não foi criada, liberar". O sistema procura antes de liberar. */
export async function conferirTentativa(idGravacao: number, usuarioId: string, pedidoLiberar: boolean): Promise<string> {
  const g = await gravacaoPorId(idGravacao);
  if (g.situacao !== "enviando" && g.situacao !== "incerta") throw new ErroBling("RESOLVIDA", "Esta tentativa já foi resolvida.");
  if (prontaParaConferir(g) > Date.now()) {
    throw new ErroBling("CEDO", `Ainda é cedo: o Bling pode estar terminando de gravar. Confira a partir das ${horaManaus(prontaParaConferir(g))}.`);
  }
  const r = await resolverTentativasPendentes(g.ordem_id, usuarioId, pedidoLiberar ? "Gestor pediu liberar (não foi criada)" : "Gestor pediu conferir");
  if (r.problemas.length) throw new ErroBling("CONFERIR", r.problemas.join(" "));
  if (r.achadas) return "A OS EXISTE no Bling com o código desta entrada: foi ligada ao sistema (não liberei nova gravação).";
  if (r.liberadas) return "Conferido no Bling: a OS não foi criada. Nova gravação liberada.";
  return "Nada a resolver agora.";
}

/** Gestor: "Conferi no Bling, está certo" (aceita a divergência ou a falta de releitura). */
export async function aceitarConferencia(idGravacao: number, usuarioId: string): Promise<void> {
  const g = await gravacaoPorId(idGravacao);
  if (g.situacao !== "ok") throw new ErroBling("SITUACAO", "Só gravações concluídas podem ser aceitas.");
  const { error } = await clienteAdmin().from("gravacoes_bling")
    .update({ conferencia: "aceita", conferida_por: usuarioId, conferida_em: new Date().toISOString(), nota: "Gestor conferiu no Bling e aceitou." }).eq("id", idGravacao);
  if (error) throw new ErroBling("BANCO", "Não consegui anotar.");
}

/** Reler a OS e comparar de novo (vale logo depois de gravar: depois a OS muda pelo trabalho normal). */
export async function reconferirGravacao(idGravacao: number, usuarioId: string): Promise<string> {
  const g = await gravacaoPorId(idGravacao);
  if (g.situacao !== "ok" || !g.bling_os_id) throw new ErroBling("SITUACAO", "Esta gravação não tem OS no Bling para conferir.");
  if (Date.now() - new Date(g.criado_em).getTime() > PRAZO_RECONFERIR_MS) {
    throw new ErroBling("TARDE", "Passou de 2 horas da gravação: a OS já mudou pelo trabalho normal (orçamento, robôs). Confira no Bling e use \"Conferi, está certo\".");
  }
  const os = await lerOsCompleta(Number(g.bling_os_id));
  const c = await anotarConferencia(g.id, g.corpo, os, usuarioId);
  return c.conferencia === "confirmada" ? "Conferido de novo: tudo igual ao enviado." : `Conferido de novo: ${c.divergencias.length} diferença(s).`;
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
