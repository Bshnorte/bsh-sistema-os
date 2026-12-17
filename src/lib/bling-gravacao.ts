import "server-only";
import { blingEscrever, blingGet, clienteAdmin, ErroBling } from "@/lib/bling";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { hojeManaus, type Acessorio } from "@/lib/atendimento";
import { paraLinha, normalizar } from "@/lib/bling-leitura";
import {
  CATEGORIA_GARANTIA, CONTATO_NOVO, ehClienteTeste, faltasParaBling, LIMITE_OS_TESTE, montarCorpoOs, proximoDoRodizio, proximoNumeroLivre,
  RODIZIO_VENDEDORES, VENDEDORES_BLING, type CorpoOsBling, type EntradaParaBling,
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

export type Previa = {
  os: OsParaGravar;
  vendedorId: number;
  /** De onde veio o vendedor: escolhido no Atendimento, aqui na prévia ou rodízio. */
  vendedorOrigem: "atendimento" | "previa" | "rodizio";
  contato: PlanoContato | null;
  faltas: string[];
  bloqueio: string | null;
  corpo: CorpoOsBling | null;
  /** Campos em português, na ordem da tela do Bling. */
  campos: [string, string][];
};

/** Prévia do que vai ao Bling. Nada é gravado aqui (só leituras no Bling). */
export async function previaGravacao(ordemId: string, vendedor?: unknown, contatoEscolha?: string): Promise<Previa> {
  const l = await lerLinha(ordemId);
  let vendedorId = vendedorValido(vendedor);
  let vendedorOrigem: Previa["vendedorOrigem"] = "previa";
  if (!vendedorId && vendedorValido(l.vendedor_bling_id)) { vendedorId = Number(l.vendedor_bling_id); vendedorOrigem = "atendimento"; }
  if (!vendedorId) { vendedorId = proximoDoRodizio(await ultimoDoRodizio()); vendedorOrigem = "rodizio"; }

  let bloqueio: string | null = null;
  if (l.situacao !== "aguardando_bling") bloqueio = "A OS ainda não foi aberta (está em rascunho ou desistiu na entrada).";
  else if (l.bling_os_id) bloqueio = `Esta OS já está no Bling (nº ${l.bling_numero}).`;
  else if (MODO_TESTE && !ehClienteTeste(l.clientes?.nome ?? "")) bloqueio = "Fase de teste: só o cliente TESTE BSH pode ser gravado no Bling.";

  const contato = bloqueio ? null : await planoContato(l, contatoEscolha);
  if (contato?.tipo === "escolher") bloqueio = "Achei no Bling cliente(s) parecido(s). Escolha abaixo se é um deles ou se é cliente novo.";
  const contatoId = !contato ? (l.clientes?.bling_contato_id ? Number(l.clientes.bling_contato_id) : null)
    : contato.tipo === "ligado" || contato.tipo === "achado" ? contato.id : contato.tipo === "novo" ? CONTATO_NOVO : null;

  const e = paraEntrada(l, vendedorId, contatoId, await nomesEquipamento());
  const faltas = faltasParaBling(e).filter((f) => !(contato?.tipo === "escolher" && f.includes("contato do Bling")));
  const corpo = faltas.length || contatoId === null ? null : montarCorpoOs(e);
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
  return { os: resumo(l), vendedorId, vendedorOrigem, contato, faltas, bloqueio, corpo, campos };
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

export type ResultadoGravacao = { ok: true; numero: string | null; blingId: number; situacao: string | null; aviso?: string } | { ok: false; erro: string };

/**
 * Grava a OS no Bling. O "Confirmar" da tela manda de volta o corpo que o gestor
 * viu; se a OS mudou desde a prévia, recusa (para gravar exatamente o que foi visto).
 */
export async function gravarNoBling(ordemId: string, usuarioId: string, corpoVisto: string, vendedor: unknown, contatoEscolha?: string): Promise<ResultadoGravacao> {
  const previa = await previaGravacao(ordemId, vendedor, contatoEscolha);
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
