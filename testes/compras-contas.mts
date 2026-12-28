import assert from "node:assert/strict";
import { buscasDe, diferenca, ligar, mesmoFornecedor, type Compra, type Conta } from "../src/lib/compras-contas.ts";

assert.ok(mesmoFornecedor("TV Lar", "TVLAR AGRO") && mesmoFornecedor("TV Lar", "TV LAR LTDA") && mesmoFornecedor("Makita", "MAKITA DO BRASIL"));
assert.ok(!mesmoFornecedor("ABA", "ABACAXI LTDA") && !mesmoFornecedor("Gama", "NOVA GAMA LTDA") && !mesmoFornecedor("Santos", "SANTOSUL LTDA"));
assert.deepEqual(buscasDe("TV Lar"), ["TV Lar", "TVLAR"]);

const compra = (lote: number, total: number | null, x: Partial<Compra> = {}): Compra => ({ lote, fornecedor: "Gama", dia: "2026-12-28", total, chegou: null, pecas: 1, recebidas: 0, os: [], ...x });
const conta = (id: number, valor: number, x: Partial<Conta> = {}): Conta => ({ id, contatoId: 1, vencimento: "2026-12-28", valor, paga: false, parcial: false, ...x });
const faz = (c: Compra[], k: Conta[], v: [number, number][] = []) => ligar(c, new Map([["Gama", k]]), v.map(([lote, id]) => ({ lote, fornecedor: "Gama", conta: id })));

let [r] = faz([compra(1, 100)], [conta(1, 100), conta(2, 70)]);
assert.deepEqual([r.estado, r.contas.map((k) => k.id), r.outras.length], ["aberta", [1], 0], "valor exato liga sozinho");
[r] = faz([compra(1, 100)], [conta(1, 100, { paga: true })]);
assert.equal(r.estado, "paga");
[r] = faz([compra(1, 100, { chegou: 60 })], [conta(1, 60)]);
assert.deepEqual([r.estado, diferenca(r)], ["aberta", -40], "bate com o que chegou, e diz o que falta");
[r] = faz([compra(1, 100)], [conta(1, 98), conta(2, 300)]);
assert.deepEqual([r.estado, r.outras.map((k) => k.id)], ["duvida", [1, 2]], "sem valor exato a pessoa escolhe, a mais parecida primeiro");
assert.equal(faz([compra(1, 100)], [conta(1, 100), conta(2, 100)])[0].estado, "duvida", "duas contas iguais: não adivinha");
assert.deepEqual(faz([compra(1, 100), compra(2, 100)], [conta(1, 100)]).map((x) => x.estado), ["duvida", "duvida"], "uma conta para duas compras iguais: não adivinha");
assert.equal(faz([compra(1, 100)], [conta(1, 100, { vencimento: "2026-12-20" })])[0].estado, "sem", "conta anterior à compra não serve");
assert.equal(faz([compra(1, 0)], [conta(1, 0)])[0].estado, "duvida", "valor zero não liga sozinho");
// A escolha vale primeiro, e a conta escolhida não serve a outra compra.
const dois = faz([compra(1, 98), compra(2, 100)], [conta(1, 100)], [[1, 1]]);
assert.deepEqual(dois.map((x) => [x.estado, x.amao]), [["aberta", true], ["sem", false]]);
assert.equal(diferenca(dois[0]), 2);
[r] = faz([compra(1, 100)], [conta(1, 40, { paga: true }), conta(2, 60)], [[1, 1], [1, 2]]);
assert.deepEqual([r.estado, diferenca(r), r.outras.length], ["aberta", 0, 0], "duas notas: só está paga com as duas pagas");
[r] = faz([compra(1, null)], [conta(1, 40)]);
assert.deepEqual([r.estado, diferenca(r)], ["duvida", 0], "peça sem preço: a pessoa escolhe");
[r] = faz([compra(1, 100)], [conta(1, 100)], [[1, 99]]);
assert.deepEqual([r.estado, r.amao], ["aberta", false], "conta escolhida e apagada no Bling: volta a procurar");
console.log("compras-contas: tudo certo");
