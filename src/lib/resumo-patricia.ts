import "server-only";
import { clienteAdmin } from "@/lib/supabase/admin";
import { produtosPorCodigo } from "@/lib/cotacao-servidor";
import { reais } from "@/lib/compras";
import { chaveCodigo } from "@/lib/makita";
import { avisarEquipe } from "@/lib/oficina-servidor";
import { falta, faltam, numero, type Os } from "@/lib/oficina";

/** Resumo para a Patricia: tudo o que foi na sacola, valor e onde comprou; o que não tem saldo em destaque. `baixada` = a peça já saiu do saldo. */
export async function resumoParaPatricia(o: Pick<Os, "id" | "n" | "pecas">, baixada = false): Promise<void> {
  if (!o.pecas.length) return;
  const admin = clienteAdmin();
  const { data } = await admin.from("oficina_pecas").select("*").eq("bling_id", o.id).eq("situacao", "ok");
  const m = new Map((data ?? []).map((x) => [x.chave as string, x]));
  const { data: compradas } = await admin.from("compras_itens").select("chave, qtd, preco, fornecedor, compras_entradas!inner(situacao)").eq("bling_id", o.id).eq("situacao", "chegou").order("chegou_em", { ascending: false });
  type Comprada = { chave: string; qtd: number; preco: number | null; fornecedor: string | null; compras_entradas: { situacao: string } | { situacao: string }[] };
  const compras = new Map<string, Comprada[]>();
  for (const c of (compradas ?? []) as unknown as Comprada[]) compras.set(c.chave, [...(compras.get(c.chave) ?? []), c]);
  const entradaDe = (c: Comprada | undefined) => c && [c.compras_entradas].flat()[0]?.situacao;
  const prod = await produtosPorCodigo([...new Set(o.pecas.flatMap((p) => [p.usado, p.codigo]).filter((c): c is string => Boolean(c)))]).catch(() => null);
  let total = 0;
  // Parte do estoque e parte comprada: uma linha para cada origem.
  const partes = o.pecas.filter((p) => m.has(p.chave)).flatMap((p) => {
    const x = m.get(p.chave)!, estoque = x.guardada == null ? 0 : Math.min(p.qtd, Number(x.guardada));
    // Comprada em mais de um fornecedor: uma linha para cada um.
    const deCompra = (qtd: number) => {
      const l = String(x.origem ?? "").startsWith("Compra") ? compras.get(p.chave) ?? [] : [];
      if (l.length < 2) return [{ p, x, qtd, saldo: p.qtd, e: entradaDe(l[0]) }];
      let resto = qtd;
      return l.flatMap((c) => { const q = Math.min(resto, Number(c.qtd)); resto = falta({ qtd: resto, tem: q }); return q > 0 ? [{ p, x: { ...x, origem: `Compra ${c.fornecedor}`, preco: c.preco }, qtd: q, saldo: p.qtd, e: entradaDe(c) }] : []; });
    };
    if (!estoque) return deCompra(p.tem);
    const doEstoque = { p: { ...p, usado: null }, x: { ...x, origem: "Estoque", preco: null }, qtd: estoque, saldo: estoque, e: undefined }, resto = falta({ qtd: p.tem, tem: estoque });
    return x.origem === "Estoque" || !resto ? [doEstoque] : [doEstoque, ...deCompra(resto)];
  });
  const linhas = partes.map(({ p, x, qtd, saldo, e }) => {
    const b = prod?.get(chaveCodigo(p.usado || p.codigo)), hunter = String(x.origem ?? "").startsWith("Hunter");
    const unit = hunter ? 0 : x.preco != null ? Number(x.preco) : b?.custo ?? null;
    total += (unit ?? 0) * qtd;
    // Código que o Bling não tem: primeiro o cadastro, depois a entrada (gestor, 25/12).
    // A entrada da compra tem aviso próprio, que se encerra sozinho: aqui só informa (gestor, 26/12).
    if (e) return `${p.usado || p.codigo || p.nome}, ${numero(qtd)} un., ${unit == null ? "sem custo no Bling" : reais(unit)}, ${x.origem}${e === "sem_nota" ? ": sem nota, o PCP está cobrando" : e === "falta" ? ": nota na loja, falta a entrada" : ""}`;
    const aviso = hunter ? "USADA, SEM NOTA" : prod && !b ? "CADASTRAR NO BLING" : prod && !baixada && (b?.saldo ?? 0) < saldo ? (String(x.origem ?? "").startsWith("Compra") ? "DAR ENTRADA" : "ACERTAR SALDO") : "";
    return `${aviso ? "⚠ " : ""}${p.usado || p.codigo || p.nome}, ${numero(qtd)} un., ${unit == null ? "sem custo no Bling" : reais(unit)}, ${x.origem ?? "Estoque"}${aviso ? `: ${aviso}` : ""}`;
  });
  const chega = faltam(o);
  if (chega.length) linhas.push(`Ainda vai chegar: ${chega.map((p) => `${p.codigo || p.nome}, ${numero(falta(p))} un.`).join("; ")}`);
  linhas.push(`Total ${reais(total)}`);
  // A Chavinha aceita até 1000 letras por mensagem: lista grande vai em partes.
  let parte = `OS ${o.n} foi para a oficina. Peças:`;
  for (const l of linhas) {
    if (parte.length + l.length > 950) { await avisarEquipe("patricia", parte, { os: o.n }); parte = `OS ${o.n}, continuação:`; }
    parte += `\n${l}`;
  }
  await avisarEquipe("patricia", parte, { os: o.n });
}
