import type { Metadata } from "next";
import { porSaida } from "@/lib/oficina";
import { verOs } from "@/lib/oficina-visao";
import { dadosDoSetor, Tela } from "../comum";
import { Parados } from "./Parados";

export const metadata: Metadata = { title: "PCP · Consertos parados" };

export default async function PaginaParados() {
  const d = await dadosDoSetor();
  return <Tela setor="pcp" titulo="Consertos parados" sub="O técnico parou e espera uma saída" dados={d}><Parados lista={d.of.entrada.os.filter((o) => o.st === "parada").sort(porSaida).map((o) => verOs(o, d.q))} /></Tela>;
}
