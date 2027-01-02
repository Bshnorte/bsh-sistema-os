import type { Metadata } from "next";
import { motivoChegada } from "@/lib/chegadas";
import { lerBaixas } from "@/lib/baixa-nativa-servidor";
import { lerConducao } from "@/lib/conducao-servidor";
import { lerNovidades } from "@/lib/novidades-servidor";
import { diaDe, minutoManaus, nomeDia, numero, porSaida, quando, sugerir, textoSaida, tituloDia } from "@/lib/oficina";
import { noPainel, temPicking, verOs, type OsVista } from "@/lib/oficina-visao";
import { dadosDoSetor, Tela } from "./comum";
import { OQueMudou } from "./OQueMudou";
import { Painel, type Aberta, type PrazoVista } from "./Painel";

export const metadata: Metadata = { title: "PCP · Painel de OS" };

/** Chegou do Painel do comercial (/pcp?picking=ID): abre a sacola da OS, ou a OS quando não há o que separar. */
const aoChegar = (linhas: OsVista[], id: number): Aberta => {
  const l = linhas.find((x) => x.id === id);
  return !l ? null : temPicking(l) ? { tipo: "separar", ids: [id] } : { tipo: "os", id };
};

export default async function PainelPcp({ searchParams }: { searchParams: Promise<{ picking?: string }> }) {
  const { picking } = await searchParams;
  const d = await dadosDoSetor(), { of, q } = d, { agora, os } = of.entrada, hoje = diaDe(agora);
  const lista = os.filter(noPainel).sort(porSaida);
  // Venda nova ou data mudada que faria um cliente esperar: fica fora da conta até o gestor decidir (chegadas.ts).
  const prazos: PrazoVista[] = lista.flatMap((o) => {
    const c = of.chegadas.get(o.id);
    return c ? [{ id: o.id, n: o.n, maq: o.maq, marca: o.marca, quer: textoSaida(o, agora).replace("sai ", ""), motivo: motivoChegada(c, agora), espera: c.esperam.length > 0, dia: nomeDia(c.dia, hoje) }] : [];
  });
  const [mudou, conducao, baixas] = await Promise.all([lerNovidades(of, q, d.eu.id), of.semSql || of.erro ? null : lerConducao(of, q), lerBaixas()]);
  const sug = sugerir(q, new Set(of.avisadas));
  const saida = new Map(lista.map((o) => [o.id, textoSaida(o, agora)]));
  const linhas = lista.map((o) => verOs(o, q));
  const dias = Object.fromEntries(linhas.filter((l) => l.dia != null).map((l) => [l.dia!, tituloDia(l.dia!, hoje)]));
  return (
    <Tela setor="pcp" titulo="Painel de OS" dados={d}>
      <OQueMudou {...mudou} />
      <Painel baixas={baixas.map((b) => ({ id: b.id, n: b.numero, tipo: b.tipo, estado: b.estado, motivo: b.motivo, autor: b.autor, quando: quando(minutoManaus(b.pedido_em), agora), destino: b.destino, porque: String(b.evidencia.motivo ?? ""), pecas: b.itens.map((i) => `${numero(i.qtd)} de ${i.codigo || i.nome}`) }))} conducao={conducao} abrir={picking ? aoChegar(linhas, Number(picking)) : null} linhas={linhas} dias={dias} prazos={prazos} sugestoes={sug.slice(0, 3).map((s) => ({ ...s, saida: saida.get(s.id) ?? "" }))} maisSugestoes={Math.max(0, sug.length - 3)}
        avisadas={of.avisadas} gestor={d.eu.perfil === "gestor"} mudar={os.filter((o) => o.mudarNoBling).map((o) => ({ id: o.id, n: o.n, para: o.mudarNoBling! }))} />
    </Tela>
  );
}
