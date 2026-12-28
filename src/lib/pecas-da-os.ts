import { chaveCodigo } from "./makita.ts";
import { numero, situacaoDaPeca, unidadesNaSacola, type Peca } from "./oficina.ts";

// As peças de cada OS com a situação da sacola e da compra. Só contas: sem banco e sem tela, para testar.
// A Oficina, o PCP e a janela da sacola no Painel do comercial usam a mesma conta.

type Linha = Record<string, unknown>;

/** Junta as peças repetidas da OS e dá uma chave que não muda quando o Bling reordena os itens. */
export const chaveDaPeca = (codigo: string | null, nome: string | null) =>
  (chaveCodigo(codigo ?? "") || (nome ?? "").toUpperCase().replace(/\s+/g, " ").trim() || "SEM-CODIGO").slice(0, 80);

/** itens = `os_bling_itens` (só peças), estados = `oficina_pecas`, compras = `compras_itens` em andamento. */
export function montarPecas(itens: Linha[], estados: Linha[], compras: Linha[]): Map<number, Map<string, Peca>> {
  const mEstado = new Map(estados.map((e) => [`${e.bling_id}|${e.chave}`, e]));
  // Compra em partes: vale a que está mais atrás (cotando, depois com o Marcus), porque é ela que segura a peça.
  const mCompra = new Map<string, Linha>(), caminho = new Map<string, number>(), FASE = ["cotando", "marcus", "comprada"];
  for (const c of compras) {
    const k = `${c.bling_id}|${c.chave}`, ja = mCompra.get(k);
    if (!ja || FASE.indexOf(String(c.situacao)) < FASE.indexOf(String(ja.situacao))) mCompra.set(k, c);
    if (c.situacao === "comprada") caminho.set(k, (caminho.get(k) ?? 0) + Number(c.qtd));
  }
  const pecasDe = new Map<number, Map<string, Peca>>();
  for (const i of itens) {
    const id = Number(i.os_bling_id), chave = chaveDaPeca(i.codigo as string, i.nome as string);
    const m = pecasDe.get(id) ?? new Map<string, Peca>();
    pecasDe.set(id, m);
    const ja = m.get(chave);
    if (ja) { ja.qtd += Number(i.quantidade ?? 1) || 1; continue; }
    const e = mEstado.get(`${id}|${chave}`), c = mCompra.get(`${id}|${chave}`);
    m.set(chave, {
      chave, codigo: String(i.codigo ?? "").trim(), nome: String(i.nome ?? "").trim() || "Peça sem nome", qtd: Number(i.quantidade ?? 1) || 1,
      tem: 0, sit: c ? (c.situacao as Peca["sit"]) : e ? "falta" : "",
      origem: (e?.origem as string) ?? null, usado: ((e?.codigo_usado ?? c?.codigo_usado) as string) ?? null,
      lote: c ? Number(c.lote_id) : null, chega: c?.situacao === "comprada" ? ((c.prazo as string) ?? null) : null,
      ...(c?.situacao === "comprada" && c.fornecedor ? { fornecedor: String(c.fornecedor), pedida: Boolean(c.pedido_em) } : {}),
      ...(caminho.has(`${id}|${chave}`) ? { caminho: caminho.get(`${id}|${chave}`) } : {}),
      ...(e?.recebida != null || (caminho.has(`${id}|${chave}`) && c?.situacao !== "comprada") ? { dividida: true } : {}),
    });
  }
  // Só depois de somar as linhas repetidas se sabe se a quantidade na sacola basta.
  for (const [id, m] of pecasDe) for (const p of m.values()) {
    p.tem = unidadesNaSacola(mEstado.get(`${id}|${p.chave}`), p.qtd);
    if (p.tem >= p.qtd) { p.sit = "ok"; p.lote = null; p.chega = null; }
  }
  return pecasDe;
}

/** A sacola de uma OS para consulta (Painel do comercial, gestor em 27/12/2026). Sem valores. */
export type SacolaDaOs = {
  /** Vazio quando o número já ficou livre. */
  sacola: number | null;
  dentro: { chave: string; codigo: string; nome: string; qtd: string; detalhe: string }[];
  faltam: { chave: string; codigo: string; nome: string; qtd: string; detalhe: string }[];
};

export function montarSacola(sacola: number | null, pecas: Peca[], estados: Linha[]): SacolaDaOs {
  const linha = (p: Peca, qtd: string, detalhe: string) => ({ chave: p.chave, codigo: p.usado || p.codigo, nome: p.nome, qtd, detalhe });
  const daOs = new Set(pecas.map((p) => p.chave));
  // A peça foi separada e depois tirada da OS no Bling: continua na sacola até o PCP desfazer.
  const sobrando = estados.filter((e) => e.situacao === "ok" && !daOs.has(String(e.chave)))
    .map((e) => ({ chave: String(e.chave), codigo: String(e.chave), nome: "Peça que saiu da OS no Bling", qtd: numero(unidadesNaSacola(e, Number(e.guardada ?? 1))), detalhe: "conferir com o PCP" }));
  return {
    sacola,
    dentro: [...pecas.filter((p) => p.tem > 0).map((p) => linha(p, p.tem < p.qtd ? `${numero(p.tem)} de ${numero(p.qtd)}` : numero(p.qtd), p.origem ?? "Estoque")), ...sobrando],
    faltam: pecas.filter((p) => p.sit !== "ok").map((p) => linha(p, numero(p.qtd - p.tem), situacaoDaPeca(p))),
  };
}
