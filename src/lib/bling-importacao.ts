import "server-only";
import { blingGet, clienteAdmin, ErroBling, medidorBling } from "@/lib/bling";

// Importação das OS do Bling para a base nova (gestor, 08/12/2026).
// SOMENTE LEITURA no Bling (só GET). Copia para os_bling com origem
// "importacao"; a chave é o ID da OS no Bling, então rodar de novo não duplica.
// 1º passo: teste com poucas OS e medição (tempo, chamadas, limite, espaço).

type Lista<T> = { data?: T[] };
type OsLista = { id: number; numero?: string | number; data?: string; situacao?: { id?: number; nome?: string } };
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

/** Pausa entre pedidos: ~2,6 por segundo, abaixo do limite de 3/s que o Make também usa. */
const PAUSA_MS = 380;
const pausa = () => new Promise((r) => setTimeout(r, PAUSA_MS));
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
      const d = (await blingGet<{ data?: OsDetalhe }>(`/ordens/servico/${o.id}`)).data;
      if (!d) continue;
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
      ids.push(d.id);
      msPorOs.push(Date.now() - t0);
    }
    // Liga ao cliente da base nova (ID interno) pelo ID do contato no Bling
    // e grava peças e serviços em linhas próprias (código pesquisável).
    if (ids.length) {
      const { error: eItens } = await admin.rpc("gravar_itens_os_bling", { p_ids: ids });
      if (eItens) throw new ErroBling("BANCO", "Não consegui guardar as peças das OS (rode a migração dos itens).");
      const { data: n } = await admin.rpc("ligar_os_bling_clientes", { p_ids: ids });
      ligadas = Number(n ?? 0);
    }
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
