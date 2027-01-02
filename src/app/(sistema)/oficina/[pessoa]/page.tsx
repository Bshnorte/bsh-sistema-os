import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { critica, ddmm, diaDe, diaIso, hora, limite, minutoManaus, textoSaida, tituloDia, type Tipo } from "@/lib/oficina";
import { limiteOrcamento } from "@/lib/oficina-setor";
import { PESSOA_TESTE } from "@/lib/os-teste";
import type { Relogio } from "@/lib/relogio-orcamento";
import { exigirOficina } from "@/lib/usuario";
import { lerLocais } from "@/lib/local-maquina";
import { clienteAdmin } from "@/lib/supabase/admin";
import { maiuscula, textoFalta } from "@/lib/programacao";
import { verOs } from "@/lib/oficina-visao";
import { dadosDoSetor, Tela } from "../../pcp/comum";
import { Sugere, Vivo } from "../../pcp/ui";
import { orcamentosDaTela } from "../orcamento-acoes";
import { Trabalho, type Bloco, type Fora, type Item } from "./Trabalho";

/** Concluir o orçamento já manda para o Bling em seguida. */
export const maxDuration = 120;
export const metadata: Metadata = { title: "Oficina" };
const BLOCO: Record<Tipo, string> = { o: "Orçamentos", m: "Montagens", l: "Lavagem", r: "Remontagem" };

/** Falta de parte do dia só fecha a tela enquanto a pessoa está fora. */
const faltaAgora = (f: string | readonly [number, number] | undefined, m: number): string | null => (f == null ? null : typeof f === "string" ? f : m >= f[0] && m < f[1] ? maiuscula(`${textoFalta(f)}.`) : null);

/** O que está na fila mostra o horário programado. O que já começou mostra o começo de verdade e a previsão de agora. */
function horarioDe(j: { t: Tipo; s: number; e: number; fazendo: boolean }, r: Relogio | null | undefined, hoje: number): string {
  const em = (m: number, ref: number) => `${diaDe(m) === ref ? "" : `${tituloDia(diaDe(m), hoje).split(" ")[0].toLowerCase()} `}${hora(m)}`;
  if (!j.fazendo) return `${hora(j.s)} às ${em(j.e, diaDe(j.s))}`;
  return `${r?.planejado ? `planejado ${ddmm(diaDe(r.planejado.s))} ${hora(r.planejado.s)} às ${hora(r.planejado.e)}, ` : ""}começou ${em(r ? minutoManaus(r.inicio) : j.s, hoje)}, deve terminar ${em(j.e, hoje)}`;
}

export default async function PaginaPessoa({ params }: { params: Promise<{ pessoa: string }> }) {
  const { pessoa } = await params, teste = pessoa === PESSOA_TESTE;
  // OS TESTE BSH, só para o gestor: a programação real não vê nada daqui.
  if (teste && (await exigirOficina()).perfil !== "gestor") notFound();
  const d = await (teste ? dadosDoSetor(true) : dadosDoSetor()), { q } = d, { x } = q, hoje = diaDe(x.agora);
  const p = x.equipe.find((y) => y.id === pessoa);
  if (!p) {
    if (d.of.semSql || d.of.erro) return <Tela setor="oficina" titulo="Oficina" dados={d}>{null}</Tela>;
    notFound();
  }
  // Onde a máquina está guardada (gestor, 26/12/2026: "o Gabriel olha e já pega"). Vale para todos, na montagem também: Marcus pediu no mesmo dia para o Adayan e o Janderson.
  const locais = await lerLocais(clienteAdmin(), x.os.map((o) => o.id));
  const fila = q.pl.por[p.id] ?? [], blocos: Bloco[] = [];
  const orcs = await orcamentosDaTela(x.os.filter((o) => o.st === "orcar").map((o) => ({ id: o.id, n: o.n })));
  const prazoDe = (entrada: string | null) => { const l = limiteOrcamento(entrada, x.cal); return { prazo: l == null ? "" : `${ddmm(diaDe(l))}, ${hora(l)}`, atrasado: l != null && l < x.agora }; };
  const todos = fila.flatMap((j): Item[] => {
    const o = x.os.find((y) => y.id === j.id);
    if (!o) return [];
    const chegou = o.entrada ? hoje - diaDe(Math.floor(Date.parse(`${o.entrada.slice(0, 10)}T12:00:00Z`) / 60000)) : null;
    return [{
      k: j.k, t: j.t, id: o.id, os: verOs(o, q), horario: horarioDe(j, orcs[o.id]?.relogio, hoje), fazendo: j.fazendo, plano: { s: j.s, e: j.e }, local: locais.get(o.id) ?? "",
      sub: j.t === "o" ? (chegou == null ? "" : chegou <= 0 ? "chegou hoje" : chegou === 1 ? "chegou ontem" : `chegou há ${chegou} dias`) : textoSaida(o, x.agora),
      // Rascunho já começado continua aqui mesmo se o módulo for desligado no meio.
      orc: j.t === "o" && orcs[o.id] && (orcs[o.id].ligado || orcs[o.id].estado !== "nada") ? orcs[o.id] : null,
      ...prazoDe(o.entrada), critica: critica(o, q), falta: j.t === "m" ? o.pecas.filter((y) => y.sit !== "ok" && y.sit !== "").map((y) => ({ chave: y.chave, nome: y.nome, chega: y.chega })) : [],
    }];
  });
  // Concluído aqui e ainda Em aberto no Bling: sai da sequência e fica à vista até o Bling confirmar.
  const jaFoi = (i: Item) => Boolean(i.orc && ["fila", "confirmado", "divergente"].includes(i.orc.estado)), itens = todos.filter((i) => !jaFoi(i));
  // Começado e parado: fica à vista mesmo que o PCP tenha passado a OS para outra pessoa ou para outro dia.
  const comecados = x.os.filter((o) => o.st === "orcar" && orcs[o.id]?.estado !== "fila" && orcs[o.id]?.relogio && !orcs[o.id].relogio!.desde && ["nada", "rascunho"].includes(orcs[o.id].estado) && orcs[o.id].relogio!.pessoa === p.id)
    .map((o): Item => todos.find((i) => i.id === o.id) ?? { k: `c${o.id}`, t: "o", id: o.id, os: verOs(o, q), horario: "", fazendo: false, plano: null, local: locais.get(o.id) ?? "", sub: "", ...prazoDe(o.entrada), critica: "", falta: [], orc: orcs[o.id] });
  for (const [i, it] of itens.entries()) {
    const j = fila.find((y) => y.k === it.k)!, dia = diaDe(j.s), ult = blocos.at(-1);
    if (ult && ult.t === it.t && ult.dia === dia) { ult.itens.push(it); ult.fim = hora(j.e); } else blocos.push({ chave: `${i}`, t: it.t, dia, titulo: `${tituloDia(dia, hoje)}: ${BLOCO[it.t]}`, ini: hora(j.s), fim: hora(j.e), itens: [it] });
  }
  // Busca por OS (gestor, 26/12/2026): a que não está na sequência desta pessoa também é achada, com onde ela está.
  const naFila = new Set(itens.map((i) => i.id));
  const fora = x.os.filter((o) => !naFila.has(o.id)).map((o): Fora => {
    const v = verOs(o, q), lavar = o.st === "separar" && !o.limpa;
    const partes = [v.sit.texto, o.st === "separar" || o.st === "oficina" ? (o.limpa ? "já está limpa" : v.lavagem === "–" ? "falta lavar" : `lavagem ${v.lavagem}`) : "", v.trabalho.texto !== "–" && !v.trabalho.prevista ? `${v.trabalho.rotulo.toLowerCase()} ${v.trabalho.texto}` : ""];
    return { id: o.id, n: o.n, maq: o.maq, marca: o.marca, onde: partes.filter(Boolean).join(" · "), lavar, local: locais.get(o.id) ?? "" };
  });
  const nOrcs = fila.filter((j) => j.t === "o" && diaDe(j.s) === hoje).length, monta = itens.find((i) => i.t === "m"), espera = itens.find((i) => i.os.esperaLavar), prim = itens[0];
  const atrasada = monta && prim?.k === monta.k && (limite(x.os.find((o) => o.id === monta.id)!, x.cal) ?? Infinity) <= x.agora;
  const frases = p.papel === "auxiliar"
    ? espera ? [`Lave primeiro a OS ${espera.os.n}. As peças já estão na oficina, só falta a máquina limpa.`] : prim?.t === "m" ? [`Sábado de manhã é montagem. Comece pela OS ${prim.os.n}.`] : prim ? [`Comece pela OS ${prim.os.n}.${prim.t === "l" ? " É a de saída mais próxima." : ""}`] : []
    : nOrcs > 1 ? [`Faça os ${nOrcs} orçamentos em sequência, sem trocar para montagem no meio.${atrasada ? " Antes deles, só a máquina que já está atrasada." : ""}`]
      : monta && !nOrcs ? ["Hoje você fica só na montagem, na ordem de saída."] : [];
  return (
    <Tela setor="oficina" titulo={p.nome} sub={p.papel === "auxiliar" ? "Limpeza e remontagem, em sequência, e montagem no sábado de manhã" : teste ? "OS TESTE BSH, fora da programação da oficina. Só você vê esta tela" : "O trabalho de hoje, em sequência"} dados={d}>
      <Vivo />
      <Sugere frases={frases} />
      <Trabalho comecados={comecados} enviados={todos.filter(jaFoi)} pessoa={{ id: p.id, nome: p.nome, auxiliar: p.papel === "auxiliar" }} blocos={blocos} fora={fora} atual={itens.find((i) => i.fazendo) ?? null} hojeIso={diaIso(hoje)} falta={faltaAgora(x.cal.ausencias.get(`${p.id}|${diaIso(hoje)}`), x.agora - hoje * 1440)} />
    </Tela>
  );
}
