// Data de entrega do conserto aprovado (gestor, 01/01/2027): põe a OS na programação de verdade da oficina, dia por dia,
// e diz em qual ela cabe sem fazer outro cliente esperar. Só conta: não grava nem reserva horário.
// Testes: npm run teste:fechamento
import { capacidade, daTempo, diaDe, diaDoIso, diaIso, encaixa, INICIO, janelas, limite, lojaAbre, tempoDe, tipoNaJanela, util, type Os, type Quadro } from "./oficina.ts";
import { efeito, ficaPronta } from "./programacao.ts";
import { PRAZO_UTEIS, type DiaEntrega, type Entrega } from "./recomendacao-entrega.ts";

export type MaquinaAprovada = Pick<Os, "id" | "n" | "maq" | "porte" | "demolidor">;

// Conta como já separada: a que ainda vai separar entra só na previsão, e o quadro não mostraria quem ela atrasa.
const comoAprovada = (m: MaquinaAprovada, saida: string): Os => ({
  ...m, cli: "", marca: "", modelo: "", tensao: "", bling: "Aprovada", st: "oficina", entrada: null, saida, minuto: null, proposta: null, limpa: false, prioridade: false, sacola: null, pecas: [],
  esperaLavar: false, semPecaOk: false, obs: 0, parou: null, prazoDecidido: true, novaEm: null, taxaOk: true, mudarNoBling: null,
});
/** Quanto do dia de trabalho dos técnicos já está tomado, de 0 a 1, contando o que ainda é previsão. */
function ocupacao(q: Quadro, d: number): number {
  const tec = q.x.equipe.filter((p) => p.papel === "tecnico"), cabe = tec.reduce((s, p) => s + capacidade(p, d, q.x.cal), 0);
  if (!cabe) return 1;
  const usado = tec.reduce((s, p) => s + janelas(p, d, q.x.cal).reduce((y, [a, b]) => y + (q.pj.por[p.id] ?? []).reduce((z, t) => z + Math.max(0, Math.min(b, t.e) - Math.max(a, t.s)), 0), 0), 0);
  return Math.min(1, usado / cabe);
}
/**
 * Os próximos dias de loja, a primeira data possível e a sugerida (o primeiro dia que cabe, nunca antes do prazo da loja).
 * Com a oficina cheia, procura até 45 dias. `chegada`: a peça que falta só chega neste minuto, e nada começa antes.
 * `incluir`: um dia que a pessoa escolheu fora da lista, para também ser conferido.
 */
export function diasDaEntrega(q: Quadro, m: MaquinaAprovada, { quantos = 8, chegada = null, incluir }: { quantos?: number; chegada?: number | null; incluir?: string } = {}): Entrega {
  const { x } = q, hoje = diaDe(x.agora), dias: DiaEntrega[] = [], outras = x.os.filter((o) => o.id !== m.id), escolhido = incluir ? diaDoIso(incluir) : 0;
  const pessoa = (papel: string) => x.equipe.find((p) => p.papel === papel);
  /** Sem ninguém na frente, quando ela fica pronta depois que a peça chega. */
  let comPeca = 0;
  if (chegada != null) for (const t of ["l", "m"] as const) { const p = pessoa(t === "l" ? "auxiliar" : "tecnico"); if (p) comPeca = encaixa(p, Math.max(comPeca, chegada), tempoDe(t, m, x.regras), x.cal, tipoNaJanela(p, t)).e; }
  const ver = (d: number): DiaEntrega => {
    const o = comoAprovada(m, diaIso(d)), e = efeito(q, { ...x, os: [...outras, o] }), f = ficaPronta(o, e.q2);
    const atrasa = [...e.espera, ...e.pior].filter((y) => y.o.id !== m.id).length;
    return { iso: diaIso(d), estado: !f || !daTempo(o, Math.max(f.t, comPeca), x.cal) ? "nao" : atrasa ? "aperta" : "cabe", atrasa };
  };
  let uteis = 0, primeira: string | null = null, sugerida: string | null = null, folgada: Entrega["folgada"] = null;
  for (let d = hoje + 1; (dias.length < quantos || !sugerida) && d < hoje + 45; d++) {
    if (util(d, x.cal)) uteis++;
    if (!lojaAbre(d, x.cal)) continue;
    const v = ver(d);
    if (v.estado === "cabe") {
      primeira ??= v.iso;
      if (uteis >= PRAZO_UTEIS) {
        sugerida ??= v.iso;
        // O trabalho cai até a véspera: é nela que se olha se a oficina está folgada.
        const uso = ocupacao(q, diaDe(limite({ saida: v.iso }, x.cal)!));
        if (!folgada || uso < folgada.uso - 0.05) folgada = { iso: v.iso, uso };
      }
    }
    if (dias.length < quantos || v.iso === sugerida || v.iso === primeira) dias.push(v);
  }
  if (incluir && escolhido > hoje && !dias.some((d) => d.iso === incluir)) dias.push(ver(escolhido));
  return { dias, primeira, sugerida, folgada, chegada: chegada == null ? null : diaIso(diaDe(chegada)) };
}
/** Peça a comprar: o pedido sai no próximo dia útil e chega no prazo do fornecedor. */
export function chegadaDaPeca(q: Quadro, minutos: number): number {
  let d = diaDe(q.x.agora) + 1;
  for (let i = 0; i < 30 && !util(d, q.x.cal); i++) d++;
  return d * 1440 + INICIO + minutos;
}
