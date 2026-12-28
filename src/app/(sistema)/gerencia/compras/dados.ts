import "server-only";
import type { Condicao, EstoqueAvaliado, OsAvaliada, ParteAvaliada, PecaAvaliada } from "@/lib/aprovacao";
import { chegadaPrevista, chegaTarde, freteDe, minutosDoPrazo, previsaoDeSaida, reais, type ItemCompra } from "@/lib/compras";
import { carregarLotes, freteDaLoja, regraDeCompra, type Lote } from "@/lib/compras-servidor";
import { produtosPorCodigo } from "@/lib/cotacao-servidor";
import { chaveCodigo } from "@/lib/makita";
import { diaDe, limite, porSaida, quando, tempoMontar, type Os } from "@/lib/oficina";
import { carregarOficina, chaveDaPeca } from "@/lib/oficina-servidor";
import { lerPagamento } from "@/lib/painel";
import { clienteAdmin } from "@/lib/supabase/admin";

// Leitura da tela "Compras para aprovar". Quem chama já conferiu que é o gestor: aqui há venda, custo e margem.

export type Cotada = { nome: string; codigo: string; precos: { fornecedor: string; texto: string }[] };
export type ParaAprovar = {
  lote: number; urgente: boolean; /** Por que voltou depois de aprovada. */ porque: string | null; quem: string | null; enviado: string | null; decidaAte: string | null; semCusto: boolean;
  /** Agora, em milissegundos: base do vencimento de cada fornecedor. */
  agora: number; os: OsAvaliada[]; estoque: EstoqueAvaliado[]; condicoes: Condicao[]; cotacoes: Record<number, Cotada[]>;
};
export type Acompanhar = {
  lote: number; valor: number; chegou: number; decidido: string | null;
  fornecedores: { nome: string; pecas: string; valor: number; situacao: string }[]; os: { n: string; texto: string; pronta: boolean }[];
};

const hora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : null);
const un = (q: number) => `${String(q).replace(".", ",")} un.`;

export async function contarParaAprovar(): Promise<number> {
  const { count } = await clienteAdmin().from("compras_lotes").select("id", { count: "exact", head: true }).eq("situacao", "marcus");
  return count ?? 0;
}

export async function carregarCompras(pedido?: number): Promise<{ esperando: { id: number; urgente: boolean }[]; avaliar: ParaAprovar | null; acompanhar: Acompanhar[]; erro: string | null }> {
  const [of, lotes] = await Promise.all([carregarOficina(), carregarLotes()]);
  if (of.semSql || of.erro) return { esperando: [], avaliar: null, acompanhar: [], erro: of.erro ?? "Falta rodar o SQL da Oficina no Supabase." };
  const espera = lotes.filter((l) => l.situacao === "marcus").sort((a, b) => Number(b.urgente) - Number(a.urgente) || a.id - b.id);
  const lote = espera.find((l) => l.id === pedido) ?? (pedido && lotes.some((l) => l.id === pedido) ? null : espera[0]) ?? null;
  const { data: metas } = await clienteAdmin().from("compras_lotes").select("id, enviado_em, decidido_em, usuarios!compras_lotes_enviado_por_fkey(nome)").in("id", lotes.map((l) => l.id));
  const meta = new Map((metas ?? []).map((m) => [Number(m.id), m as unknown as { enviado_em: string | null; decidido_em: string | null; usuarios: { nome: string } | null }]));
  return {
    erro: null, esperando: espera.map((l) => ({ id: l.id, urgente: l.urgente })),
    avaliar: lote ? { ...await avaliar(lote, of), quem: meta.get(lote.id)?.usuarios?.nome.split(" ")[0] ?? null, enviado: hora(meta.get(lote.id)?.enviado_em) } : null,
    acompanhar: lotes.filter((l) => l.situacao === "comprado" || (l.situacao === "fim" && l.id === pedido)).sort((a, b) => Number(b.id === pedido) - Number(a.id === pedido) || b.id - a.id).map((l) => acompanhar(l, of, hora(meta.get(l.id)?.decidido_em))),
  };
}

type Of = Awaited<ReturnType<typeof carregarOficina>>;
async function avaliar(l: Lote, of: Of): Promise<Omit<ParaAprovar, "quem" | "enviado">> {
  const admin = clienteAdmin(), r = regraDeCompra(of), { agora } = of.entrada, itens = l.itens.filter((i) => i.situacao === "marcus");
  const ids = [...new Set(itens.map((i) => i.os).filter((x): x is number => x != null))];
  const [vendasR, totaisR, ultimasR, fornR, frete] = await Promise.all([
    admin.from("os_bling_itens").select("os_bling_id, tipo, codigo, nome, quantidade, valor_unitario, desconto").in("os_bling_id", ids).limit(5000),
    admin.from("os_bling").select("bling_id, total, observacoes_internas").in("bling_id", ids),
    admin.from("compras_itens").select("codigo, codigo_usado, preco, decidido_em").in("situacao", ["comprada", "chegou"]).neq("lote_id", l.id).gt("preco", 0)
      .in("codigo", [...new Set(itens.map((i) => i.codigo))]).order("decidido_em", { ascending: false }).limit(1000),
    admin.from("fornecedores").select("nome, condicao, prazo_dias"), freteDaLoja(),
  ]);
  const erro = vendasR.error ?? totaisR.error ?? ultimasR.error ?? fornR.error;
  if (erro) throw new Error(erro.message);
  const vendas = vendasR.data ?? [], prod = await produtosPorCodigo(vendas.filter((v) => v.tipo === "peca").map((v) => String(v.codigo ?? ""))).catch(() => null);
  const ultima = (i: ItemCompra) => { const k = chaveCodigo(i.usado || i.codigo), u = (ultimasR.data ?? []).find((x) => chaveCodigo(String(x.codigo_usado || x.codigo)) === k); return u ? Number(u.preco) : null; };
  const parte = (i: ItemCompra): ParteAvaliada => ({
    id: i.id, fornecedor: i.hunterOs ? `Hunter, OS ${i.hunterN ?? "?"}` : i.fornecedor ?? "Sem fornecedor", qtd: i.qtd, preco: i.preco ?? 0,
    chega: i.hunterOs ? "já está na loja" : chegadaPrevista(i.prazo, agora), tarde: chegaTarde({ itens: [i] }, i.prazo, r).length > 0, ultima: i.hunterOs ? null : ultima(i),
  });

  // OS que saiu da programação (ou peça tirada dela no Bling) continua na tela, com aviso: nada some sem o gestor ver.
  const fora = (id: number) => ({ id, n: itens.find((i) => i.os === id)?.n ?? "?", maq: "", saida: null, minuto: null, pecas: [] });
  const os = ids.map((id) => of.entrada.os.find((o) => o.id === id) ?? fora(id)).sort((a, b) => porSaida(a as Os, b as Os)).map((o): OsAvaliada => {
    const minhas = itens.filter((i) => i.os === o.id), dela = vendas.filter((v) => Number(v.os_bling_id) === o.id).map((v) => ({ v, qtd: Number(v.quantidade) || 1, unit: Number(v.valor_unitario ?? 0) * (1 - (Number(v.desconto) || 0) / 100) }));
    // Desconto dado na OS inteira: divide por igual entre peças e mão de obra.
    const cheio = dela.reduce((s, x) => s + x.unit * x.qtd, 0), total = Number(totaisR.data?.find((t) => Number(t.bling_id) === o.id)?.total), fator = total > 0 && total < cheio ? total / cheio : 1;
    const pago = lerPagamento(totaisR.data?.find((t) => Number(t.bling_id) === o.id)?.observacoes_internas);
    const pecas = o.pecas.map((p): PecaAvaliada => {
      const v = dela.filter((x) => x.v.tipo === "peca" && chaveDaPeca(x.v.codigo as string, x.v.nome as string) === p.chave), q = v.reduce((s, x) => s + x.qtd, 0);
      const partes = minhas.filter((i) => i.chave === p.chave).map(parte);
      return {
        chave: p.chave, codigo: p.codigo, nome: p.nome, qtd: p.qtd, tem: p.sit === "ok" || p.sit === "comprada" ? p.qtd : Math.min(p.qtd, p.tem + (p.caminho ?? 0)),
        venda: q > 0 ? (v.reduce((s, x) => s + x.unit * x.qtd, 0) / q) * fator : 0, custo: prod?.get(chaveCodigo(p.codigo))?.custo ?? null, partes,
      };
    });
    const sumiram = [...new Set(minhas.map((i) => i.chave))].filter((k) => !pecas.some((p) => p.chave === k)).map((k): PecaAvaliada => {
      const x = minhas.filter((i) => i.chave === k);
      return { chave: k, codigo: x[0].codigo, nome: x[0].nome, qtd: x.reduce((s, i) => s + i.qtd, 0), tem: 0, venda: 0, custo: null, partes: x.map(parte) };
    });
    pecas.push(...sumiram);
    return { id: o.id, n: o.n, maq: o.maq, saida: `saída ${previsaoDeSaida(o)}`, mao: dela.filter((x) => x.v.tipo !== "peca").reduce((s, x) => s + x.unit * x.qtd, 0) * fator, total: Number.isFinite(total) ? total : null, recebido: pago.pago, conferir: pago.conferir || (pago.pago > 0 && pago.osCitadas.some((n) => n !== o.n)), recusada: minhas.some((i) => i.recusadaEm), pecas, avisos: [...sumiram.map((p) => `${p.nome} não está mais nesta OS da programação. Confira a OS no Bling antes de comprar.`), ...avisosDe(l, minhas, r)] };
  });
  // Até quando pedir para a OS mais apertada ainda ficar pronta no prazo.
  const horas = itens.flatMap((i) => {
    const o = i.os == null ? null : r.os.get(i.os), lim = o ? limite(o, r.cal) : null, min = i.hunterOs ? null : minutosDoPrazo(i.prazo);
    const ate = o && lim != null && min != null ? lim - tempoMontar(o.porte, r.regras) - min : null;
    return ate != null && ate > agora ? [ate] : [];
  });
  const ate = horas.length ? Math.min(...horas) : null;
  return {
    agora: Date.now(), lote: l.id, urgente: l.urgente, porque: l.motivo, semCusto: !prod, os, decidaAte: ate != null && diaDe(ate) <= diaDe(agora) + 1 ? quando(ate, agora) : null,
    condicoes: (fornR.data ?? []).map((f) => ({ fornecedor: String(f.nome), condicao: f.condicao ?? null, dias: f.prazo_dias == null ? null : Number(f.prazo_dias), busca: freteDe({ frete, fretes: l.fretes }, String(f.nome)) })),
    estoque: itens.filter((i) => i.os == null).map((i) => ({ ...parte(i), codigo: i.usado || i.codigo, nome: i.nome })),
    cotacoes: Object.fromEntries(os.map((o) => [o.id, l.linhas.filter((x) => x.itens.some((i) => i.os === o.id)).map((x) => ({
      nome: x.nome, codigo: x.codigo, precos: x.cotacoes.map((c) => ({ fornecedor: c.fornecedor, texto: !c.respondido ? "não respondeu" : c.naoTem ? "não tem" : `${reais(c.preco ?? 0)}${c.qtdTem != null ? `, tem ${String(c.qtdTem).replace(".", ",")}` : ""}, ${c.prazo ?? "sem prazo"}` })),
    }))])),
  };
}

/** O que o gestor precisa saber da escolha: divisão, atraso e oferta mais barata que não serviu. */
function avisosDe(l: Lote, minhas: ItemCompra[], r: ReturnType<typeof regraDeCompra>): string[] {
  const a: string[] = [];
  for (const x of l.linhas) {
    const daqui = minhas.filter((i) => x.itens.some((y) => y.id === i.id) && !i.hunterOs);
    if (!daqui.length) continue;
    const quem = [...new Set(daqui.map((i) => i.fornecedor))];
    if (quem.length > 1) a.push(`${x.nome}: ${daqui.map((i) => `${un(i.qtd)} da ${i.fornecedor}`).join(" e ")}, porque um só não tinha tudo.`);
    if (daqui.some((i) => chegaTarde({ itens: [i] }, i.prazo, r).length)) a.push(`${x.nome} chega depois do prazo do cliente. Se aprovar, a Chavinha pede ao consultor para combinar outra data.`);
    const pago = Math.max(...daqui.map((i) => i.preco ?? 0)), barato = x.cotacoes.filter((c) => c.respondido && !c.naoTem && c.preco != null && c.preco < pago && !quem.includes(c.fornecedor)).sort((p, q) => p.preco! - q.preco!)[0];
    if (barato) a.push(`A ${barato.fornecedor} tem ${x.nome.toLowerCase()} por ${reais(barato.preco!)}, ${chegaTarde({ itens: daqui }, barato.prazo, r).length ? "mas chega depois do prazo" : barato.qtdTem != null && barato.qtdTem < x.qtd ? `mas só tem ${String(barato.qtdTem).replace(".", ",")}` : `chega em ${barato.prazo}, mas seria mais uma busca`}.`);
  }
  return a;
}

function acompanhar(l: Lote, of: Of, decidido: string | null): Acompanhar {
  const itens = l.itens.filter((i) => i.situacao === "comprada" || i.situacao === "chegou"), v = (x: ItemCompra[]) => x.reduce((s, i) => s + (i.preco ?? 0) * i.qtd, 0);
  const situacao = (x: ItemCompra[]) => { const falta = x.filter((i) => i.situacao === "comprada"); return !falta.length ? "chegou" : falta.some((i) => !i.pedidoEm && !i.hunterOs) ? "falta o Henrique fazer o pedido" : falta.length < x.length ? "chegou parte, o resto está a caminho" : "a caminho"; };
  return {
    lote: l.id, decidido, valor: v(itens), chegou: v(itens.filter((i) => i.situacao === "chegou")),
    fornecedores: [...new Set(itens.map((i) => i.fornecedor ?? "?"))].map((f) => { const x = itens.filter((i) => i.fornecedor === f); return { nome: f, valor: v(x), pecas: x.map((i) => `${i.nome}, ${un(i.qtd)}`).join("; "), situacao: situacao(x) }; }),
    os: of.entrada.os.filter((o) => itens.some((i) => i.os === o.id)).sort(porSaida).map((o) => { const ok = o.pecas.filter((p) => p.sit === "ok").length; return { n: o.n, pronta: ok === o.pecas.length, texto: `${ok} de ${o.pecas.length} na sacola, saída ${previsaoDeSaida(o)}` }; }),
  };
}
