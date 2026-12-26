import assert from "node:assert/strict";
import { pecaNoTexto, palavrasDaPeca, servePeca } from "../src/lib/chavinha-estoque.ts";
import { lerInterpretacao } from "../src/lib/chavinha-ia.ts";
import { textoWhatsApp, type ItemCotacao } from "../src/lib/cotacao.ts";
import { situacaoDaLinha } from "../src/lib/makita.ts";
import { avisoReserva, livre, maisPrazoAntes, noSaldo, textoReservas, type Reserva, textoEstoqueLivre } from "../src/lib/reservas.ts";

const r = (sacola: number | null, n: string, qtd = 1, conta = true): Reserva => ({ sacola, n, maq: "M", saida: null, qtd, origem: "Estoque", conta });

// O caso do gestor: 1 no estoque, e está na sacola.
assert.equal(textoEstoqueLivre(1, [r(4, "95900")]), "1, nenhuma livre, S4/1");
assert.equal(textoEstoqueLivre(12, [r(2, "1", 2), r(9, "2")]), "12, 9 livres, S2/2 S9/1");
assert.equal(textoEstoqueLivre(2, [r(null, "3")]), "2, 1 livre, oficina/1");
assert.equal(textoEstoqueLivre(3, undefined), "3");
assert.equal(textoEstoqueLivre(null, [r(4, "1")]), "–");
// Para a própria OS, a peça da sacola dela está garantida.
assert.equal(livre(1, [r(4, "95900")], "95900"), 1);
// Nunca inventa saldo negativo, mas mostra o que o Bling já tem negativo.
assert.equal(livre(0, [r(4, "1")]), 0);
assert.equal(livre(-2, [r(4, "1")]), -2);
// Já baixada ou do Hunter: aparece e não desconta.
assert.equal(livre(1, [r(4, "1", 1, false)]), 1);
for (const s of ["Aprovada", "Aguardando componentes", "Em aberto", "Impedida", "Não aprovada", "Finalizada sem conserto"]) assert.equal(noSaldo(s, "Estoque"), true, s);
for (const s of ["consertar equipamento", "Em andamento", "Serviço concluído", "Finalizada"]) assert.equal(noSaldo(s, "Estoque"), false, s);
assert.equal(noSaldo("Aprovada", "Hunter OS 90000"), false);
// Várias sacolas: a de entrega mais distante primeiro; sem data depois; na oficina por último.
const em = (sacola: number | null, saida: string | null) => ({ ...r(sacola, String(sacola)), saida });
assert.equal(textoReservas([em(2, "2026-12-28"), em(null, "2027-02-01"), em(5, null), em(9, "2027-01-04"), em(7, "2026-12-29"), em(3, "2026-12-29")].sort(maisPrazoAntes)), "S9/1 S3/1 S7/1 S2/1 S5/1 oficina/1");
// Venda: avisa e diz de quem é.
assert.equal(avisoReserva("ESCOVA", 1, 1, [r(4, "95900")]), "ESCOVA: nenhuma livre. Separada para OS 95900 (S4/1).");
assert.equal(avisoReserva("ESCOVA", 1, 2, [r(4, "95900")]), "");
assert.equal(avisoReserva("ESCOVA", 5, 2, undefined), "");
const item = { chave: "AB1", codigo: "AB-1", nome: "ESCOVA", marca: "Bosch", tipo: "Peça", origem: "", posicao: null, codigoAntigo: null, quantidade: 1, precoBling: 10, saldoBling: 1, custo: null, origemCusto: null, saldoMakita: null, idBling: 1 } as ItemCotacao;
assert.match(textoWhatsApp([item], new Date()), /pronta entrega/);
assert.match(textoWhatsApp([item], new Date(), null, { AB1: [r(4, "1")] }), /sob encomenda/);
assert.equal(situacaoDaLinha(true, 1, 1, 1, 0).s, "tem");
assert.equal(situacaoDaLinha(true, 2, 1, 1, 0).texto, "Falta 1");
assert.equal(situacaoDaLinha(true, 1, 0, 0).s, "sem");
// Chavinha: só o que é claramente estoque; OS, cliente e situação seguem para as outras consultas.
assert.equal(pecaNoTexto("tem 643563-9?"), "643563-9");
assert.equal(pecaNoTexto("1617000525 tem?"), "1617000525");
assert.equal(pecaNoTexto("tem escovas da serra mármore no estoque?"), "escova serra marmore");
assert.equal(pecaNoTexto("em qual sacola está o rolamento 607?"), "rolamento 607");
for (const t of ["como está a 95078", "OS sem peça no estoque", "Esperando peça", "o que sai amanhã", "máquinas do Jonathan", "quanto temos no estoque?"]) assert.equal(pecaNoTexto(t), null, t);
assert.ok(servePeca({ codigo: "X", nome: "ESCOVA DE CARVÃO SERRA MÁRMORE" }, palavrasDaPeca("escovas serra marmore")));
assert.deepEqual(lerInterpretacao('{"tipo":"estoque","peca":"escova da 4100"}', ""), { tipo: "estoque", peca: "escova 4100" });
assert.equal(lerInterpretacao('{"tipo":"estoque","peca":""}', ""), null);
console.log("reservas ok");
