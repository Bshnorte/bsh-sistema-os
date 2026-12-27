import type { Metadata } from "next";
import { diaDe, folga, hora, janelas, porSaida, prontaParaOficina, esperaRemontar, semana, tituloDia, textoSaida, critica, duracao, type Pessoa, type Slot, type Tipo } from "@/lib/oficina";
import { lerNovidades } from "@/lib/novidades-servidor";
import { verOs } from "@/lib/oficina-visao";
import { dadosDoSetor, Tela } from "../comum";
import { OQueMudou } from "../OQueMudou";
import { Programacao, type Agora, type Coluna } from "./Programacao";

export const metadata: Metadata = { title: "PCP · Programação" };

const FAZENDO: Record<Tipo, string> = { o: "orçando", m: "montando", l: "lavando", r: "remontando" };

export default async function PaginaProgramacao() {
  const d = await dadosDoSetor(), { of, q } = d, x = of.entrada, hoje = diaDe(x.agora);
  const mapa = new Map(x.os.map((o) => [o.id, o]));

  const coluna = (p: Pessoa, chave: "l" | "m" | "r", titulo: string, tipos: Tipo[]): Coluna => {
    const slots = (q.pl.por[p.id] ?? []).filter((s) => tipos.includes(s.t));
    const dias: Coluna["dias"] = [];
    // Uma semana à frente; o que passa disso só se conta, para a coluna não ficar sem fim.
    for (let n = hoje; n <= hoje + 7; n++) {
      if (p.papel === "auxiliar" && chave === "m" && semana(n) !== 6) continue;
      const l = slots.filter((s) => diaDe(s.s) === n), trabalha = janelas(p, n, x.cal).length > 0;
      const falta = x.cal.ausencias.get(`${p.id}|${new Date(n * 86400000).toISOString().slice(0, 10)}`);
      if (!l.length && !trabalha && !falta && !(p.papel === "auxiliar" && semana(n) === 1)) continue;
      dias.push({
        dia: n, titulo: `${n === hoje ? "Hoje" : tituloDia(n, hoje)}${p.papel === "auxiliar" && semana(n) === 6 ? (chave === "m" ? ", de manhã, exceção" : ", à tarde") : ""}`,
        nota: trabalha ? "" : falta ? "não vem" : folga(p, n) ? "folga" : "não trabalha",
        cards: l.map((s) => {
          const o = mapa.get(s.id)!;
          return { k: s.k, id: s.id, n: o.n, hora: hora(s.s), maq: o.maq, tipo: s.t, fazendo: s.fazendo, critica: Boolean(critica(o, q)), direita: s.fazendo ? "fazendo" : s.t === "o" ? "orçar" : textoSaida(o, x.agora).replace(/ \d+h\d*$/, "") };
        }),
      });
    }
    return { chave, pessoa: p.id, nome: p.nome, titulo, dias, depois: slots.filter((s) => diaDe(s.s) > hoje + 7).length };
  };
  const aux = x.equipe.filter((p) => p.papel === "auxiliar"), tec = x.equipe.filter((p) => p.papel === "tecnico");
  const colunas = [
    ...aux.map((p) => coluna(p, "l", "Lavagem", ["l"])), ...tec.map((p) => coluna(p, "m", "Montagem", ["m", "o"])), ...aux.map((p) => coluna(p, "m", "Montagem de sábado", ["m"])), ...aux.map((p) => coluna(p, "r", "Remontagem", ["r"])),
  ];
  const agora: Agora[] = x.equipe.map((p) => {
    const s: Slot | undefined = q.pl.por[p.id]?.[0], o = s && mapa.get(s.id), nao = !janelas(p, hoje, x.cal).length;
    if (!s || !o) return { pessoa: p.nome, faz: nao ? "não trabalha hoje" : "sem trabalho programado", os: null };
    return {
      pessoa: p.nome, faz: s.fazendo ? FAZENDO[s.t] : nao ? "não trabalha hoje" : "ainda não começou",
      os: { n: o.n, maq: o.maq, marca: o.marca, texto: s.fazendo ? `começou ${hora(s.s)}, termina ${hora(s.e)}${s.e < x.agora + 1 ? " (passou do tempo)" : ""}` : `próxima, ${diaDe(s.s) === hoje ? hora(s.s) : `${tituloDia(diaDe(s.s), hoje)} ${hora(s.s)}`}, ${duracao(s.e - s.s)}`, saida: s.t === "o" ? "orçar" : textoSaida(o, x.agora), fazendo: s.fazendo, critica: Boolean(critica(o, q)) },
    };
  });
  const naTela = new Set(colunas.flatMap((c) => c.dias.flatMap((y) => y.cards.map((k) => k.id))));
  const bandeja = x.os.filter((o) => o.st === "separar").sort((a, b) => Number(prontaParaOficina(b)) - Number(prontaParaOficina(a)) || porSaida(a, b));
  const semData = x.os.filter((o) => esperaRemontar(o, x.agora) && !naTela.has(o.id)).sort((a, b) => (a.entrada ?? "").localeCompare(b.entrada ?? "") || a.id - b.id);
  const mudou = await lerNovidades(of, q, d.eu.id);
  return (
    <Tela setor="pcp" titulo="Programação" sub="Lavagem, montagem e remontagem" dados={d}>
      <OQueMudou {...mudou} />
      <Programacao colunas={colunas} agora={agora} bandeja={bandeja.map((o) => verOs(o, q))} semData={semData.map((o) => verOs(o, q))} vistas={Object.fromEntries(x.os.filter((o) => naTela.has(o.id)).map((o) => [o.id, verOs(o, q)]))}
        equipe={x.equipe.map((p) => ({ id: p.id, nome: p.nome }))} faltas={of.ausencias.map((a) => ({ ...a, nome: x.equipe.find((p) => p.id === a.pessoa)?.nome ?? "Loja fechada", quando: tituloDia(Math.floor(Date.parse(`${a.dia}T00:00:00Z`) / 86400000), hoje) }))}
        hoje={hoje} hojeIso={new Date(hoje * 86400000).toISOString().slice(0, 10)} aMao={of.organizadaAMao} gestor={d.eu.perfil === "gestor"} />
    </Tela>
  );
}
