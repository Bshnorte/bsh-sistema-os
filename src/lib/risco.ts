// Compromisso em risco: o cliente chega antes de a máquina ficar pronta. Teste: npm run teste:programacao
import { dataVelha, diaDe, diaDoIso, porSaida, type Os, type Quadro } from "./oficina.ts";
import { sinal } from "./programacao.ts";

/** As que já passaram do dia ficam nas Críticas e na cobrança de nova data; aqui é o que ainda dá para combinar antes. Orçamento não entra: não há entrega combinada. */
export const emRisco = (q: Quadro, fora: ReadonlySet<number> = new Set()): Os[] =>
  q.x.os.filter((o) => !fora.has(o.id) && o.saida && (o.st === "separar" || o.st === "oficina" || o.st === "parada") && !dataVelha(o, q.x.agora) && diaDoIso(o.saida) >= diaDe(q.x.agora) && sinal(o, q) === "espera").sort(porSaida);
