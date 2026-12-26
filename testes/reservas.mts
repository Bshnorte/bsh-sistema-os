import assert from "node:assert/strict";
import { textoWhatsApp, type ItemCotacao } from "../src/lib/cotacao.ts";
import { situacaoDaLinha } from "../src/lib/makita.ts";
import { avisoReserva, livre, noSaldo, type Reserva, textoEstoqueLivre } from "../src/lib/reservas.ts";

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
console.log("reservas ok");
