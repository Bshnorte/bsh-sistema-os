import type { Metadata } from "next";
import { clienteAdmin } from "@/lib/supabase/admin";
import { carregarLotes, pediuHoje, regraDeCompra, type Fornecedor, type Lote } from "@/lib/compras-servidor";
import { atende, chegaTarde, cobertura, dividir, LIMITE_ESTOQUE, melhor, ninguemTem, niveis, pronta, soTem, valorDaLinha } from "@/lib/compras";
import { dentroDoCorte, porSaida, textoSaida } from "@/lib/oficina";
import { dadosDoSetor, Tela } from "../comum";
import { Compra, type LinhaVista } from "./Compra";

export const metadata: Metadata = { title: "PCP · Lista de compra" };

export default async function PaginaCompra({ searchParams }: { searchParams: Promise<{ lote?: string }> }) {
  const pedido = Number((await searchParams).lote);
  const d = await dadosDoSetor(), { of } = d, x = of.entrada;
  const [lotes, forn, hoje] = of.semSql || of.erro ? [[] as Lote[], { data: [] }, [] as string[]] : await Promise.all([
    carregarLotes(), clienteAdmin().from("fornecedores").select("nome, contato, canal").eq("ativo", true).order("nome"), pediuHoje(clienteAdmin()),
  ]);
  const lote = lotes.find((l) => l.id === pedido) ?? lotes.findLast((l) => l.situacao === "cotando") ?? lotes.at(-1) ?? null;
  const r = regraDeCompra(of), linhas = lote?.linhas ?? [];
  // De quem comprar e quanto: a mesma peça pode vir de dois fornecedores.
  const parcial = (l: (typeof linhas)[number]) => {
    const d = dividir(l, r), m = new Map<string, { fornecedor: string; qtd: number; valor: number; os: string[] }>();
    for (const p of d.partes) { const x = m.get(p.fornecedor) ?? { fornecedor: p.fornecedor, qtd: 0, valor: 0, os: [] }; m.set(p.fornecedor, { ...x, qtd: x.qtd + p.qtd, valor: x.valor + p.qtd * p.preco, os: [...new Set([...x.os, p.item.n ?? "estoque"])] }); }
    return { partes: [...m.values()], sobra: d.sobra.reduce((s, x) => s + x.qtd, 0) };
  };
  const vista: LinhaVista[] = linhas.map((l) => ({
    ...l, ordem: niveis(l.marca).flat().slice(0, 4), melhor: melhor(l, r)?.fornecedor ?? null, pronta: pronta(l, r), ninguemTem: ninguemTem(l), valor: valorDaLinha(l, r), ...parcial(l),
    avisos: Object.fromEntries(l.cotacoes.map((c) => [c.fornecedor, { tarde: c.preco == null ? [] : chegaTarde(l, c.prazo, r), soTem: soTem(l, c) }])),
  }));
  const noLote = new Set((lote?.itens ?? []).map((i) => i.os));
  const os = x.os.filter((o) => noLote.has(o.id) || (["separar", "oficina", "parada"].includes(o.st) && o.pecas.some((p) => p.sit === "falta"))).sort(porSaida);
  // Cada lote: as OS dele e se a compra atende cada uma por completo.
  const atendidas = (l: Lote) => {
    const ids = new Set(l.itens.map((i) => i.os)), chaves = cobertura(l.linhas, r, l.situacao === "cotando");
    return x.os.filter((o) => ids.has(o.id)).sort(porSaida).map((o) => ({ n: o.n, saida: textoSaida(o, x.agora), ...atende(o, chaves.get(o.id), l.situacao === "cotando" || l.situacao === "marcus") }));
  };
  const soma = (e: boolean) => vista.filter((l) => l.estoque === e && l.pronta).reduce((s, l) => s + l.valor, 0);
  return (
    <Tela setor="pcp" titulo="Lista de compra" dados={d}>
      <Compra key={lote?.id ?? 0} lotes={lotes.map((l) => ({ id: l.id, situacao: l.situacao, urgente: l.urgente, os: [...new Set(l.itens.map((i) => i.n).filter((n): n is string => Boolean(n)))], atende: l.situacao === "fim" ? [] : atendidas(l) }))}
        lote={lote ? { id: lote.id, situacao: lote.situacao, urgente: lote.urgente, motivo: lote.motivo, itens: lote.itens } : null} linhas={vista} fornecedores={(forn.data ?? []) as Fornecedor[]}
        os={os.map((o) => ({ id: o.id, n: o.n, saida: textoSaida(o, x.agora).replace(/^sai /, ""), marcada: noLote.has(o.id), corte: dentroDoCorte(o, x) }))}
        atende={lote ? atendidas(lote) : []}
        pediuHoje={hoje} valorOs={soma(false)} valorEstoque={soma(true)} limite={LIMITE_ESTOQUE} gestor={d.eu.perfil === "gestor"} />
    </Tela>
  );
}
