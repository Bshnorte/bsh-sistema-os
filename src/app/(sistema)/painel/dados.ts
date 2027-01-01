import "server-only";
import { unstable_cache } from "next/cache";
import { clienteAdmin } from "@/lib/supabase/admin";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { SITUACOES_FINAIS } from "@/lib/bling-situacoes";
import { ehGarantiaFabrica } from "@/lib/os-para-bling";
import { nomesDosClientes } from "@/lib/nomes-clientes";
import { coresDasOs } from "@/lib/revisao-ia-servidor";
import { soDigitos } from "@/lib/formatos";
import { semPrefixoOs } from "@/lib/busca-painel";
import { lerMarca, primeiraLinha } from "@/lib/padronizacao";
import { grupoDaMaquina, hojeManaus } from "@/lib/atendimento";
import {
  alocarPagamentos, cartoesValidos, chanceDeFechar, decisaoDaOs, desdeQuando, diasNaSituacao, faixaDe, lerEstadia,
  lerLimites, LIMITES_INICIAIS, ESTADIA_INICIAL, metricaDoMes, montarBaseChance, proximaAcao, semAcento,
  situacaoDoPainel, valorDaOs, ehManutencaoInviavel, taxaAnalise, taxaAReceber, SITUACAO_INVIAVEL, type BaseChance, type Chance, type Estadia, type Faixa, type GrupoOp, type Limites,
  type MetricaMes, type Mudanca,
} from "@/lib/painel";
import type { ContatoAtual } from "@/lib/painel-filtros";
import { prontaParaSair, type ProntaParaSair, type Saldo } from "@/lib/retirada";

export type OsPainel = {
  bling_id: number;
  numero: string;
  data: string | null;
  cliente_id: string | null;
  cliente: string;
  pessoa: "fisica" | "juridica" | null;
  maquina: string;
  marca: string;
  situacao: string;
  chave: string;
  grupo: GrupoOp;
  selo: string;
  dias: number | null;
  uteis: boolean;
  estimado: boolean;
  inicioRegistro: string | null;
  faixa: Faixa;
  valor: number | null;
  total: number | null;
  pago: number;
  falta: number | null;
  conferirPagamento: boolean;
  grupoPagamento: string[];
  chance: Chance | null;
  vendedor: number | null;
  acao: string;
  /** Documentos que existem para a OS (orçamento sempre). */
  docs: { obs: boolean; tecnico: boolean; nf: boolean; ia?: "verde" | "amarelo" | "vermelho" | null; sacola?: { n: number | null } };
  /** Celular do cadastro do cliente, só dígitos ("" = sem). Para conferir a identidade e buscar. */
  telefone: string;
  /** Nome do contato no Bling, só quando a OS não está ligada a um cliente da base nova. */
  clienteBling?: string;
  /** Texto livre usado pela busca (observações internas). */
  textoBusca: string;
  /** Data prevista do Bling = data combinada com o cliente (aaaa-mm-dd). */
  dataPrevista: string | null;
  /** Recusadas: taxa de análise que ainda se recebe. Nas outras, null. */
  taxaReceber: number | null;
  /** Último contato com o cliente; a tela preenche. */
  contato?: ContatoAtual | null;
  /** Prateleira da máquina (cópia do Bling); vazio = sem local. A página preenche, só nas abertas. */
  local?: string;
  /** Só nas OS que podem sair da loja (Serviço concluído e Remontado sem conserto no Bling). O saldo a página preenche. */
  retirar?: { pronta: ProntaParaSair; garantia: boolean; /** Contato no Bling. */ contato: number; saldo?: Saldo };
};
export type Vendedor = { codigo: number; nome: string; usuario_id: string | null };
export type ResumoMes = { metrica: MetricaMes; aprovacao: number | null; ticket: number | null; hoje: number };
export type DadosPainel = {
  lista: OsPainel[];
  limites: Limites;
  estadia: Estadia;
  vendedores: Map<number, Vendedor>;
  mes: ResumoMes;
  /** Faltou a migração do pedaço 2: usa os valores iniciais e não grava nomes. */
  semParametros: boolean;
};

type Linha = {
  bling_id: number; numero: string; data: string | null; data_conclusao: string | null; situacao_nome: string | null;
  equipamento: string | null; total: number | string | null; cliente_id: string | null; contato_bling_id?: number | null; vendedor: number | string | null; data_prevista: string | null;
  observacoes_internas: string | null; observacoes_servico: string | null; categoria?: number | string | null; totalServicos?: number | string | null;
};
type Resposta<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** `juntas`: páginas de mil pedidas ao mesmo tempo, para leitura grande não ficar em fila. */
async function lerTudo<T>(ler: (de: number, ate: number) => Resposta<T>, juntas = 1): Promise<T[]> {
  const todas: T[] = [];
  for (let de = 0; ; de += 1000 * juntas) {
    const paginas = await Promise.all(Array.from({ length: juntas }, (_, i) => ler(de + i * 1000, de + i * 1000 + 999)));
    for (const { data, error } of paginas) {
      if (error) throw new Error(`Não consegui ler as OS do painel: ${error.message}`);
      todas.push(...(data ?? []));
      if (!data || data.length < 1000) return todas;
    }
  }
}

async function emLotes<T>(ids: (number | string)[], ler: (lote: never[]) => Resposta<T>): Promise<T[] | null> {
  const lotes: never[][] = [];
  for (let i = 0; i < ids.length; i += 200) lotes.push(ids.slice(i, i + 200) as never[]);
  const r = await Promise.all(lotes.map((l) => ler(l)));
  return r.some((x) => x.error) ? null : r.flatMap((x) => x.data ?? []);
}

/** OS com sacola, ou com peças que já foram da sacola para a oficina (`n` vazio). Sem conseguir ler, o ícone só não aparece. */
async function lerSacolas(ids: number[]): Promise<Map<number, { n: number | null }>> {
  const admin = clienteAdmin();
  const l = await emLotes<{ bling_id: number; oficina_os: { sacola: number | null } | null; oficina_pecas: { chave: string }[] }>(ids, (lote) =>
    admin.from("os_bling").select("bling_id, oficina_os(sacola), oficina_pecas(chave)").in("bling_id", lote)
      .eq("oficina_pecas.situacao", "ok").limit(1, { referencedTable: "oficina_pecas" }) as unknown as Resposta<{ bling_id: number; oficina_os: { sacola: number | null } | null; oficina_pecas: { chave: string }[] }>,
  );
  return new Map((l ?? []).filter((o) => o.oficina_os?.sacola != null || o.oficina_pecas.length).map((o) => [Number(o.bling_id), { n: o.oficina_os?.sacola ?? null }]));
}

/** Nome e telefone do contato do Bling das OS sem cliente ligado (o servidor é quem lê). Sem conseguir ler, ficam como antes. */
async function contatosSemCadastro(os: Linha[]): Promise<Map<number, { nome: string; telefone: string }>> {
  const ids = [...new Set(os.filter((o) => !o.cliente_id && Number(o.contato_bling_id) > 0).map((o) => Number(o.contato_bling_id)))];
  const l = ids.length ? await emLotes<{ bling_id: number; nome: string; celular: string | null; telefone: string | null }>(ids, (lote) =>
    clienteAdmin().from("contatos_bling").select("bling_id, nome, celular, telefone").in("bling_id", lote)) : [];
  return new Map((l ?? []).map((c) => [Number(c.bling_id), { nome: c.nome.trim(), telefone: soDigitos(c.celular || c.telefone) }]));
}

/** "2026-12-28" ou null (o Bling manda "0000-00-00" quando não há data). */
const dia = (d: string | null | undefined) => (d && !d.startsWith("0000") ? d.slice(0, 10) : null);
const grupoTexto = (equipamento: string | null) => grupoDaMaquina(primeiraLinha(equipamento)) ?? "outros";

/**
 * Histórico dos últimos 24 meses (sem itens): OS por dia de entrada (ritmo do mês) e a
 * base da chance de fechar. Guardado por 10 minutos: é pesado e muda devagar.
 */
const lerHistorico = unstable_cache(
  async (desde: string): Promise<{ porDia: [string, number][]; base: BaseChance; mes: { situacao: string | null; total: number | null; data: string }[] }> => {
    const admin = clienteAdmin();
    const linhas = await lerTudo<{ data: string | null; situacao_nome: string | null; total: number | string | null; equipamento: string | null; cliente_id: string | null }>(
      (de, ate) =>
        admin.from("os_bling").select("data, situacao_nome, total, equipamento, cliente_id").gte("data", desde).order("bling_id").range(de, ate),
      3,
    );
    const porDia = new Map<string, number>();
    for (const l of linhas) if (l.data) porDia.set(l.data.slice(0, 10), (porDia.get(l.data.slice(0, 10)) ?? 0) + 1);
    const base = montarBaseChance(linhas.map((l) => ({ situacao: l.situacao_nome, valor: valorDaOs(l.total), grupo: grupoTexto(l.equipamento), cliente: l.cliente_id })));
    const inicioMes = `${hojeManaus().slice(0, 7)}-01`;
    const mes = linhas
      .filter((l) => l.data && l.data >= inicioMes)
      .map((l) => ({ situacao: l.situacao_nome, total: valorDaOs(l.total), data: l.data!.slice(0, 10) }));
    return { porDia: [...porDia], base, mes };
  },
  ["painel-historico-v1"],
  { revalidate: 600 },
);

/** Máximo de OS encerradas trazidas de uma vez (as mais recentes pela data de entrada). */
export const MAX_ENCERRADAS = 500;
export type SituacaoEncerrada = { id: number; nome: string; qtd: number };

/** Situações encerradas (Finalizada, sem conserto, Sucata...) com a quantidade de OS de cada uma. Guardado por 10 min. */
export const contarEncerradas = unstable_cache(async (): Promise<SituacaoEncerrada[]> => {
  const admin = clienteAdmin();
  const r = await Promise.all(
    SITUACOES_FINAIS.map(async (id) => {
      const { data, count, error } = await admin.from("os_bling").select("situacao_nome", { count: "exact" }).eq("situacao_id", id).limit(1);
      if (error || !count || !data?.[0]?.situacao_nome) return null;
      return { id, nome: String(data[0].situacao_nome), qtd: count };
    }),
  );
  return r.filter((x): x is SituacaoEncerrada => x != null);
}, ["painel-encerradas-v1"], { revalidate: 600 });

/**
 * OS encerradas das situações marcadas (só quando o usuário marca alguma): as mais recentes
 * pela data de entrada, dentro do período se houver. Sem prazo, pagamento nem chance.
 */
export async function carregarEncerradas(ids: number[], periodo: { de: string; ate: string } | null): Promise<OsPainel[]> {
  if (!ids.length) return [];
  let q = clienteAdmin()
    .from("os_bling")
    .select(COLUNAS_ENCERRADAS)
    .in("situacao_id", ids);
  if (periodo) q = q.gte("data", periodo.de).lte("data", `${periodo.ate}T23:59:59`);
  const { data, error } = await q.order("data", { ascending: false }).limit(MAX_ENCERRADAS);
  if (error) throw new Error(`Não consegui ler as OS encerradas: ${error.message}`);
  return montarEncerradas((data ?? []) as unknown as Linha[]);
}

/** Quantas OS cada caminho da busca traz, no máximo. */
const MAX_BUSCA = 100;
/**
 * Busca nas OS já entregues ou encerradas, só quando alguém pede (gestor, 01/01/2027): número da OS, cliente
 * (nome ou telefone, pela mesma busca de clientes do Atendimento), contato do Bling sem cadastro e máquina.
 * Só leitura; quem decide o que aparece, e em que ordem, é a nota da busca na tela.
 */
export async function buscarEncerradas(texto: string): Promise<OsPainel[]> {
  const q = semPrefixoOs(texto).slice(0, 80), palavras = semAcento(q).split(/[^A-Za-z0-9]+/).filter(Boolean), digitos = soDigitos(q);
  if (palavras.join("").length < 3) return [];
  const admin = clienteAdmin(), sessao = await clienteDaSessao();
  const soNumero = /^[\d\s().+\-/]+$/.test(q);
  const base = () => admin.from("os_bling").select(COLUNAS_ENCERRADAS).in("situacao_id", SITUACOES_FINAIS).order("data", { ascending: false }).limit(MAX_BUSCA);
  const fim = digitos.slice(-8), contatos = admin.from("contatos_bling").select("bling_id").limit(30);
  const [clientes, semCadastro] = await Promise.all([
    sessao.rpc("buscar_clientes", { p_termo: q }),
    soNumero ? (fim.length === 8 ? contatos.or(`celular.ilike.*${fim.slice(0, 4)}*${fim.slice(4)},telefone.ilike.*${fim.slice(0, 4)}*${fim.slice(4)}`) : null)
      : palavras.reduce((c, p) => c.ilike("nome", `%${p}%`), contatos),
  ]);
  if (clientes.error) throw new Error(`Não consegui procurar os clientes: ${clientes.error.message}`);
  if (semCadastro?.error) throw new Error(`Não consegui procurar os contatos: ${semCadastro.error.message}`);
  const ids = ((clientes.data ?? []) as { id: string }[]).map((c) => c.id), idsBling = (semCadastro?.data ?? []).map((c) => Number(c.bling_id));
  const partes = await Promise.all([
    soNumero && digitos.length <= 6 ? base().ilike("numero", `%${digitos}%`) : null,
    ids.length ? base().in("cliente_id", ids) : null,
    idsBling.length ? base().is("cliente_id", null).in("contato_bling_id", idsBling) : null,
    // "GBH 2-24", "gbh224" e "GBH 2 24" são a mesma máquina: qualquer coisa cabe entre letras e números.
    soNumero ? null : base().ilike("equipamento", `%${palavras.flatMap((p) => p.match(/[A-Za-z]+|\d/g) ?? []).join("%")}%`),
  ]);
  const os = new Map<number, Linha>();
  for (const r of partes) {
    if (r?.error) throw new Error(`Não consegui procurar nas encerradas: ${r.error.message}`);
    for (const o of (r?.data ?? []) as unknown as Linha[]) os.set(o.bling_id, o);
  }
  return montarEncerradas([...os.values()].sort((a, b) => (b.data ?? "").localeCompare(a.data ?? "")));
}

const COLUNAS_ENCERRADAS = "bling_id, numero, data, data_prevista, situacao_nome, equipamento, total, cliente_id, contato_bling_id, observacoes_internas, observacoes_servico, vendedor:bruto->vendedor->id";
/** Linhas do banco → OS encerradas do Painel. */
async function montarEncerradas(os: Linha[]): Promise<OsPainel[]> {
  const admin = clienteAdmin(), sessao = await clienteDaSessao();
  const blingIds = os.map((o) => o.bling_id);
  const clientesIds = [...new Set(os.map((o) => o.cliente_id).filter((x): x is string => Boolean(x)))];
  const [padroes, clientes, sacolas, semCadastro] = await Promise.all([
    emLotes<{ os_bling_id: number; funcao: string; modelo: string; tensao: string | null; marca: string | null }>(blingIds, (lote) =>
      admin.from("os_bling_padrao").select("os_bling_id, funcao, modelo, tensao, marca").in("os_bling_id", lote),
    ),
    emLotes<{ id: string; nome: string; tipo_pessoa: string; celular: string | null }>(clientesIds, (lote) => sessao.from("clientes").select("id, nome, tipo_pessoa, celular").in("id", lote)),
    lerSacolas(blingIds),
    contatosSemCadastro(os),
  ]);
  const padrao = new Map((padroes ?? []).map((x) => [Number(x.os_bling_id), x]));
  const cliente = new Map((clientes ?? []).map((c) => [c.id, c]));
  return os.map((o) => {
    const pd = padrao.get(o.bling_id);
    const maquina = pd ? [pd.funcao, pd.modelo, pd.tensao].filter(Boolean).join(" ") : primeiraLinha(o.equipamento);
    const cli = o.cliente_id ? cliente.get(o.cliente_id) : undefined;
    const contato = o.cliente_id ? undefined : semCadastro.get(Number(o.contato_bling_id));
    const vend = o.vendedor == null || o.vendedor === "" || Number(o.vendedor) === 0 ? null : Number(o.vendedor);
    return {
      bling_id: o.bling_id,
      numero: o.numero,
      data: o.data,
      cliente_id: o.cliente_id,
      cliente: cli?.nome || "Cliente não ligado",
      pessoa: cli?.tipo_pessoa === "juridica" ? "juridica" : cli?.tipo_pessoa === "fisica" ? "fisica" : null,
      maquina: maquina || "—",
      marca: pd?.marca || lerMarca(o.equipamento ?? "") || "",
      situacao: o.situacao_nome ?? "—",
      chave: "encerrada",
      grupo: "encerradas",
      selo: "s-final",
      dias: null,
      uteis: false,
      estimado: false,
      inicioRegistro: null,
      faixa: "sem",
      valor: valorDaOs(o.total),
      total: o.total == null ? null : Number(o.total),
      pago: 0,
      falta: null,
      conferirPagamento: false,
      grupoPagamento: [],
      chance: null,
      vendedor: Number.isFinite(vend) ? vend : null,
      acao: "Encerrada",
      docs: { obs: Boolean(o.observacoes_internas?.trim()), tecnico: Boolean(o.observacoes_servico?.trim()), nf: false, sacola: sacolas.get(o.bling_id) },
      telefone: soDigitos(cli?.celular ?? contato?.telefone),
      clienteBling: contato?.nome || undefined,
      textoBusca: semAcento(`${o.observacoes_internas ?? ""}`).toLowerCase(),
      dataPrevista: dia(o.data_prevista),
      taxaReceber: null,
    } satisfies OsPainel;
  });
}

/** OS abertas (não finalizadas) com tempo, faixa, falta receber, chance e próxima ação. */
/** `rotina`: chamada pela rotina do banco, sem ninguém logado; a leitura é a do servidor. */
export async function carregarPainel(rotina = false): Promise<DadosPainel> {
  const admin = clienteAdmin();
  const sessao = rotina ? admin : await clienteDaSessao();
  const hoje = hojeManaus();

  const [{ data: params, error: eParams }, { data: vends, error: eVends }, todasAbertas] = await Promise.all([
    admin.from("parametros_loja").select("chave, valor"),
    admin.from("vendedores_bling").select("codigo, nome, usuario_id"),
    lerTudo<Linha>((de, ate) =>
      admin
        .from("os_bling")
        .select("bling_id, numero, data, data_conclusao, data_prevista, situacao_nome, equipamento, total, cliente_id, contato_bling_id, observacoes_internas, observacoes_servico, vendedor:bruto->vendedor->id, categoria:bruto->categoria->id, totalServicos:bruto->totalServicos")
        .not("situacao_id", "in", `(${SITUACOES_FINAIS.join(",")})`)
        .order("bling_id")
        .range(de, ate) as unknown as Resposta<Linha>,
    ),
  ]);
  const semParametros = Boolean(eParams || eVends);
  const p = new Map((params ?? []).map((x) => [x.chave as string, x.valor as unknown]));
  const limites = semParametros ? LIMITES_INICIAIS : lerLimites(p.get("painel_limites"));
  const estadia = semParametros ? ESTADIA_INICIAL : lerEstadia(p.get("estadia"));
  const feriados = new Set(Array.isArray(p.get("feriados")) ? (p.get("feriados") as string[]).map(String) : []);
  const fora = new Set(
    (Array.isArray(p.get("situacoes_fora_painel")) ? (p.get("situacoes_fora_painel") as string[]) : []).map((s) => semAcento(String(s)).toLowerCase().trim()),
  );
  const vendedores = new Map<number, Vendedor>(
    (vends ?? []).map((v) => [Number(v.codigo), { codigo: Number(v.codigo), nome: v.nome, usuario_id: v.usuario_id }]),
  );

  const os = todasAbertas.filter((o) => !fora.has(semAcento(String(o.situacao_nome ?? "")).toLowerCase().trim()));
  const ids = os.map((o) => o.bling_id);

  const desde = `${Number(hoje.slice(0, 4)) - 2}${hoje.slice(4, 7)}-01`;
  // Cliente: nome e PF/PJ, com o login de quem está vendo (RLS dos clientes).
  // A rotina não tem login e o servidor pode não ler `clientes`: aí o nome vem de nomesDosClientes().
  const clientesIds = rotina ? [] : [...new Set(os.map((o) => o.cliente_id).filter((x): x is string => Boolean(x)))];
  // Pagamentos (Observações internas). OS citadas que não estão abertas entram no rateio pelo valor.
  const abertas = new Set(os.map((o) => o.numero));
  const citadas = [...new Set(os.flatMap((o) => [...String(o.observacoes_internas ?? "").matchAll(/\bOS\s*[-:.#nº°]*\s*(\d{4,6})\b/gi)].map((m) => m[1])))].filter((n) => !abertas.has(n));
  const [hist, historico, padroes, ordens, coresIa, sacolas, nomeNaRotina, clientes, fora2, semCadastro] = await Promise.all([
    // Histórico de situações (pedaço 1). Sem ele, tudo vira "estimado".
    emLotes<{ bling_id: number } & Mudanca>(ids, (lote) =>
      admin.from("os_bling_situacoes").select("bling_id, situacao_nome, visto_em, origem").in("bling_id", lote).order("visto_em"),
    ),
    lerHistorico(desde),
    emLotes<{ os_bling_id: number; funcao: string; modelo: string; tensao: string | null; marca: string | null }>(ids, (lote) =>
      admin.from("os_bling_padrao").select("os_bling_id, funcao, modelo, tensao, marca").in("os_bling_id", lote),
    ),
    // OS abertas pelo sistema novo já ligadas ao Bling: têm NF e garantia.
    emLotes<{ bling_os_id: number }>(ids, (lote) => sessao.from("ordens_servico").select("bling_os_id").in("bling_os_id", lote)),
    // Cor da última revisão da IA (botão 🤖). Sem a tabela (SQL não aplicado), fica sem cor.
    coresDasOs(ids).catch(() => new Map<number, "verde" | "amarelo" | "vermelho">()),
    lerSacolas(ids),
    rotina ? nomesDosClientes(admin, os) : null,
    emLotes<{ id: string; nome: string; tipo_pessoa: string; celular: string | null }>(clientesIds, (lote) => sessao.from("clientes").select("id, nome, tipo_pessoa, celular").in("id", lote)),
    emLotes<{ numero: string; total: number | string | null }>(citadas, (lote) => admin.from("os_bling").select("numero, total").in("numero", lote)),
    rotina ? new Map<number, { nome: string; telefone: string }>() : contatosSemCadastro(os),
  ]);
  const porOs = new Map<number, Mudanca[]>();
  for (const h of hist ?? []) {
    const l = porOs.get(Number(h.bling_id)) ?? [];
    l.push(h);
    porOs.set(Number(h.bling_id), l);
  }
  const padrao = new Map((padroes ?? []).map((x) => [Number(x.os_bling_id), x]));
  const comNf = new Set((ordens ?? []).map((x) => Number(x.bling_os_id)));

  const cliente = new Map((clientes ?? []).map((c) => [c.id, c]));

  const pagamentos = alocarPagamentos(
    os.map((o) => ({ numero: o.numero, valor: valorDaOs(o.total), obs: o.observacoes_internas })),
    new Map((fora2 ?? []).map((f) => [f.numero, valorDaOs(f.total) ?? 0])),
  );

  const lista: OsPainel[] = os.map((o) => {
    // Manutenção inviável (gestor, 18/12/2026): sem manutenção, valor a arrecadar R$ 0; só a taxa de análise a receber
    // (zera quando o cliente autoriza o descarte: a OS vai para Sucata e sai do Painel). Fica fora das somas de negociação.
    const inviavel = ehManutencaoInviavel(o.observacoes_internas) && ["negociacao", "recusadas"].includes(situacaoDoPainel(o.situacao_nome).grupo);
    const sit = inviavel ? SITUACAO_INVIAVEL : situacaoDoPainel(o.situacao_nome);
    const limite = sit.limite ? limites[sit.limite] : null;
    const quando = desdeQuando(o, porOs.get(o.bling_id) ?? []);
    const dias = diasNaSituacao(quando.desde, limite, hoje, feriados);
    const pd = padrao.get(o.bling_id);
    const texto = primeiraLinha(o.equipamento);
    const maquina = pd ? [pd.funcao, pd.modelo, pd.tensao].filter(Boolean).join(" ") : texto;
    const vend = o.vendedor == null || o.vendedor === "" || Number(o.vendedor) === 0 ? null : Number(o.vendedor);
    const valor = inviavel ? taxaAnalise(o.totalServicos) : valorDaOs(o.total);
    const pg = inviavel ? undefined : pagamentos.get(o.numero);
    const cli = o.cliente_id ? cliente.get(o.cliente_id) : undefined;
    const contato = o.cliente_id ? undefined : semCadastro.get(Number(o.contato_bling_id));
    const garantia = ehGarantiaFabrica({ categoria: o.categoria, obsInternas: o.observacoes_internas });
    const pronta = prontaParaSair(o.situacao_nome);
    return {
      bling_id: o.bling_id,
      numero: o.numero,
      data: o.data,
      cliente_id: o.cliente_id,
      cliente: nomeNaRotina?.(o) || cli?.nome || "Cliente não ligado",
      pessoa: cli?.tipo_pessoa === "juridica" ? "juridica" : cli?.tipo_pessoa === "fisica" ? "fisica" : null,
      maquina: maquina || "—",
      marca: pd?.marca || lerMarca(o.equipamento ?? "") || "",
      situacao: inviavel ? sit.rotulo : o.situacao_nome ?? "—",
      chave: sit.chave,
      grupo: sit.grupo,
      selo: sit.selo,
      dias,
      uteis: Boolean(limite?.uteis),
      estimado: quando.estimado,
      inicioRegistro: quando.inicioRegistro,
      faixa: faixaDe(dias, limite),
      valor,
      total: o.total == null ? null : Number(o.total),
      pago: pg?.pago ?? 0,
      falta: pg?.falta ?? valor,
      conferirPagamento: garantia ? false : pg?.conferir ?? false,
      grupoPagamento: pg?.grupo ?? [],
      chance: !garantia && sit.grupo === "negociacao" ? chanceDeFechar(historico.base, { valor, grupo: grupoTexto(o.equipamento), cliente: o.cliente_id }) : null,
      vendedor: Number.isFinite(vend) ? vend : null,
      acao: proximaAcao(sit.chave, dias, limite, estadia),
      docs: { obs: Boolean(o.observacoes_internas?.trim()), tecnico: Boolean(o.observacoes_servico?.trim()), nf: comNf.has(o.bling_id), ia: coresIa.get(o.bling_id) ?? null, sacola: sacolas.get(o.bling_id) },
      telefone: soDigitos(cli?.celular ?? contato?.telefone),
      clienteBling: contato?.nome || undefined,
      textoBusca: semAcento(`${o.observacoes_internas ?? ""}`).toLowerCase(),
      dataPrevista: dia(o.data_prevista),
      taxaReceber: sit.grupo === "recusadas" ? taxaAReceber(o.totalServicos, o.observacoes_internas, pagamentos.get(o.numero)?.pago ?? 0) : null,
      retirar: pronta ? { pronta, garantia, contato: Number(o.contato_bling_id) || 0 } : undefined,
    };
  });

  // Ritmo de entrada, aprovação e ticket do mês.
  const metrica = metricaDoMes(new Map(historico.porDia), hoje, feriados);
  const decididas = historico.mes.map((m) => ({ ...m, d: decisaoDaOs(m.situacao) })).filter((m) => m.d && m.total != null);
  const aprovadas = decididas.filter((m) => m.d === "aprovada");
  const mes: ResumoMes = {
    metrica,
    aprovacao: decididas.length ? aprovadas.length / decididas.length : null,
    ticket: aprovadas.length ? aprovadas.reduce((s, m) => s + (m.total ?? 0), 0) / aprovadas.length : null,
    hoje: historico.porDia.find(([d]) => d === hoje)?.[1] ?? 0,
  };

  return { lista, limites, estadia, vendedores, mes, semParametros };
}

/** Os 2 cartões escolhidos pelo usuário e as visões salvas dele. */
export async function preferenciasDoUsuario(usuarioId: string): Promise<{ cartoes: string[]; visoes: { id: string; nome: string; filtros: string }[] }> {
  const sessao = await clienteDaSessao();
  const [{ data: pref }, { data: visoes }] = await Promise.all([
    sessao.from("painel_preferencias").select("cartoes").eq("usuario_id", usuarioId).maybeSingle(),
    sessao.from("painel_visoes").select("id, nome, filtros").order("nome"),
  ]);
  return { cartoes: cartoesValidos(pref?.cartoes), visoes: visoes ?? [] };
}

/** Usuários do sistema, para o gestor ligar cada código de vendedor a uma pessoa. */
export async function usuariosDoSistema(): Promise<{ id: string; nome: string }[]> {
  const sessao = await clienteDaSessao();
  const { data } = await sessao.from("usuarios").select("id, nome, ativo").order("nome");
  return (data ?? []).filter((u) => u.ativo).map((u) => ({ id: u.id, nome: u.nome }));
}

/** Chance de fechar de uma OS só (Resumo da OS), pela mesma base guardada do painel. */
export async function chanceDaOs(o: { valor: number | null; equipamento: string | null; cliente: string | null }): Promise<Chance | null> {
  const hoje = hojeManaus();
  const historico = await lerHistorico(`${Number(hoje.slice(0, 4)) - 2}${hoje.slice(4, 7)}-01`);
  return chanceDeFechar(historico.base, { valor: o.valor, grupo: grupoTexto(o.equipamento), cliente: o.cliente });
}
