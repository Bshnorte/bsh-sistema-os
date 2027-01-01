import assert from "node:assert/strict";
import { PASSOS, campos, totais, comparar, caminho, laudoLongo } from "../src/lib/teste-gravacao.ts";
for (const p of PASSOS) assert.deepEqual(comparar(p.estado, null, campos(p.estado)), []);
assert.equal(totais(PASSOS[6].estado).total, 217.5); // 39,60 + 27,90 + 160 - 10
assert.equal(laudoLongo().length <= 4000 && laudoLongo().endsWith("FIM") && !/garantia/i.test(laudoLongo()), true);
assert.ok(comparar(PASSOS[1].estado, null, campos(PASSOS[0].estado)).length);
const t = (a: number, b: number, acoes: number[] = []) => ({ situacaoOrigem: { id: a }, situacaoDestino: { id: b }, acoes });
assert.deepEqual(caminho([t(1, 2), t(2, 3), t(1, 3, [9])], 1, 3, [2]), [2, 3]);
assert.equal(caminho([t(1, 2), t(2, 3)], 1, 3, []), null);
console.log("ok");
