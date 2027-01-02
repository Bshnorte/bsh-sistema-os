// Data de entrega do conserto aprovado (gestor, 01/01/2027): põe a OS na programação de verdade da oficina, dia por dia,
// e diz em qual ela cabe sem fazer outro cliente esperar. Só conta: não grava nem reserva horário.
// Testes: npm run teste:fechamento
import { daTempo, diaDe, diaIso, lojaAbre, util, type Os, type Quadro } from "./oficina.ts";
import { efeito, ficaPronta } from "./programacao.ts";

export type MaquinaAprovada = Pick<Os, "id" | "n" | "maq" | "porte" | "demolidor">;
/** "cabe": fica pronta antes. "aperta": fica, mas `atrasa` clientes passam a esperar, ou esperam mais. "nao": a oficina não consegue. */
export type DiaEntrega = { iso: string; estado: "cabe" | "aperta" | "nao"; atrasa: number };

// Conta como já separada: a que ainda vai separar entra só na previsão, e o quadro não mostraria quem ela atrasa.
const comoAprovada = (m: MaquinaAprovada, saida: string): Os => ({
  ...m, cli: "", marca: "", modelo: "", tensao: "", bling: "Aprovada", st: "oficina", entrada: null, saida, minuto: null, proposta: null, limpa: false, prioridade: false, sacola: null, pecas: [],
  esperaLavar: false, semPecaOk: false, obs: 0, parou: null, prazoDecidido: true, novaEm: null, taxaOk: true, mudarNoBling: null,
});
/** Os próximos dias de loja e a sugestão: o primeiro dia que cabe, nunca antes do prazo da loja (dias úteis). Com a oficina cheia, procura até 45 dias. */
export function diasDaEntrega(q: Quadro, m: MaquinaAprovada, prazoUteis = 4, quantos = 8): { dias: DiaEntrega[]; sugerida: string | null } {
  const { x } = q, hoje = diaDe(x.agora), dias: DiaEntrega[] = [], outras = x.os.filter((o) => o.id !== m.id);
  let uteis = 0, sugerida: string | null = null;
  for (let d = hoje + 1; (dias.length < quantos || !sugerida) && d < hoje + 45; d++) {
    if (util(d, x.cal)) uteis++;
    if (!lojaAbre(d, x.cal)) continue;
    const o = comoAprovada(m, diaIso(d)), e = efeito(q, { ...x, os: [...outras, o] }), f = ficaPronta(o, e.q2);
    const atrasa = [...e.espera, ...e.pior].filter((y) => y.o.id !== m.id).length, estado = !f || !daTempo(o, f.t, x.cal) ? "nao" : atrasa ? "aperta" : "cabe";
    if (estado === "cabe" && uteis >= prazoUteis) sugerida ??= diaIso(d);
    if (dias.length < quantos || sugerida === diaIso(d)) dias.push({ iso: diaIso(d), estado, atrasa });
  }
  return { dias, sugerida };
}
