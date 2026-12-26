import type { Metadata } from "next";
import { dadosDoSetor, Tela } from "../comum";
import { Otimizacao } from "./Otimizacao";

export const metadata: Metadata = { title: "PCP · Otimização de estoque" };

export default async function PaginaOtimizacao() {
  const d = await dadosDoSetor();
  return (
    <Tela setor="pcp" titulo="Otimização de estoque" sub="De onde as peças mais saem e o que vale trocar de lugar" dados={d}>
      <Otimizacao gestor={d.eu.perfil === "gestor"} />
    </Tela>
  );
}
