// BSH BI · Mapa vivo, alternativa C "Horizonte" (aprovada pelo gestor em 17/12/2026).
// Camada transversal: funções puras, sem tela e sem banco. Recebem a memória da operação
// (histórico de situações e livro de mudanças) e devolvem filas, velocidades e estimativas.
//
// Passado = reconstruído pelo histórico de situações (gravado desde 11/12/2026).
// Agora   = situação atual das OS (lida do Bling a cada ~5 min).
// Futuro  = conta simples (fila + (entra − sai) por dia × dias), sempre marcada como estimativa.
import { ESTACOES, ehPassivo, estacaoDe, type ChaveEstacao, type RegistroSituacao } from "../gerencia.ts";
import { diaManaus } from "../painel.ts";

/** Estações desenhadas no Horizonte, na ordem do mapa (a Saída não é fila). */
export const LINHAS: ChaveEstacao[] = ["entrada", "orcamento", "consultor", "negociacao", "pecas", "oficina", "pronta", "sem_conserto"];

/**
 * Prazo de cada estação em dias, tirado do mapa v1 (texto "prazo" de ESTACOES).
 * Serve para a capacidade no prazo: com a saída média de S OS por dia, cabem S × prazo OS
 * na fila sem passar do prazo (lei de Little). Acima disso a fila já não cabe no prazo.
 */
export const PRAZO_DIAS: Record<ChaveEstacao, number> = {
  entrada: 1,       // 1 dia útil para orçar
  orcamento: 1,     // revisão da IA e segue ao consultor
  consultor: 1,     // mesmo dia útil
  negociacao: 1,    // Pix 24 h
  pecas: 4,         // 4 dias úteis da aprovação
  oficina: 4,       // 4 dias úteis da aprovação
  pronta: 7,        // estadia após 7 dias
  sem_conserto: 30, // aviso de abandono aos 30 dias
  saida: 0,
};

/** Dias da janela usada para medir a velocidade (entra e sai por dia). */
export const JANELA_VELOCIDADE = 7;
/** Dias de estimativa à frente do "agora". */
export const DIAS_FUTURO = 7;

export type Fila = { qtd: number; valor: number };
export type PontoFila = { em: string; filas: Record<ChaveEstacao, Fila> };

const vazio = (): Record<ChaveEstacao, Fila> =>
  Object.fromEntries(ESTACOES.map((e) => [e.chave, { qtd: 0, valor: 0 }])) as Record<ChaveEstacao, Fila>;

/** Instantes de passo em passo (horas) de "desde" até "ate", inclusive o último. */
export function instantes(desde: string, ate: string, passoHoras: number): string[] {
  const r: string[] = [];
  const fim = Date.parse(ate);
  for (let t = Date.parse(desde); t < fim; t += passoHoras * 3600000) r.push(new Date(t).toISOString());
  r.push(new Date(fim).toISOString());
  return r;
}

/**
 * Reconstrói as filas de cada estação em cada instante, pelo histórico de situações.
 * Em cada instante, a OS está na última situação vista até ali. Ficam fora: a Saída, as
 * situações fora do mapa e o passivo antigo (mesma regra da Central Gerencial).
 * O valor usa o total atual da OS (o valor só tem histórico desde 17/12): é aproximado.
 */
export function reconstruirFilas(
  registros: RegistroSituacao[],
  pontos: string[],
  os: Map<number, { data: string | null; valor: number | null }>,
): PontoFila[] {
  const porOs = new Map<number, { t: number; sit: string | null }[]>();
  for (const r of registros) {
    const l = porOs.get(r.bling_id) ?? [];
    l.push({ t: Date.parse(r.visto_em), sit: r.situacao_nome });
    porOs.set(r.bling_id, l);
  }
  for (const l of porOs.values()) l.sort((a, b) => a.t - b.t);

  return pontos.map((em) => {
    const t = Date.parse(em);
    const dia = diaManaus(em);
    const filas = vazio();
    for (const [id, l] of porOs) {
      let sit: string | null | undefined;
      for (const h of l) {
        if (h.t > t) break;
        sit = h.sit;
      }
      if (sit === undefined) continue;
      const est = estacaoDe(sit)?.chave ?? null;
      if (!est || est === "saida") continue;
      const info = os.get(id);
      if (ehPassivo({ estacao: est, data: info?.data ?? null }, dia)) continue;
      filas[est].qtd++;
      filas[est].valor += info?.valor ?? 0;
    }
    return { em, filas };
  });
}

export type Velocidade = { entra: number; sai: number };

/** Entradas e saídas por dia de cada estação, na média dos últimos dias (mudanças entre estações). */
export function velocidades(registros: RegistroSituacao[], ate: string, dias = JANELA_VELOCIDADE): Record<ChaveEstacao, Velocidade> {
  const limite = Date.parse(ate) - dias * 86400000;
  const r = Object.fromEntries(ESTACOES.map((e) => [e.chave, { entra: 0, sai: 0 }])) as Record<ChaveEstacao, Velocidade>;
  for (const x of registros) {
    if (x.origem === "inicio_registro") continue;
    const t = Date.parse(x.visto_em);
    if (t < limite || t > Date.parse(ate)) continue;
    const para = estacaoDe(x.situacao_nome)?.chave ?? null;
    const de = x.origem === "mudanca" ? estacaoDe(x.situacao_anterior_nome)?.chave ?? null : null;
    if (para && para === de) continue;
    if (para) r[para].entra++;
    if (de) r[de].sai++;
  }
  for (const k of Object.keys(r) as ChaveEstacao[]) {
    r[k] = { entra: r[k].entra / dias, sai: r[k].sai / dias };
  }
  return r;
}

/** Capacidade no prazo (lei de Little): saída por dia × prazo. null = sem saída medida ainda. */
export function capacidadeNoPrazo(chave: ChaveEstacao, v: Velocidade): number | null {
  if (v.sai <= 0 || PRAZO_DIAS[chave] <= 0) return null;
  return v.sai * PRAZO_DIAS[chave];
}

/** Estimativa da fila nos próximos dias, se nada mudar: fila + (entra − sai) × d, nunca abaixo de zero. */
export function estimarFila(agora: number, v: Velocidade, dias = DIAS_FUTURO): number[] {
  const r: number[] = [];
  for (let d = 0; d <= dias; d++) r.push(Math.max(0, agora + (v.entra - v.sai) * d));
  return r;
}

export type SituacaoFila = "sem_medida" | "folga" | "no_limite" | "congestionada";

/** Folga abaixo de 50% da capacidade no prazo; congestionada acima de 120%. */
export function situacaoDaFila(qtd: number, capacidade: number | null): SituacaoFila {
  if (capacidade == null) return "sem_medida";
  const r = qtd / Math.max(capacidade, 0.0001);
  return r > 1.2 ? "congestionada" : r >= 0.5 ? "no_limite" : "folga";
}

/** Em quantos dias a fila esvazia, se a saída for maior que a entrada (estimativa). */
export function diasParaEsvaziar(qtd: number, v: Velocidade): number | null {
  const liquido = v.sai - v.entra;
  if (qtd <= 0) return 0;
  if (liquido <= 0) return null;
  return Math.ceil(qtd / liquido);
}
