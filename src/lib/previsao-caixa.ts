// Dinheiro que ainda vai entrar das decisões registradas na Central de Fechamento (gestor, 01/01/2027, etapa 4): o que
// falta das aprovações, no dia combinado, e as taxas das recusas. Só conta. Testes: npm run teste:fechamento
import { diaBr, somarDias } from "./painel-filtros.ts";

export type AReceber = { blingId: number; numero: string; cliente: string; tipo: "aprovada" | "recusada"; /** Combinado para receber. */ valor: number; /** Entrou depois do registro, pelas observações do Bling. */ entrou: number; dia: string | null; conferir: boolean };
export type Faixa = { chave: "atrasado" | "semana" | "depois" | "sem_dia"; titulo: string; total: number; itens: AReceber[] };
const TITULOS = { atrasado: "Passou do dia", semana: "Próximos 7 dias", depois: "Depois", sem_dia: "Sem dia combinado" } as const;
const cent = (v: number) => Math.round(v * 100) / 100;

export function previsaoDeCaixa(lista: AReceber[], hoje: string): { total: number; faixas: Faixa[] } {
  const m = new Map<Faixa["chave"], AReceber[]>(Object.keys(TITULOS).map((k) => [k as Faixa["chave"], []]));
  for (const x of lista) {
    const falta = cent(x.valor - x.entrou);
    if (falta <= 0) continue;
    m.get(!x.dia ? "sem_dia" : x.dia < hoje ? "atrasado" : x.dia <= somarDias(hoje, 7) ? "semana" : "depois")!.push({ ...x, valor: falta });
  }
  const faixas = [...m].filter(([, l]) => l.length).map(([chave, l]) => ({ chave, titulo: TITULOS[chave], total: cent(l.reduce((s, x) => s + x.valor, 0)), itens: l.sort((a, b) => (a.dia ?? "").localeCompare(b.dia ?? "") || b.valor - a.valor) }));
  return { total: cent(faixas.reduce((s, f) => s + f.total, 0)), faixas };
}
export const quandoEntra = (x: AReceber, hoje: string): string => (x.dia ? diaBr(x.dia, hoje) : "sem dia");
