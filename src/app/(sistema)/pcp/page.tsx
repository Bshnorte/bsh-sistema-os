import type { Metadata } from "next";
import { conferirPrazo, diaDe, nomeDia, porSaida, sugerir, textoSaida, tituloDia } from "@/lib/oficina";
import { noPainel, temPicking, verOs, type OsVista } from "@/lib/oficina-visao";
import { dadosDoSetor, Tela } from "./comum";
import { Painel, type Aberta, type PrazoVista } from "./Painel";

export const metadata: Metadata = { title: "PCP · Painel de OS" };

const DOIS_DIAS = 2 * 86400_000;

/** Chegou do Painel do comercial (/pcp?picking=ID): abre a sacola da OS, ou a OS quando não há o que separar. */
const aoChegar = (linhas: OsVista[], id: number): Aberta => {
  const l = linhas.find((x) => x.id === id);
  return !l ? null : temPicking(l) ? { tipo: "separar", ids: [id] } : { tipo: "os", id };
};

export default async function PainelPcp({ searchParams }: { searchParams: Promise<{ picking?: string }> }) {
  const { picking } = await searchParams;
  const d = await dadosDoSetor(), { of, q } = d, { agora, os } = of.entrada, hoje = diaDe(agora);
  const lista = os.filter(noPainel).sort(porSaida);
  // Só OS recém-aprovada pede decisão de data; as antigas atrasadas aparecem nas críticas.
  const recente = new Date().getTime() - DOIS_DIAS;
  const prazos: PrazoVista[] = lista.filter((o) => o.st === "separar" && !o.prazoDecidido && o.novaEm && Date.parse(o.novaEm) > recente).slice(0, 8).flatMap((o) => {
    const c = conferirPrazo(o, q);
    return c && !c.possivel ? [{ id: o.id, n: o.n, maq: o.maq, marca: o.marca, quer: textoSaida(o, agora).replace("sai ", ""), atrasa: c.atrasadas.map((a) => a.n), dia: nomeDia(c.dia, hoje) }] : [];
  }).slice(0, 3);
  const sug = sugerir(q, new Set(of.avisadas));
  const saida = new Map(lista.map((o) => [o.id, textoSaida(o, agora)]));
  const linhas = lista.map((o) => verOs(o, q));
  const dias = Object.fromEntries(linhas.filter((l) => l.dia != null).map((l) => [l.dia!, tituloDia(l.dia!, hoje)]));
  return (
    <Tela setor="pcp" titulo="Painel de OS" dados={d}>
      <Painel abrir={picking ? aoChegar(linhas, Number(picking)) : null} linhas={linhas} dias={dias} prazos={prazos} sugestoes={sug.slice(0, 3).map((s) => ({ ...s, saida: saida.get(s.id) ?? "" }))} maisSugestoes={Math.max(0, sug.length - 3)}
        avisadas={of.avisadas} gestor={d.eu.perfil === "gestor"} mudar={os.filter((o) => o.mudarNoBling).map((o) => ({ id: o.id, n: o.n, para: o.mudarNoBling! }))} />
    </Tela>
  );
}
