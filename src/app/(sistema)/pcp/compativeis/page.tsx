import type { Metadata } from "next";
import { clienteAdmin } from "@/lib/supabase/admin";
import { dadosDoSetor, Tela } from "../comum";
import { Compativeis, type Compativel } from "./Compativeis";

export const metadata: Metadata = { title: "PCP · Peças compatíveis" };

export default async function PaginaCompativeis() {
  const d = await dadosDoSetor();
  const { data } = d.of.semSql ? { data: [] } : await clienteAdmin().from("pecas_compativeis").select("id, original, compativel, nome, marca, motivo, sugerida_por, situacao").order("criado_em", { ascending: false }).limit(1000);
  return <Tela setor="pcp" titulo="Peças compatíveis" sub="Primeiro o Janderson confere, depois o Marcus aprova" dados={d}><Compativeis lista={(data ?? []) as Compativel[]} gestor={d.eu.perfil === "gestor"} /></Tela>;
}
