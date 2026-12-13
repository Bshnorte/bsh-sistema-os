import "server-only";
import { blingGet, clienteAdmin, ErroBling, medidorBling } from "@/lib/bling";
import { completarOs, importarUmaOs, pausa, type OsLista } from "@/lib/bling-importacao";
import { paraLinha, type ContatoApi } from "@/lib/bling-leitura";

// Atualização automática da situação das OS do Bling (gestor, 09/12/2026).
// SOMENTE LEITURA no Bling (só GET). Cada rodada:
//   1. traz as OS novas (1ª página da lista do Bling);
//   2. pede ao Bling a lista das OS nas situações "abertas" (filtro idsSituacoes)
//      e compara com a cópia: só as que mudaram têm o detalhe relido;
//   3. as que estavam abertas na cópia e sumiram da lista mudaram para uma
//      situação final: o detalhe delas é relido também.
//   4. rodízio: relê o detalhe das RELEITURA_POR_RODADA OS abertas lidas há mais tempo,
//      para pegar o que muda sem mudar a situação (ex.: "PAGOU R$ 300" nas
//      Observações internas). ~530 abertas / 60 por rodada = ciclo de ~45 min (gestor, 13/12/2026).
//   5. OS sem cliente (contato novo no Bling): lê o contato e liga ou cria o cliente
//      na base (gestor, 11/12/2026). Até CLIENTES_POR_RODADA contatos por rodada.
// Gasta ~8 pedidos por rodada quando nada muda (o Bling permite 120 mil/dia).

type Lista<T> = { data?: T[] };

/**
 * Situações do Bling em que a OS não muda mais (IDs da conta BSH, conferidos
 * em 09/12/2026): Finalizada, Finalizada sem conserto, Sucata, Maq. Usad. Vendida,
 * Equipamento substituído BOSCH, teste, DUMMY. Todas as outras são relidas.
 */
export const SITUACOES_FINAIS = [641, 656, 44931, 48153, 56829, 45554, 800240];

const POR_PAGINA = 100;
const MAX_PAGINAS_NOVAS = 5;
const MAX_PAGINAS_ABERTAS = 30;
const FATAIS = ["DESCONECTADO", "RECONECTAR", "TOKEN", "BANCO"];
const CLIENTES_POR_RODADA = 10;
const RELEITURA_POR_RODADA = 60;

export type ResultadoAtualizacao = {
  novas: number;
  mudaram: number;
  conferidas: number;
  sumiram: number;
  relidas?: number;
  clientes?: number;
  chamadas: number;
  limites429: number;
  ms: number;
  erros: number;
  erro: string | null;
};

type Admin = ReturnType<typeof clienteAdmin>;

/** Uma rodada de atualização. Não confere trava: quem chama cuida disso. */
async function rodada(admin: Admin): Promise<ResultadoAtualizacao> {
  medidorBling.chamadas = 0;
  medidorBling.limites429 = 0;
  const inicio = Date.now();
  const r: ResultadoAtualizacao = { novas: 0, mudaram: 0, conferidas: 0, sumiram: 0, chamadas: 0, limites429: 0, ms: 0, erros: 0, erro: null };
  const gravadas: number[] = [];
  const ler = async (o: OsLista) => {
    await pausa();
    try {
      const id = await importarUmaOs(admin, o);
      if (id !== null) gravadas.push(id);
      return id !== null;
    } catch (e) {
      if (e instanceof ErroBling && e.codigo === "NAO_ENCONTRADO") return false;
      if (e instanceof ErroBling && FATAIS.includes(e.codigo)) throw e;
      r.erros++;
      r.erro = e instanceof Error ? e.message : "erro";
      return false;
    }
  };

  try {
    // 1. OS novas: as mais recentes do Bling que a cópia ainda não tem.
    for (let pagina = 1; pagina <= MAX_PAGINAS_NOVAS; pagina++) {
      await pausa();
      const lista = (await blingGet<Lista<OsLista>>("/ordens/servico", { pagina, limite: POR_PAGINA })).data ?? [];
      if (!lista.length) break;
      const { data: ja } = await admin.from("os_bling").select("bling_id").in("bling_id", lista.map((o) => o.id));
      const conhecidas = new Set((ja ?? []).map((x) => Number(x.bling_id)));
      const faltam = lista.filter((o) => !conhecidas.has(o.id));
      for (const o of faltam) if (await ler(o)) r.novas++;
      if (faltam.length < lista.length || lista.length < POR_PAGINA) break; // chegou nas já conhecidas
    }

    // 2. OS abertas na cópia: quais situações pedir ao Bling.
    const { data: abertas, error: eAb } = await admin.rpc("os_bling_abertas", { p_finais: SITUACOES_FINAIS });
    if (eAb) throw new ErroBling("BANCO", "Não consegui ler as OS abertas (rode a migração da atualização).");
    const naCopia = new Map<number, number>();
    for (const a of (abertas ?? []) as { bling_id: number; situacao_id: number }[]) naCopia.set(Number(a.bling_id), Number(a.situacao_id));
    const situacoes = [...new Set(naCopia.values())].map(String);
    const vistas = new Set<number>();
    if (situacoes.length) {
      for (let pagina = 1; pagina <= MAX_PAGINAS_ABERTAS; pagina++) {
        await pausa();
        const lista = (await blingGet<Lista<OsLista>>("/ordens/servico", { pagina, limite: POR_PAGINA, "idsSituacoes[]": situacoes })).data ?? [];
        // Segurança: se o Bling ignorar o filtro, para (senão leria todas as OS).
        if (lista.some((o) => o.situacao?.id !== undefined && !situacoes.includes(String(o.situacao.id)))) {
          throw new ErroBling("FILTRO", "O Bling não aplicou o filtro de situação; rodada interrompida.");
        }
        for (const o of lista) {
          vistas.add(o.id);
          r.conferidas++;
          const antes = naCopia.get(o.id);
          if (antes === undefined) {
            // Abriu de novo (ou não estava na cópia): relê.
            if (await ler(o)) r.mudaram++;
          } else if (o.situacao?.id !== undefined && Number(o.situacao.id) !== antes) {
            if (await ler(o)) r.mudaram++;
          }
        }
        if (lista.length < POR_PAGINA) break;
      }
      // 3. Estavam abertas e não vieram: mudaram para situação final (ou foram excluídas).
      for (const id of naCopia.keys()) {
        if (vistas.has(id)) continue;
        if (await ler({ id })) r.sumiram++;
      }
    }
    r.relidas = await rodizio(admin, gravadas, ler);
    await completarOs(admin, gravadas);
    r.clientes = await trazerClientes(admin);
  } catch (e) {
    r.erros++;
    r.erro = e instanceof Error ? e.message : "erro";
  }
  r.chamadas = medidorBling.chamadas;
  r.limites429 = medidorBling.limites429;
  r.ms = Date.now() - inicio;
  return r;
}

/**
 * Relê o detalhe das OS abertas lidas há mais tempo (lido_em mais antigo), menos as
 * que esta rodada já releu. Assim observações internas, valor e itens ficam em dia.
 */
async function rodizio(admin: Admin, jaLidas: number[], ler: (o: OsLista) => Promise<boolean>): Promise<number> {
  const { data, error } = await admin.from("os_bling").select("bling_id")
    .not("situacao_id", "in", `(${SITUACOES_FINAIS.join(",")})`)
    .order("lido_em", { ascending: true, nullsFirst: true })
    .limit(RELEITURA_POR_RODADA + jaLidas.length);
  if (error) return 0;
  const pular = new Set(jaLidas);
  const ids = (data ?? []).map((x) => Number(x.bling_id)).filter((id) => !pular.has(id)).slice(0, RELEITURA_POR_RODADA);
  let n = 0;
  for (const id of ids) if (await ler({ id })) n++;
  return n;
}

/**
 * OS sem cliente na base: lê o contato no Bling (só GET), guarda a cópia e liga ou cria o
 * cliente (cliente_do_contato_bling). Devolve quantos clientes foram criados ou ligados.
 */
async function trazerClientes(admin: Admin): Promise<number> {
  const { data: ids, error } = await admin.rpc("contatos_para_trazer", { p_limite: CLIENTES_POR_RODADA });
  if (error) return 0; // migração ainda não aplicada: não atrapalha o resto da rodada
  let feitos = 0;
  for (const id of ((ids ?? []) as (number | string)[]).map(Number)) {
    await pausa();
    try {
      const c = (await blingGet<{ data?: ContatoApi }>(`/contatos/${id}`)).data;
      if (c) {
        const { error: eUp } = await admin.from("contatos_bling").upsert([paraLinha(c)]);
        if (eUp) throw new ErroBling("BANCO", "Não consegui guardar o contato.");
      }
    } catch (e) {
      if (e instanceof ErroBling && FATAIS.includes(e.codigo)) throw e;
      if (!(e instanceof ErroBling && e.codigo === "NAO_ENCONTRADO")) {
        await admin.from("clientes_bling_auto").upsert([{ contato_bling_id: id, resultado: "erro", em: new Date().toISOString() }]);
        continue;
      }
    }
    const { data: res } = await admin.rpc("cliente_do_contato_bling", { p_bling_id: id });
    if (res === "criado" || res === "ligado_pelo_celular" || res === "ja_existia") feitos++;
  }
  if (feitos) await admin.rpc("ligar_os_bling_clientes", { p_ids: null });
  return feitos;
}

/** Pega a trava (uma rodada por vez) e roda; grava o resultado. */
async function rodarComTrava(admin: Admin): Promise<ResultadoAtualizacao | null> {
  const limite = new Date(Date.now() - 4 * 60_000).toISOString();
  const { data: travou } = await admin.from("atualizacao_os_bling").update({ em_execucao_desde: new Date().toISOString() })
    .eq("id", 1).or(`em_execucao_desde.is.null,em_execucao_desde.lt.${limite}`).select("rodadas, chamadas");
  if (!travou?.length) return null;
  const antes = travou[0] as { rodadas: number; chamadas: number };
  const r = await rodada(admin);
  const agora = new Date().toISOString();
  await admin.from("atualizacao_os_bling").update({
    em_execucao_desde: null,
    ultima_em: agora,
    ...(r.erro ? {} : { ultima_ok_em: agora }),
    ultimo_resultado: r,
    ultimo_erro: r.erro,
    rodadas: antes.rodadas + 1,
    chamadas: Number(antes.chamadas) + r.chamadas,
    atualizado_em: agora,
  }).eq("id", 1);
  return r;
}

/** Chamado pela rotina do banco, com o segredo. */
export async function atualizacaoPelaRotina(segredo: string): Promise<{ status: number; msg: string }> {
  const admin = clienteAdmin();
  const { data } = await admin.from("atualizacao_os_bling").select("ligada, segredo").eq("id", 1).maybeSingle();
  const cfg = data as { ligada: boolean; segredo: string } | null;
  if (!cfg) return { status: 200, msg: "sem configuração" };
  const a = Buffer.from(segredo);
  const b = Buffer.from(cfg.segredo);
  if (a.length !== b.length || !(await import("node:crypto")).timingSafeEqual(a, b)) return { status: 403, msg: "negado" };
  if (!cfg.ligada) return { status: 200, msg: "desligada" };
  const r = await rodarComTrava(admin);
  if (!r) return { status: 202, msg: "rodada em andamento" };
  return { status: 200, msg: `novas ${r.novas}, mudaram ${r.mudaram + r.sumiram}, conferidas ${r.conferidas}, relidas ${r.relidas ?? 0}, clientes ${r.clientes ?? 0}` };
}

/** Botão "Atualizar agora" (gestor). Devolve null se já há uma rodada em andamento. */
export async function atualizarAgora(): Promise<ResultadoAtualizacao | null> {
  return rodarComTrava(clienteAdmin());
}
