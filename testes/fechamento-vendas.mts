// Vendas em andamento: limpeza do que vem da tela, dia de voltar, filas, perda. Dados FICTÍCIOS.
// Uso: node --experimental-strip-types testes/fechamento-vendas.mts
import { atualizarItens, conferirPerda, conferirRetorno, diaDoCodigo, filasDeVendas, limparDados, resumoDaVenda, totalDaVenda } from "../src/lib/fechamento-vendas.ts";
import type { ItemCotacao } from "../src/lib/cotacao.ts";
let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const item = (chave: string, preco: number, x: Partial<ItemCotacao> = {}): ItemCotacao => ({ chave, codigo: chave, nome: `Item ${chave}`, marca: "Bosch", tipo: "Máquina", origem: "Bling", quantidade: 1, precoBling: preco, saldoBling: 3, custo: preco / 2, origemCusto: "bling", saldoMakita: null, idBling: 10, ...x });

const d = limparDados({ cliente: { blingId: 7, nome: "  Cliente   Teste ", celular: "(92) 99998-0001" }, vendedor: 5, itens: [item("A", 100, { quantidade: 2 }), item("A", 1), item("B", 50, { quantidade: 0 }), { ...item("C", 30), negociado: -5, invasor: "x" } as ItemCotacao] });
ok(d.cliente?.nome === "Cliente Teste" && d.cliente.celular === "92999980001", "limpa o cliente");
ok(d.itens.map((i) => i.chave).join() === "A,C" && !("invasor" in d.itens[1]) && d.itens[1].negociado === null, "tira repetido, quantidade zero, campo estranho e preço negativo");
ok(limparDados(null).itens.length === 0 && limparDados({ cliente: { blingId: 0, nome: "x", celular: "" } }).cliente === null, "vazio não quebra");
ok(totalDaVenda(d.itens) === 230 && resumoDaVenda(d.itens) === "Item A e mais 1" && resumoDaVenda([]) === "Sem produtos ainda", "total e resumo");

const hoje = "2026-12-28", feriados = new Set(["2027-01-01"]);
const r = conferirRetorno({ dia: "2026-12-30", segura: "Preço", obs: " liga   cedo " }, hoje, feriados);
ok(r.ok && r.segura === "Preço" && r.obs === "liga cedo", "retorno com o que segura a venda");
ok([{ dia: "" }, { dia: hoje }, { dia: "2027-01-01" }, { dia: "2027-01-03" }, { dia: "2026-13-40" }, { dia: "2029-01-02" }].every((p) => !conferirRetorno(p, hoje, feriados).ok), "recusa sem dia, hoje, feriado, domingo, dia que não existe e longe demais");
ok(conferirPerda("Preço", "").ok && !conferirPerda("Outro", " ").ok && !conferirPerda("x", "").ok, "perda pede motivo");

const v = (id: number, total: number, volta?: string, situacao: "aberta" | "perdida" = "aberta") => ({ id, total, situacao, contatos: volta ? [{ id: 1, segura: null, obs: null, volta, quem: "", quando: "" }] : [] });
const f = filasDeVendas([v(1, 10), v(2, 90), v(3, 5, "2026-12-28"), v(4, 5, "2026-12-26"), v(5, 5, "2027-01-04"), v(6, 1, "2026-12-29"), v(7, 1, undefined, "perdida")], hoje);
ok(f.hoje.map((x) => x.id).join() === "4,3,2,1" && f.voltam.map((x) => x.id).join() === "6,5", "atrasada primeiro, depois a de maior valor; perdida fora");

const a = atualizarItens([item("A", 100, { quantidade: 3, negociado: 90 }), item("Z", 5)], [item("A", 120, { saldoBling: 0 })]);
ok(a[0].precoBling === 120 && a[0].saldoBling === 0 && a[0].quantidade === 3 && a[0].negociado === 90 && a[1].precoBling === 5, "atualiza preço e saldo sem mexer no combinado");
ok(diaDoCodigo("COT-261224-AB2C") === "2026-12-24" && diaDoCodigo("x") === null, "dia da cotação pelo código");
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
