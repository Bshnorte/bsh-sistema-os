// O andamento de cada OS na busca do PCP (gestor, 01/01/2027, item 9): o que já foi feito, o que está programado e o que
// só vale se a peça chegar. Três coisas que a tela nunca mistura. Teste: npm run teste:programacao
import { fase, faltam, hora, minutoManaus, nomeDia, diaDe, quando, type Os, type Quadro, type Tipo } from "./oficina.ts";
import { dependePeca } from "./programacao.ts";

/** feito = a oficina registrou; agora = em andamento; programado = tem horário; previsto = depende da peça; "" = ainda sem horário. */
export type Estagio = "feito" | "agora" | "programado" | "previsto" | "";
export type Etapa = { t: Tipo; estagio: Estagio; texto: string; quem: string };
/** O último trabalho terminado de cada tipo, por OS. */
export type Feito = { id: number; t: Tipo; q: string; fim: string };
export const NOME_ESTAGIO: Record<Estagio, string> = { feito: "feito", agora: "agora", programado: "programado", previsto: "previsto", "": "" };

/** Orçamento, lavagem, montagem e remontagem, só as que valem para esta OS. Montagem feita antes de parar não conta como feita. */
export function andamento(o: Os, q: Quadro, feitos: readonly Feito[] = []): Etapa[] {
  const { agora } = q.x, f = fase(o), pl = q.pl.os.get(o.id) ?? {}, pj = q.pj.os.get(o.id), nome = (id: string) => q.x.equipe.find((p) => p.id === id)?.nome ?? "";
  const ultimo = (t: Tipo) => feitos.filter((x) => x.id === o.id && x.t === t).sort((a, b) => b.fim.localeCompare(a.fim))[0];
  const conserto = f === "separar" || f === "oficina" || f === "parada", tipos: Tipo[] = [];
  if (f === "orcar" || ultimo("o")) tipos.push("o");
  if (conserto || (f === "pronta" && ultimo("l"))) tipos.push("l");
  if (conserto || (f === "pronta" && ultimo("m"))) tipos.push("m");
  if (f === "remontar" || (f === "pronta" && ultimo("r"))) tipos.push("r");
  return tipos.map((t): Etapa => {
    const s = pl[t], u = ultimo(t);
    if (s?.fazendo) return { t, estagio: "agora", texto: `até ${hora(s.e)}`, quem: nome(s.q) };
    const feita = t === "o" ? f !== "orcar" : t === "l" ? o.limpa : f === "pronta";
    if (feita) return { t, estagio: "feito", texto: u ? quandoFoi(minutoManaus(u.fim), agora) : "", quem: u ? nome(u.q) : "" };
    if (s) return { t, estagio: "programado", texto: quando(s.s, agora), quem: nome(s.q) };
    if (o.st === "congelada") return { t, estagio: "", texto: "congelada", quem: "" };
    if (t === "m" && dependePeca(o)) {
      const l = faltam(o), sem = l.find((p) => p.previsto == null);
      // Sem data de chegada não há horário a prometer: a conta da projeção não aparece como previsão.
      return sem || !pj?.m ? { t, estagio: "", texto: `depende de ${(sem ?? l[0])?.nome.toLowerCase() ?? "peça"}`, quem: "" } : { t, estagio: "previsto", texto: `${quando(Math.max(pj.m.s, ...l.map((p) => p.previsto!)), agora)}, se a peça chegar`, quem: nome(pj.m.q) };
    }
    if (t === "m" && pj?.m) return { t, estagio: "previsto", texto: `${quando(pj.m.s, agora)}, depois de lavar`, quem: nome(pj.m.q) };
    return { t, estagio: "", texto: "sem horário", quem: "" };
  });
}
const quandoFoi = (t: number, agora: number) => `${nomeDia(diaDe(t), diaDe(agora))} ${hora(t)}`;
