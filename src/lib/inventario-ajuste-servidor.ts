import "server-only";
import { blingEscrever, blingGet, ErroBling } from "@/lib/bling";
import type { Ajustes } from "@/lib/inventario";
import { rpc } from "@/lib/inventario-servidor";

// A ÚNICA parte do inventário que escreve no Bling: um código por vez, só do que o gestor marcou e confirmou na tela.
// Grava a DIFERENÇA (entrada ou saída), nunca o saldo inteiro: se a loja vender no mesmo instante, a conta continua certa.
// Cada envio é anotado antes de sair; o que cair no meio fica "incerto", trava o código e nunca é repetido sozinho.

type Saldos = { data?: { produto?: { id: number }; saldoFisicoTotal?: number; depositos?: { id: number; saldoFisico?: number }[] }[] };
export type ResultadoAjuste = { ok?: true; erro?: string; antes?: number; depois?: number };

export const lerAjustes = (sessao: number) => rpc<Ajustes>("ajuste_lista", { p_sessao: sessao });

let deposito: { id: number; em: number } | null = null;
async function depositoPadrao(): Promise<number> {
  if (deposito && Date.now() - deposito.em < 600_000) return deposito.id;
  const r = await blingGet<{ data?: { id: number; padrao?: boolean }[] }>("/depositos", { limite: 100, pagina: 1 });
  const d = (r.data ?? []).find((x) => x.padrao);
  if (!d) throw new Error("Não achei o depósito padrão no Bling.");
  deposito = { id: Number(d.id), em: Date.now() };
  return deposito.id;
}

/** `desfaz` = id do ajuste a voltar; sem ele, `dif` é a diferença que estava na tela do gestor. */
export async function ajustar(eu: string, sessao: number, produto: number, dif: number, desfaz: number | null): Promise<ResultadoAjuste> {
  const l = await lerAjustes(sessao);
  const x = desfaz ? l.feitos.find((f) => f.id === desfaz && f.produto === produto) : l.faltam.find((f) => f.produto === produto);
  if (!x) return { erro: "AJUSTE_MUDOU" };
  const q = desfaz ? -x.dif : dif, dep = desfaz && "deposito" in x ? x.deposito : await depositoPadrao();
  const s = (await blingGet<Saldos>("/estoques/saldos", { "idsProdutos[]": [String(x.bling)] })).data?.find((p) => Number(p.produto?.id) === x.bling);
  if (typeof s?.saldoFisicoTotal !== "number") return { erro: "SEM_SALDO" };
  const antes = s.saldoFisicoTotal, noDeposito = Number(s.depositos?.find((d) => Number(d.id) === dep)?.saldoFisico ?? 0);
  // Saída maior do que o depósito tem deixaria saldo negativo.
  if (q < 0 && noDeposito + q < 0) return { erro: "FALTA_NO_DEPOSITO" };
  const a = await rpc<{ erro?: string; id?: number }>("ajuste_abrir", { p_usuario: eu, p_sessao: sessao, p_produto: produto, p_dif: q, p_antes: antes, p_deposito: dep, p_desfaz: desfaz });
  if (!a.id) return { erro: a.erro ?? "DADOS" };
  const fim = (situacao: string, estoque: number | null, motivo: string) => rpc<{ erro?: string }>("ajuste_fechar", { p_usuario: eu, p_id: a.id, p_situacao: situacao, p_estoque: estoque, p_motivo: motivo });
  let estoque: number | null;
  try {
    const r = await blingEscrever<{ data?: { id?: number } }>("POST", "/estoques", { produto: { id: x.bling }, deposito: { id: dep }, operacao: q > 0 ? "E" : "S", quantidade: Math.abs(q), observacoes: `${desfaz ? "Volta do ajuste" : "Ajuste"} do inventário ${sessao} pelo sistema (registro ${a.id})` });
    estoque = r.json?.data?.id ?? null;
  } catch (e) {
    const incerto = !(e instanceof ErroBling) || e.codigo === "INCERTO";
    await fim(incerto ? "incerto" : "recusado", null, e instanceof ErroBling && e.codigo === "SEM_PERMISSAO" ? "O Bling não deixou o sistema lançar estoque." : e instanceof Error ? e.message : "");
    return { erro: incerto ? "INCERTO" : "RECUSADO" };
  }
  // Se este registro falhar, a linha fica "enviando", que trava o código: ninguém lança duas vezes.
  await fim("feito", estoque, "");
  return { ok: true, antes, depois: antes + q };
}
