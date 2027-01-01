import assert from "node:assert/strict";
import { PASSOS, campos, totais, comparar, caminho, laudoLongo, T2, conferir2, somaDaTela, T3, MARCA3, retrato } from "../src/lib/teste-gravacao.ts";
for (const p of PASSOS) assert.deepEqual(comparar(p.estado, null, campos(p.estado)), []);
assert.equal(totais(PASSOS[6].estado).total, 217.5); // 39,60 + 27,90 + 160 - 10
assert.equal(laudoLongo().length <= 4000 && laudoLongo().endsWith("FIM") && !/garantia/i.test(laudoLongo()), true);
assert.ok(comparar(PASSOS[1].estado, null, campos(PASSOS[0].estado)).length);
const t = (a: number, b: number, acoes: number[] = []) => ({ situacaoOrigem: { id: a }, situacaoDestino: { id: b }, acoes });
assert.deepEqual(caminho([t(1, 2), t(2, 3), t(1, 3, [9])], 1, 3, [2]), [2, 3]);
assert.equal(caminho([t(1, 2), t(2, 3)], 1, 3, []), null);
assert.equal(totais(T2.orcamento).total, 179.6); // 39,60 + 25 + 25 + 100 - 10
for (const e of Object.values(T2)) assert.deepEqual(conferir2(e, campos(e)), []);
assert.equal(somaDaTela(campos(PASSOS[6].estado)), 221.9); // a falha do teste 1 agora aparece
assert.ok(conferir2(PASSOS[6].estado, campos(PASSOS[6].estado)).length);
assert.deepEqual([T3.base, T3.um, T3.dois, T3.ambos].map((e) => totais(e).total), [129.6, 154.6, 126, 151]);
for (const e of Object.values(T3)) assert.deepEqual(conferir2(e, campos(e), MARCA3), []);
assert.equal(new Set([T3.base, T3.um, T3.dois, T3.ambos].map((e) => retrato(campos(e)))).size, 4);
assert.notEqual(retrato({ ...campos(T3.base), situacao: { id: 1 } }), retrato({ ...campos(T3.base), situacao: { id: 2 } }));
console.log("ok");
