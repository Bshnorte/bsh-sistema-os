import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { exigirOficina } from "@/lib/usuario";
import "../../../pcp/oficina.css";
import { VistaNaJanela } from "./VistaNaJanela";

export const metadata: Metadata = { title: "Vista explodida" };
/** A vista em outra janela ou no segundo monitor. O toque na peça vai para o orçamento aberto na outra janela. */
export default async function PaginaVista({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string; n?: string }> }) {
  await exigirOficina();
  const id = Number((await params).id), { v = "", n = "" } = await searchParams;
  if (!Number.isSafeInteger(id) || !/^[0-9a-f-]{36}$/i.test(v)) notFound();
  return <VistaNaJanela id={id} versao={v} n={n.replace(/\D/g, "").slice(0, 10)} />;
}
