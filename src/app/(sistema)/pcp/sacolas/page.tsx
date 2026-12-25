import type { Metadata } from "next";
import { carregarSacolas } from "@/lib/sacolas-servidor";
import { dadosDoSetor, Tela } from "../comum";
import { Sacolas } from "./Sacolas";

export const metadata: Metadata = { title: "PCP · Sacolas a desfazer" };

export default async function PaginaSacolas() {
  const d = await dadosDoSetor(), lista = await carregarSacolas(d.of).catch((e: unknown) => { console.error("sacolas", e instanceof Error ? e.message : e); return null; });
  return (
    <Tela setor="pcp" titulo="Sacolas a desfazer" sub="A OS parou e as peças precisam voltar ao estoque principal" dados={d}>
      {lista ? <Sacolas lista={lista} /> : <section className="of-cx"><p className="of-r">Não consegui ler as sacolas agora. Tente atualizar.</p></section>}
    </Tela>
  );
}
