import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TITULO } from "@/lib/orcamento-papel";
import { papelDoOrcamento } from "@/lib/orcamento-papel-servidor";
import { exigirOficina } from "@/lib/usuario";
import BotaoImprimir from "./BotaoImprimir";
import "./papel.css";

export const metadata: Metadata = { title: "Orçamento técnico" };
/** Folha A4 do orçamento técnico. Só leitura, sem valores. */
export default async function PaginaPapel({ params }: { params: Promise<{ id: string }> }) {
  await exigirOficina();
  const id = Number((await params).id), p = Number.isSafeInteger(id) ? await papelDoOrcamento(id) : null;
  if (!p) notFound();
  return (
    <div className="papel" data-teste="papel">
      <BotaoImprimir />
      <div className="papel-topo"><div><b className="papel-os">OS {p.n}</b><p><b>{p.maquina}</b></p><p>Técnico: {p.tecnico}. {p.data}</p></div><div className="papel-lado"><b>{TITULO(p)}</b><p>Local</p><b className="papel-local">{p.local || "não informado"}</b></div></div>
      {p.servico && <p>Serviço: {p.servico}</p>}
      <table><thead><tr><th>Nº</th><th>Código</th><th>Descrição</th><th>Qtd.</th></tr></thead>
        <tbody>{p.pecas.map((x, i) => <tr key={i}><td>{x.ref}</td><td>{x.codigo || "sem código"}</td><td>{x.nome}{x.original && <small> {x.original}</small>}{x.pendente && <b> ({x.pendente})</b>}</td><td>{x.qtd}</td></tr>)}{!p.pecas.length && <tr><td colSpan={4}>Sem peça, só mão de obra.</td></tr>}</tbody></table>
      {p.pendencias.length > 0 && <><p><b>Pendente para o consultor</b></p><ul>{p.pendencias.map((x) => <li key={x}>{x}</li>)}</ul></>}
    </div>
  );
}
