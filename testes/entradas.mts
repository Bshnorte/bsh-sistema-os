import assert from "node:assert/strict";
import { deveCobrar, emConserto, jaBaixou, lerSaldos, textoCobrar, textoEntrada, textoSaidaBling } from "../src/lib/entradas.ts";
import { livre, textoEstoqueLivre, type Reserva } from "../src/lib/reservas.ts";

const a = (id: number, qtd: number, base: number | null, visto = base, chave = "X", conta = true) => ({ id, chave, qtd, base, visto, conta });
const le = (l: ReturnType<typeof a>[], saldo: number) => lerSaldos(l, new Map([["X", saldo]]));
// O saldo sobe a quantidade comprada: entrou.
assert.equal(le([a(1, 2, 1)], 3)[0].feita, true);
assert.equal(le([a(1, 2, 1)], 2)[0].feita, false);
assert.equal(le([a(1, 1, null)], 9)[0].feita, false, "primeira leitura é só o ponto de partida");
// Duas OS com a mesma peça: uma unidade serve só a primeira, e a mesma unidade não conta de novo depois.
const dois = le([a(1, 1, 0), a(2, 1, 0)], 1);
assert.deepEqual(dois.map((x) => x.feita), [true, false]);
assert.equal(le([a(2, 1, dois[1].base)], 1)[0].feita, false);
assert.equal(le([a(2, 1, dois[1].base)], 2)[0].feita, true);
assert.deepEqual(le([a(1, 1, 0), a(2, 1, 0)], 2).map((x) => x.feita), [true, true]);
// Venda antes da entrada: a conta recomeça do saldo menor.
const vendeu = le([a(1, 1, 3)], 2)[0];
assert.deepEqual([vendeu.feita, vendeu.base, vendeu.caiu], [false, 2, true]);
assert.equal(le([a(1, 1, vendeu.base)], 3)[0].feita, true);
// Peça a caminho só acompanha. Sem cadastro no Bling vale zero, e o cadastro com saldo é a entrada.
assert.equal(le([a(1, 1, 0, 0, "X", false)], 5)[0].feita, false);
// Duas compras da mesma peça: a entrada da primeira não conta para a que ainda vem, esteja antes ou depois na lista.
{
  const x = { id: 1, chave: "X", qtd: 3, base: 5, visto: 5, conta: true }, y = { id: 2, chave: "X", qtd: 1, base: 5, visto: 5, conta: true }, z = { ...y, id: 3, conta: false };
  const r = lerSaldos([x, y, z], new Map([["X", 6]]));
  assert.deepEqual(r.map((i) => [i.feita, i.base]), [[false, 6], [true, 5], [false, 6]]);
}
assert.equal(lerSaldos([a(1, 1, null)], new Map())[0].base, 0);
// Saída: só pede quando não há sinal de baixa.
assert.ok(emConserto("Consertar equipamento") && emConserto("Serviço concluído") && !emConserto("Aprovada") && !emConserto("Finalizada sem conserto") && !emConserto("Impedida"));
const b = { lancada: false, visto: 0, caiu: null, oficina: "2026-12-26T14:00:00Z" };
assert.equal(jaBaixou(b), false);
assert.equal(jaBaixou({ ...b, visto: -1 }), true);
assert.equal(jaBaixou({ ...b, lancada: true }), true);
assert.equal(jaBaixou({ ...b, caiu: "2026-12-26T14:06:00Z" }), true);
assert.equal(jaBaixou({ ...b, caiu: "2026-12-24T14:06:00Z" }), false, "queda de outro dia é venda");
// Cobrança: 2 dias depois de chegar, e de novo 2 dias depois da última.
const agora = Date.parse("2026-12-28T12:00:00Z");
assert.equal(deveCobrar("2026-12-26T12:00:00Z", null, agora), true);
assert.equal(deveCobrar("2026-12-27T12:00:00Z", null, agora), false);
assert.equal(deveCobrar("2026-12-20T12:00:00Z", "2026-12-27T12:00:00Z", agora), false);
const p = { codigo: "999-001", nome: "Escova", qtd: 2, preco: 18, n: "95900" };
assert.match(textoEntrada("Loja A", [p]), /Loja A está na loja[\s\S]*999-001 Escova, 2 un\., OS 95900[\s\S]*Total R\$\s36,00/);
assert.doesNotMatch(textoCobrar("Loja A", [p], 2), /R\$/, "o PCP não recebe valor");
assert.match(textoSaidaBling(p), /OS 95900/);
assert.ok(textoEntrada("F".repeat(60), Array.from({ length: 40 }, () => ({ ...p, codigo: "1".repeat(20), nome: "N".repeat(90) }))).length <= 1000);
// Busca: sem entrada aparece e não desconta.
const r: Reserva = { sacola: 4, n: "1", maq: "M", saida: null, qtd: 1, origem: "Compra Loja A", conta: false, entrada: "nota" };
assert.equal(livre(1, [r]), 1);
assert.equal(textoEstoqueLivre(1, [r]), "1, 1 livre, S4/1 sem nota");
console.log("entradas ok");
