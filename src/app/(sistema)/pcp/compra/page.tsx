import type { Metadata } from "next";
import { clienteAdmin } from "@/lib/supabase/admin";
import { carregarDivergencias, carregarLotes, freteDaLoja, pediuHoje, regraDeCompra, regraDoLote, type Fornecedor, type Lote } from "@/lib/compras-servidor";
import { atende, chegaTarde, cobertura, comFrete, dividir, LIMITE_ESTOQUE, melhor, ninguemTem, niveis, porQueNao, previsaoDeSaida, pronta, soTem, valorDaLinha } from "@/lib/compras";
import { dentroDoCorte, porSaida, textoSaida } from "@/lib/oficina";
import { dadosDoSetor, Tela } from "../comum";
import { Compra, type LinhaVista } from "./Compra";

export const maxDuration = 180; // a IA lê fotos e áudios do fornecedor
export const metadata: Metadata = { title: "PCP · Lista de compra" };

export default async function PaginaCompra({ searchParams }: { searchParams: Promise<{ lote?: string }> }) {
  const pedido = Number((await searchParams).lote);
  const d = await dadosDoSetor(), { of } = d, x = of.entrada;
  const [lidos, forn, hoje, frete] = of.semSql || of.erro ? [[] as Lote[], { data: [] }, [] as string[], 0] : await Promise.all([
    carregarLotes(), clienteAdmin().from("fornecedores").select("nome, contato, canal").eq("ativo", true).order("nome"), pediuHoje(clienteAdmin()), freteDaLoja(),
  ]);
  const r = regraDeCompra(of, frete), lotes = lidos.map((l) => (l.situacao === "cotando" ? { ...l, linhas: comFrete(l.linhas, regraDoLote(r, l)) } : l));
  const lote = lotes.find((l) => l.id === pedido) ?? lotes.findLast((l) => l.situacao === "cotando") ?? lotes.at(-1) ?? null;
  const divergencias = lote && (lote.situacao === "comprado" || lote.situacao === "fim") ? await carregarDivergencias(lote) : [];
  const linhas = lote?.linhas ?? [], rl = lote ? regraDoLote(r, lote) : r;
  // De quem comprar e quanto: a mesma peça pode vir de dois fornecedores.
  const parcial = (l: (typeof linhas)[number]) => {
    const d = dividir(l, r);
    return { partes: d.partes.map((p) => ({ item: p.item.id, fornecedor: p.fornecedor, qtd: p.qtd, valor: p.qtd * p.preco })), sobras: d.sobra.map((x) => ({ item: x.item.id, qtd: x.qtd })), motivo: porQueNao(l, rl) };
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
    return x.os.filter((o) => ids.has(o.id)).sort(porSaida).map((o) => ({ id: o.id, n: o.n, maq: o.maq, saida: previsaoDeSaida(o), sacola: o.pecas.filter((p) => p.sit === "ok").map((p) => p.nome), bolsa: o.sacola, dentro: o.pecas.some((p) => p.tem > 0), ...atende(o, chaves.get(o.id), l.situacao === "cotando" || l.situacao === "marcus") }));
  };
  const soma = (e: boolean) => vista.filter((l) => l.estoque === e && l.pronta).reduce((s, l) => s + l.valor, 0);
  return (
    <Tela setor="pcp" titulo="Lista de compra" dados={d}>
      <Compra key={lote?.id ?? 0} lotes={lotes.map((l) => ({ id: l.id, situacao: l.situacao, urgente: l.urgente, os: [...new Set(l.itens.map((i) => i.n).filter((n): n is string => Boolean(n)))], atende: l.situacao === "fim" ? [] : atendidas(l) }))}
        lote={lote ? { id: lote.id, situacao: lote.situacao, urgente: lote.urgente, motivo: lote.motivo, fretes: lote.fretes, itens: lote.itens } : null} linhas={vista} fornecedores={(forn.data ?? []) as Fornecedor[]}
        os={os.map((o) => ({ id: o.id, n: o.n, saida: textoSaida(o, x.agora).replace(/^sai /, ""), marcada: noLote.has(o.id), corte: dentroDoCorte(o, x) }))}
        atende={lote ? atendidas(lote) : []} divergencias={divergencias}
        pediuHoje={hoje} valorOs={soma(false)} valorEstoque={soma(true)} limite={LIMITE_ESTOQUE} frete={frete} gestor={d.eu.perfil === "gestor"} />
    </Tela>
  );
}
