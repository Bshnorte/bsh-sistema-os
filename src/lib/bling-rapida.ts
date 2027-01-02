import "server-only";
import { blingGet, clienteAdmin, ErroBling, medidorBling } from "@/lib/bling";
import { situacoesOs } from "@/lib/bling-gravacao";
import { completarOs, guardarOs, importarUmaOs, lerDetalhe, type OsLista } from "@/lib/bling-importacao";
import { esperarQuemSalva, pausaDaRotina as pausa } from "@/lib/bling-prioridade";
import { filaDaSituacao } from "@/lib/oficina";

// Leitura rápida das OS da programação (gestor, 26/12/2026). SOMENTE LEITURA no Bling (só GET).
// A rotina de 5 em 5 min (bling-situacoes.ts) continua igual; esta roda a cada minuto e:
//   1. pede a lista das OS nas situações da oficina (1 ou 2 pedidos) e lê o detalhe só do que mudou de situação;
//   2. relê aos poucos as aprovadas e as que têm data, para pegar data e peça mudadas sem mudar a situação.
//      O detalhe igual ao que já está guardado não é regravado, para poupar o disco do banco.
// Enquanto a rotina grande roda, só faz o passo 1: o limite do Bling (3 pedidos/s) é dividido com o Make.

const POR_PAGINA = 100, MAX_PAGINAS = 5, RELER_POR_RODADA = 20, SUMIDAS_POR_RODADA = 15, RELER_DEPOIS_MIN = 4, TEMPO_MAX_MS = 40_000;
const FATAIS = ["DESCONECTADO", "RECONECTAR", "TOKEN", "BANCO", "FILTRO"];
type Admin = ReturnType<typeof clienteAdmin>;
export type ResultadoRapida = { conferidas: number; mudaram: number; relidas: number; regravadas: number; chamadas: number; limites429: number; ms: number; erro: string | null };
type NaLista = OsLista & { dataPrevista?: string };

/** O banco devolve as chaves do JSON em outra ordem: compara sem olhar a ordem. */
const emOrdem = (v: unknown): unknown => Array.isArray(v) ? v.map(emOrdem) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, emOrdem(x)])) : v;
const iguais = (a: unknown, b: unknown) => JSON.stringify(emOrdem(a)) === JSON.stringify(emOrdem(b));

async function rodada(admin: Admin, soLista: boolean): Promise<ResultadoRapida> {
  const inicio = Date.now(), c0 = medidorBling.chamadas, l0 = medidorBling.limites429;
  const r: ResultadoRapida = { conferidas: 0, mudaram: 0, relidas: 0, regravadas: 0, chamadas: 0, limites429: 0, ms: 0, erro: null };
  const gravadas: number[] = [], cedo = () => Date.now() - inicio < TEMPO_MAX_MS;
  /** Uma OS com problema não derruba a rodada; Bling desconectado ou banco fora, sim. */
  const tentar = async (fn: () => Promise<void>) => {
    try { await fn(); } catch (e) {
      if (e instanceof ErroBling && FATAIS.includes(e.codigo)) throw e;
      if (!(e instanceof ErroBling && e.codigo === "NAO_ENCONTRADO")) r.erro = e instanceof Error ? e.message : "erro";
    }
  };
  const ler = (o: OsLista) => tentar(async () => { await pausa(); const id = await importarUmaOs(admin, o); if (id !== null) { gravadas.push(id); r.mudaram++; } });
  try {
    const situacoes = (await situacoesOs()).filter((s) => filaDaSituacao(s.nome)).map((s) => s.id);
    if (!situacoes.length) throw new ErroBling("SITUACOES", "Não achei as situações da oficina no Bling.");
    const lista: NaLista[] = [];
    let inteira = false;
    for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
      await (pagina > 1 ? pausa() : esperarQuemSalva());
      const p = (await blingGet<{ data?: NaLista[] }>("/ordens/servico", { pagina, limite: POR_PAGINA, "idsSituacoes[]": situacoes.map(String) })).data ?? [];
      // Segurança: se o Bling ignorar o filtro, para (senão leria todas as OS).
      if (p.some((o) => o.situacao?.id !== undefined && !situacoes.includes(Number(o.situacao.id)))) throw new ErroBling("FILTRO", "O Bling não aplicou o filtro de situação; rodada interrompida.");
      lista.push(...p);
      if (p.length < POR_PAGINA) { inteira = true; break; }
    }
    r.conferidas = lista.length;
    const { data, error } = await admin.from("os_bling").select("bling_id, situacao_id, situacao_nome, data_prevista, lido_em").in("situacao_id", situacoes).limit(1000);
    if (error) throw new ErroBling("BANCO", "Não consegui ler a cópia das OS.");
    const copia = new Map((data ?? []).map((o) => [Number(o.bling_id), o])), vistas = new Set(lista.map((o) => o.id));
    for (const o of lista) {
      if (!cedo()) break;
      const c = copia.get(o.id);
      const dia = o.dataPrevista === undefined ? undefined : /^[1-9]\d{3}-/.test(o.dataPrevista) ? o.dataPrevista.slice(0, 10) : null;
      if (!c || (o.situacao?.id !== undefined && Number(o.situacao.id) !== Number(c.situacao_id)) || (dia !== undefined && dia !== (c.data_prevista ?? null))) await ler(o);
    }
    // Estavam na programação e não vieram: mudaram para outra situação.
    if (inteira) for (const id of [...copia.keys()].filter((i) => !vistas.has(i)).slice(0, SUMIDAS_POR_RODADA)) if (cedo()) await ler({ id });

    if (!soLista) {
      const velho = Date.now() - RELER_DEPOIS_MIN * 60_000, pular = new Set(gravadas);
      const reler = [...copia.values()].filter((o) => {
        const f = filaDaSituacao(o.situacao_nome as string);
        return vistas.has(Number(o.bling_id)) && !pular.has(Number(o.bling_id)) && (f === "aprovada" || f === "oficina" || (f === "remontar" && o.data_prevista)) && Date.parse(String(o.lido_em)) < velho;
      }).sort((a, b) => String(a.lido_em).localeCompare(String(b.lido_em))).slice(0, RELER_POR_RODADA);
      for (const o of reler) {
        if (!cedo()) break;
        const id = Number(o.bling_id);
        await tentar(async () => {
          await pausa();
          const d = await lerDetalhe(id);
          if (!d) return;
          r.relidas++;
          const { data: g } = await admin.from("os_bling").select("bruto").eq("bling_id", id).maybeSingle();
          if (g && iguais(g.bruto, d)) { await admin.from("os_bling").update({ lido_em: new Date().toISOString() }).eq("bling_id", id); return; }
          await guardarOs(admin, d);
          gravadas.push(id);
          r.regravadas++;
        });
      }
    }
  } catch (e) {
    r.erro = e instanceof Error ? e.message : "erro";
  }
  // O que já foi lido fica completo mesmo se a rodada parou no meio.
  await completarOs(admin, gravadas).catch((e: unknown) => { r.erro ??= e instanceof Error ? e.message : "erro"; });
  r.chamadas = medidorBling.chamadas - c0;
  r.limites429 = medidorBling.limites429 - l0;
  r.ms = Date.now() - inicio;
  return r;
}

/** Chamado pela rotina do banco, já com o segredo conferido. null = outra rodada em andamento ou SQL não rodado. */
export async function leituraRapida(): Promise<ResultadoRapida | null> {
  const admin = clienteAdmin(), agora = Date.now(), ha = (min: number) => new Date(agora - min * 60_000).toISOString();
  const { data: travou, error } = await admin.from("leitura_rapida").update({ em_execucao_desde: new Date(agora).toISOString() })
    .eq("id", 1).or(`em_execucao_desde.is.null,em_execucao_desde.lt.${ha(2)}`).select("rodadas, chamadas");
  if (error || !travou?.length) return null;
  const { data: grande } = await admin.from("atualizacao_os_bling").select("em_execucao_desde").eq("id", 1).maybeSingle();
  const rodando = Boolean(grande?.em_execucao_desde && String(grande.em_execucao_desde) && Date.parse(String(grande.em_execucao_desde)) > agora - 4 * 60_000);
  // No minuto cheio de cada bloco de 5 o Make costuma começar: aí só a lista.
  const r = await rodada(admin, rodando || new Date(agora).getUTCMinutes() % 5 === 0);
  const fim = new Date().toISOString();
  await admin.from("leitura_rapida").update({
    em_execucao_desde: null, ultima_em: fim, ...(r.erro ? {} : { ultima_ok_em: fim }), ultimo_resultado: r, ultimo_erro: r.erro,
    rodadas: Number(travou[0].rodadas) + 1, chamadas: Number(travou[0].chamadas) + r.chamadas,
  }).eq("id", 1);
  return r;
}
