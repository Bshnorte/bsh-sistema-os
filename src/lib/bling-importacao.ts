import "server-only";
import { blingGet, clienteAdmin, ErroBling, medidorBling } from "@/lib/bling";
import { paraLinha, type ContatoApi } from "@/lib/bling-leitura";

// Importação das OS do Bling para a base nova (gestor, 08/12/2026).
// SOMENTE LEITURA no Bling (só GET). Copia para os_bling com origem
// "importacao"; a chave é o ID da OS no Bling, então rodar de novo não duplica.
// 1º passo: teste com poucas OS e medição (tempo, chamadas, limite, espaço).

type Lista<T> = { data?: T[] };
export type OsLista = { id: number; numero?: string | number; data?: string; situacao?: { id?: number; nome?: string } };
type ItemApi = { produto?: { id?: number; nome?: string; codigo?: string }; quantidade?: number; horas?: number; valorUnitario?: number; valorTotal?: number };
type OsDetalhe = OsLista & {
  dataConclusao?: string;
  dataPrevista?: string;
  equipamento?: string;
  numeroSerieEquipamento?: string;
  descricaoProblema?: string;
  observacoesServico?: string;
  observacoes?: string;
  observacoesInternas?: string;
  total?: number;
  contato?: { id?: number };
  servicos?: ItemApi[];
  pecas?: ItemApi[];
};

/**
 * Pausa entre pedidos: ~1 por segundo. O limite do Bling (3/s) é dividido com o Make;
 * com 2,6/s o robô de boas-vindas tomava 429 depois de imprimir a etiqueta e a mensagem
 * não saía (OS 95056/95060, 18/12/2026). Agora sobram ~2/s para o Make.
 */
const PAUSA_MS = 1000;
export const pausa = () => new Promise((r) => setTimeout(r, PAUSA_MS));
const data = (s?: string | null) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) && !s.startsWith("0000") ? s.slice(0, 10) : null);
const item = (i: ItemApi) => ({
  nome: i.produto?.nome ?? "",
  codigo: i.produto?.codigo ?? "",
  quantidade: i.quantidade ?? i.horas ?? 1,
  valor: i.valorTotal ?? i.valorUnitario ?? null,
});
const POR_PAGINA = 100;

/**
 * Conta as OS do Bling sem baixar todas: acha a última página (dobrando e
 * depois dividindo ao meio) e soma. Devolve o total e quantos pedidos gastou.
 */
async function contarOsNoBling(): Promise<{ total: number; chamadas: number }> {
  const antes = medidorBling.chamadas;
  const tamanho = async (pagina: number) => {
    await pausa();
    const r = await blingGet<Lista<OsLista>>("/ordens/servico", { pagina, limite: POR_PAGINA });
    return (r.data ?? []).length;
  };
  let cheia = 0; // última página que veio cheia
  let p = 1;
  let n = await tamanho(p);
  while (n === POR_PAGINA && p < 4096) {
    cheia = p;
    p *= 2;
    n = await tamanho(p);
  }
  if (n > 0) return { total: (p - 1) * POR_PAGINA + n, chamadas: medidorBling.chamadas - antes };
  // Entre "cheia" (tem 100) e p (vazia): divide ao meio.
  let baixo = Math.max(cheia, 1);
  let alto = p;
  let ultimaQtd = cheia ? POR_PAGINA : 0;
  while (alto - baixo > 1) {
    const meio = Math.floor((baixo + alto) / 2);
    const q = await tamanho(meio);
    if (q === 0) alto = meio;
    else {
      baixo = meio;
      ultimaQtd = q;
      if (q < POR_PAGINA) break;
    }
  }
  if (cheia === 0 && baixo === 1) ultimaQtd = n;
  return { total: (baixo - 1) * POR_PAGINA + ultimaQtd, chamadas: medidorBling.chamadas - antes };
}

/** Lê o detalhe de uma OS do Bling e guarda em os_bling (origem "importacao"). */
export async function importarUmaOs(admin: ReturnType<typeof clienteAdmin>, o: OsLista): Promise<number | null> {
  const d = await lerDetalhe(o.id);
  return d ? guardarOs(admin, d, o) : null;
}
export const lerDetalhe = async (id: number): Promise<OsDetalhe | undefined> => (await blingGet<{ data?: OsDetalhe }>(`/ordens/servico/${id}`)).data;
/** Guarda o detalhe já lido. */
export async function guardarOs(admin: ReturnType<typeof clienteAdmin>, d: OsDetalhe, o: OsLista = d): Promise<number> {
  const contato = d.contato?.id ?? null;
  const agora = new Date().toISOString();
  const { error } = await admin.from("os_bling").upsert({
    bling_id: d.id,
    numero: String(d.numero ?? o.numero ?? d.id),
    contato_bling_id: contato,
    data: data(d.data),
    data_conclusao: data(d.dataConclusao),
    data_prevista: data(d.dataPrevista),
    situacao_id: d.situacao?.id ?? o.situacao?.id ?? null,
    situacao_nome: o.situacao?.nome ?? d.situacao?.nome ?? null,
    equipamento: d.equipamento || null,
    numero_serie: d.numeroSerieEquipamento || null,
    problema: d.descricaoProblema || null,
    observacoes_servico: d.observacoesServico || null,
    observacoes: d.observacoes || null,
    observacoes_internas: d.observacoesInternas || null,
    servicos: (d.servicos ?? []).map(item),
    pecas: (d.pecas ?? []).map(item),
    total: d.total ?? null,
    bruto: d,
    origem: "importacao",
    importado_em: agora,
    lido_em: agora,
  });
  if (error) throw new ErroBling("BANCO", "Não consegui guardar a OS do Bling.");
  return d.id;
}

/** Depois de gravar um grupo de OS: peças em linhas próprias e ligação ao cliente. */
export async function completarOs(admin: ReturnType<typeof clienteAdmin>, ids: number[]): Promise<number> {
  if (!ids.length) return 0;
  const { error: eItens } = await admin.rpc("gravar_itens_os_bling", { p_ids: ids });
  if (eItens) throw new ErroBling("BANCO", "Não consegui guardar as peças das OS (rode a migração dos itens).");
  const { data: n } = await admin.rpc("ligar_os_bling_clientes", { p_ids: ids });
  return Number(n ?? 0);
}

export type ResultadoImportacao = {
  id: string;
  importadas: number;
  ligadasCliente: number;
  chamadas: number;
  limites429: number;
  msTotal: number;
  msPorOs: number[];
  totalOsBling: number | null;
  chamadasContagem: number;
  bytesMedio: number | null;
  bytesTabela: number | null;
  erro: string | null;
};

/**
 * Importa as `quantidade` OS mais recentes do Bling (detalhe completo) e mede.
 * Liga cada OS ao cliente pelo ID do contato no Bling e, se o cliente já existe
 * na base nova, pelo ID interno.
 */
export async function importarOsDoBling(quantidade: number, usuarioId: string): Promise<ResultadoImportacao> {
  const admin = clienteAdmin();
  const qtd = Math.max(1, Math.min(quantidade, 20));
  const { data: rodada, error: e0 } = await admin.from("importacoes_bling").insert({ pedidas: qtd, criado_por: usuarioId }).select("id").single();
  if (e0 || !rodada) throw new ErroBling("BANCO", "Não consegui registrar a importação (rode a migração da importação).");

  medidorBling.chamadas = 0;
  medidorBling.limites429 = 0;
  const inicio = Date.now();
  const msPorOs: number[] = [];
  const ids: number[] = [];
  let ligadas = 0;
  let erro: string | null = null;
  let contagem: { total: number; chamadas: number } | null = null;
  try {
    const r = await blingGet<Lista<OsLista>>("/ordens/servico", { pagina: 1, limite: POR_PAGINA });
    const lista = (r.data ?? []).sort((a, b) => String(b.data ?? "").localeCompare(String(a.data ?? "")) || b.id - a.id).slice(0, qtd);
    for (const o of lista) {
      const t0 = Date.now();
      await pausa();
      const id = await importarUmaOs(admin, o);
      if (id === null) continue;
      ids.push(id);
      msPorOs.push(Date.now() - t0);
    }
    // Liga ao cliente da base nova (ID interno) pelo ID do contato no Bling
    // e grava peças e serviços em linhas próprias (código pesquisável).
    ligadas = await completarOs(admin, ids);
    contagem = await contarOsNoBling();
  } catch (e) {
    erro = e instanceof Error ? e.message : "Erro desconhecido.";
  }
  const msTotal = Date.now() - inicio;
  const { data: tam } = ids.length ? await admin.rpc("tamanho_os_bling", { p_ids: ids }) : { data: null };
  const t = (tam ?? null) as { bytes_medio?: number; bytes_tabela?: number } | null;
  const resultado: ResultadoImportacao = {
    id: rodada.id as string,
    importadas: ids.length,
    ligadasCliente: ligadas,
    chamadas: medidorBling.chamadas,
    limites429: medidorBling.limites429,
    msTotal,
    msPorOs,
    totalOsBling: contagem?.total ?? null,
    chamadasContagem: contagem?.chamadas ?? 0,
    bytesMedio: t?.bytes_medio ?? null,
    bytesTabela: t?.bytes_tabela ?? null,
    erro,
  };
  await admin.from("importacoes_bling").update({
    terminado_em: new Date().toISOString(),
    importadas: resultado.importadas,
    ligadas_cliente: ligadas,
    chamadas: resultado.chamadas,
    limites_429: resultado.limites429,
    ms_total: msTotal,
    ms_por_os: msPorOs,
    total_os_bling: resultado.totalOsBling,
    chamadas_contagem: resultado.chamadasContagem,
    bytes_medio: resultado.bytesMedio,
    bytes_tabela: resultado.bytesTabela,
    erro,
  }).eq("id", resultado.id);
  return resultado;
}

/** Projeção da carga completa a partir de uma medição. */
export function projetar(r: { importadas: number; msPorOs: number[]; totalOsBling: number | null; bytesMedio: number | null }) {
  if (!r.totalOsBling || !r.msPorOs.length) return null;
  const mediaMs = r.msPorOs.reduce((a, b) => a + b, 0) / r.msPorOs.length;
  const total = r.totalOsBling;
  const paginas = Math.ceil(total / POR_PAGINA);
  const ms = total * mediaMs + paginas * (PAUSA_MS + 300);
  return {
    mediaMs: Math.round(mediaMs),
    chamadas: total + paginas,
    horas: ms / 3600000,
    megabytes: r.bytesMedio ? (total * r.bytesMedio) / (1024 * 1024) : null,
  };
}

// ---------------- carga completa (rotina no servidor) ----------------

/** Tempo de cada lote: abaixo do limite de 5 minutos da função na Vercel. */
const LOTE_MS = 230_000;

type Carga = {
  id: string; situacao: string; pagina_atual: number; iniciado_em: string; importadas: number; ja_estavam: number;
  erros: number; lotes: number; chamadas: number; limites_429: number; total_estimado: number | null; segredo: string;
};

/**
 * Um lote da carga completa: segue página por página (100 OS cada) a partir de
 * onde parou, por até ~4 minutos. OS já trazidas nesta carga são puladas.
 * Chamado pela rotina do banco; só roda com o segredo da carga.
 */
export async function loteCarga(segredo: string): Promise<{ status: number; msg: string }> {
  const admin = clienteAdmin();
  const entrada = await entrarNoLote(admin, "os", segredo);
  if ("status" in entrada) return entrada;
  const carga = entrada.carga;

  medidorBling.chamadas = 0;
  medidorBling.limites429 = 0;
  const inicio = Date.now();
  let pagina = carga.pagina_atual;
  let importadas = 0;
  let jaEstavam = 0;
  let erros = 0;
  let ultimoErro: string | null = null;
  let acabou = false;
  let parouComErro = false;
  try {
    if (carga.total_estimado === null) {
      const t = await contarOsNoBling();
      await admin.from("carga_os_bling").update({ total_estimado: t.total }).eq("id", carga.id);
    }
    while (Date.now() - inicio < LOTE_MS) {
      await pausa();
      const r = await blingGet<Lista<OsLista>>("/ordens/servico", { pagina, limite: POR_PAGINA });
      const lista = r.data ?? [];
      if (!lista.length) { acabou = true; break; }
      const { data: ja } = await admin.from("os_bling").select("bling_id").in("bling_id", lista.map((o) => o.id))
        .eq("origem", "importacao").gte("importado_em", carga.iniciado_em);
      const feitas = new Set((ja ?? []).map((x) => Number(x.bling_id)));
      const ids: number[] = [];
      let cortou = false;
      for (const o of lista) {
        if (feitas.has(o.id)) { jaEstavam++; continue; }
        if (Date.now() - inicio > LOTE_MS + 40_000) { cortou = true; break; } // folga para fechar o lote
        await pausa();
        try {
          const id = await importarUmaOs(admin, o);
          if (id !== null) { ids.push(id); importadas++; }
        } catch (e) {
          if (e instanceof ErroBling && e.codigo === "NAO_ENCONTRADO") continue;
          erros++;
          ultimoErro = e instanceof Error ? e.message : "erro";
          if (e instanceof ErroBling && ["DESCONECTADO", "RECONECTAR", "TOKEN", "BANCO"].includes(e.codigo)) throw e;
        }
      }
      await completarOs(admin, ids);
      if (cortou) break; // página não terminou: o próximo lote volta nela (pula as já trazidas)
      pagina++;
      await admin.from("carga_os_bling").update({ pagina_atual: pagina }).eq("id", carga.id);
      if (lista.length < POR_PAGINA) { acabou = true; break; }
    }
  } catch (e) {
    erros++;
    ultimoErro = e instanceof Error ? e.message : "erro";
    // Bling desconectado ou banco fora: para e espera o gestor clicar "Continuar".
    parouComErro = e instanceof ErroBling && ["DESCONECTADO", "RECONECTAR", "TOKEN", "BANCO"].includes(e.codigo);
  }
  const { data: agora } = await admin.from("carga_os_bling").select("importadas, ja_estavam, erros, lotes, chamadas, limites_429, situacao")
    .eq("id", carga.id).single();
  const at = agora as { importadas: number; ja_estavam: number; erros: number; lotes: number; chamadas: number; limites_429: number; situacao: string };
  await admin.from("carga_os_bling").update({
    importadas: at.importadas + importadas,
    ja_estavam: at.ja_estavam + jaEstavam,
    erros: at.erros + erros,
    lotes: at.lotes + 1,
    chamadas: at.chamadas + medidorBling.chamadas,
    limites_429: at.limites_429 + medidorBling.limites429,
    ultimo_erro: ultimoErro,
    pagina_atual: pagina,
    em_execucao_desde: null,
    atualizado_em: new Date().toISOString(),
    ...(acabou && at.situacao === "rodando" ? { situacao: "concluida", terminado_em: new Date().toISOString() } : {}),
    ...(parouComErro && at.situacao === "rodando" ? { situacao: "erro" } : {}),
  }).eq("id", carga.id);
  return { status: 200, msg: `lote: ${importadas} OS, página ${pagina}${acabou ? ", carga concluída" : ""}` };
}

/** Confere o segredo da carga rodando do tipo pedido e pega a trava (um lote por vez). */
async function entrarNoLote(admin: ReturnType<typeof clienteAdmin>, tipo: "os" | "clientes", segredo: string):
  Promise<{ carga: Carga } | { status: number; msg: string }> {
  const { data: c } = await admin.from("carga_os_bling").select("*").eq("situacao", "rodando").eq("tipo", tipo)
    .order("iniciado_em", { ascending: false }).limit(1).maybeSingle();
  const carga = c as Carga | null;
  if (!carga) return { status: 200, msg: "sem carga rodando" };
  const a = Buffer.from(segredo);
  const b = Buffer.from(carga.segredo);
  if (a.length !== b.length || !(await import("node:crypto")).timingSafeEqual(a, b)) return { status: 403, msg: "negado" };
  const limite = new Date(Date.now() - 6 * 60_000).toISOString();
  const { data: travou } = await admin.from("carga_os_bling").update({ em_execucao_desde: new Date().toISOString() })
    .eq("id", carga.id).or(`em_execucao_desde.is.null,em_execucao_desde.lt.${limite}`).select("id");
  if (!travou?.length) return { status: 202, msg: "lote em andamento" };
  return { carga };
}

// ---------------- clientes das OS (rotina no servidor) ----------------

const FATAIS = ["DESCONECTADO", "RECONECTAR", "TOKEN", "BANCO"];

/**
 * Um lote da carga de clientes: para cada contato das OS que ainda não é
 * cliente, lê o contato no Bling (só GET), guarda a cópia e cria o cliente
 * no banco (importar_cliente_bling_servidor). No fim, liga as OS aos clientes.
 */
export async function loteClientes(segredo: string): Promise<{ status: number; msg: string }> {
  const admin = clienteAdmin();
  const entrada = await entrarNoLote(admin, "clientes", segredo);
  if ("status" in entrada) return entrada;
  const carga = entrada.carga;

  medidorBling.chamadas = 0;
  medidorBling.limites429 = 0;
  const inicio = Date.now();
  const conta = { criado: 0, ja_existia: 0, sem_celular: 0, documento_repetido: 0, nao_encontrado: 0, erro: 0 };
  let ultimoErro: string | null = null;
  let acabou = false;
  let parouComErro = false;
  try {
    if (carga.total_estimado === null) {
      const { data: t, error } = await admin.rpc("contar_contatos_sem_cliente");
      if (error) throw new ErroBling("BANCO", "Não consegui contar os contatos.");
      await admin.from("carga_os_bling").update({ total_estimado: Number(t) }).eq("id", carga.id);
    }
    while (Date.now() - inicio < LOTE_MS) {
      const { data: ids, error } = await admin.rpc("proximos_contatos_sem_cliente", { p_carga: carga.id, p_limite: 50 });
      if (error) throw new ErroBling("BANCO", "Não consegui ler os próximos contatos.");
      const lista = ((ids ?? []) as (number | string)[]).map(Number);
      if (!lista.length) { acabou = true; break; }
      for (const id of lista) {
        if (Date.now() - inicio > LOTE_MS + 40_000) break;
        await pausa();
        try {
          // Sem o contato no Bling (apagado), a função do banco anota "nao_encontrado".
          try {
            const c = (await blingGet<{ data?: ContatoApi }>(`/contatos/${id}`)).data;
            if (c) {
              const { error: eUp } = await admin.from("contatos_bling").upsert([paraLinha(c)]);
              if (eUp) throw new ErroBling("BANCO", "Não consegui guardar o contato.");
            }
          } catch (e) {
            if (!(e instanceof ErroBling && e.codigo === "NAO_ENCONTRADO")) throw e;
          }
          const { data: r, error: eR } = await admin.rpc("importar_cliente_bling_servidor", { p_bling_id: id, p_carga: carga.id });
          if (eR) throw new ErroBling("BANCO", "Não consegui criar o cliente: " + eR.message);
          const k = String(r) as keyof typeof conta;
          if (k in conta) conta[k]++;
        } catch (e) {
          conta.erro++;
          ultimoErro = e instanceof Error ? e.message : "erro";
          if (e instanceof ErroBling && FATAIS.includes(e.codigo)) throw e;
          await admin.from("clientes_bling_tentativas").upsert([{ contato_bling_id: id, carga_id: carga.id, resultado: "erro" }]);
        }
      }
    }
  } catch (e) {
    ultimoErro = e instanceof Error ? e.message : "erro";
    parouComErro = e instanceof ErroBling && FATAIS.includes(e.codigo);
  }
  const { data: lig } = await admin.rpc("ligar_os_bling_clientes", { p_ids: null });
  const { data: agora } = await admin.from("carga_os_bling")
    .select("importadas, ja_estavam, erros, lotes, chamadas, limites_429, sem_celular, documento_repetido, situacao").eq("id", carga.id).single();
  const at = agora as Record<string, number> & { situacao: string };
  await admin.from("carga_os_bling").update({
    importadas: at.importadas + conta.criado,
    ja_estavam: at.ja_estavam + conta.ja_existia,
    sem_celular: at.sem_celular + conta.sem_celular,
    documento_repetido: at.documento_repetido + conta.documento_repetido,
    erros: at.erros + conta.erro + conta.nao_encontrado,
    lotes: at.lotes + 1,
    chamadas: at.chamadas + medidorBling.chamadas,
    limites_429: at.limites_429 + medidorBling.limites429,
    ligadas: typeof lig === "number" ? lig : null,
    ultimo_erro: ultimoErro,
    em_execucao_desde: null,
    atualizado_em: new Date().toISOString(),
    ...(acabou && at.situacao === "rodando" ? { situacao: "concluida", terminado_em: new Date().toISOString() } : {}),
    ...(parouComErro && at.situacao === "rodando" ? { situacao: "erro" } : {}),
  }).eq("id", carga.id);
  return { status: 200, msg: `lote: ${conta.criado} clientes criados${acabou ? ", carga concluída" : ""}` };
}
