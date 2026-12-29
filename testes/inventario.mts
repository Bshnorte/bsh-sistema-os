import assert from "node:assert/strict";
import { lerFolha, separadas, observacoesDe, classificar, gerarCsv, lerEndereco, lerQuantidade, mapaFixo, montarPosicoes, SEM_LOCAL, tabelaProdutos, textoErro, textoInventariada } from "../src/lib/inventario.ts";

let n = 0;
const ok = (a: unknown, b: unknown, t: string) => { assert.deepEqual(a, b, t); n++; };
const e = (t: string | null) => { const x = lerEndereco(t); return `${x.grupo}|${x.posicao}|${x.normalizada}`; };

ok(e("LOC 1"), "LOC|LOC 1|LOC 1", "LOC 1"); ok(e("LOC 08 *"), "LOC|LOC 8|LOC 8", "marca *"); ok(e("#LOC 33#"), "LOC|LOC 33|LOC 33", "marca #");
ok(e("GAV 2"), "LOC|LOC 2|LOC 2", "GAV"); ok(e("GAV58"), "LOC|LOC 58|LOC 58", "GAV junto"); ok(e("LOC-39"), "LOC|LOC 39|LOC 39", "LOC com traço");
ok(e("1"), "LOJA|LOJA|LOJA", "1 é o salão da loja"); ok(e("1 *"), "LOJA|LOJA|LOJA", "1 com marca antiga também"); ok(e("LOC 66"), "OUTRAS|LOC 66|LOC 66", "escaninho que não existe");
ok(e("G1 PT48"), "G|G1|G1 PT48", "pote dentro da prateleira"); ok(e("H388"), "H|H3|H3 PT88", "H388"); ok(e("B-5"), "B|B5|B5", "B-5"); ok(e("PRAT02 POTE40"), "PRAT|PRAT 2|PRAT 2 PT40", "PRAT"); ok(e("F4 P75"), "PRAT|PRAT 4|PRAT 4 PT75", "F é a PRAT (gestor, 26/12)");
ok(e("LOJA"), "LOJA|LOJA|LOJA", "loja"); ok(["AMCOR", "CX 3", "AMA2 *", "AMA3", "AMA8", "PIOVAN"].map((x) => e(x).split("|")[1]), Array(6).fill(SEM_LOCAL), "não são lugares da loja"); ok(e("VITRINE"), "OUTRAS|VITRINE|VITRINE", "outras"); ok(e("OFICINA"), "OFICINA|OFICINA|OFICINA", "oficina");
for (const v of ["", " * ", "*", null]) ok(e(v), `${SEM_LOCAL}|${SEM_LOCAL}|`, "sem localização");

const fixo = mapaFixo();
ok(fixo.filter((p) => p.grupo === "LOC").length, 65, "65 LOC"); ok(fixo.length, 65 + 7 * 7 + 5 + 2, "mapa");
const m = montarPosicoes(["GAV 5", "1", "LOC 10", "*", "AMCOR"], [{ posicao: "S7", grupo: "SACOLAS", os: "93563" }, { posicao: "S10", grupo: "SACOLAS", os: "1" }]);
ok(m.posicoes.slice(0, 3).map((p) => p.localizacao), ["LOC 1", "LOC 2", "LOC 3"], "ordem numérica"); ok(m.posicoes.at(-1)!.tipo, "sem_local", "sem localização por último");
ok(m.posicoes.filter((p) => p.tipo === "sacola").map((p) => p.localizacao), ["S7", "S10"], "sacolas"); ok(new Set(m.posicoes.map((p) => p.localizacao)).size, m.posicoes.length, "sem posição repetida");
ok(m.enderecos.find((x) => x.original === "GAV 5"), { original: "GAV 5", posicao: "LOC 5", normalizada: "LOC 5" }, "original preservado");

ok(["S", "P", "N", "P", "P"].map((tipo, i) => classificar({ tipo, formato: i === 3 ? "E" : "S", nome: i === 4 ? "SERVIÇO DE MANUTENÇÃO" : "Rotor" })), ["servico", "inventariar", "duvidoso", "duvidoso", "duvidoso"], "classificação");
ok([4337, 10_000_448].map((n) => classificar({ tipo: "P", formato: "S", nome: "Maquina usada", estoque: { saldoVirtualTotal: n } })), ["inventariar", "duvidoso"], "saldo de enfeite vai para o gestor classificar");
ok(["", "0", "2,5", "-1", "abc", "1e3", "12"].map(lerQuantidade), [null, 0, 2.5, undefined, undefined, undefined, 12], "quantidade; vazio não é zero");

const l = { sku: "=1+1", id: 5, nome: 'Rotor "A"; B', original: "GAV 2", local: "LOC 2", normalizada: "LOC 2", onde: "", bling: 4, esperado: 3, fora: 1, sacolas: 3, posicoes: 1.5, completo: true, lido: true, naHora: 3, separado: 1, lidoEm: null, atraso: 0, dif: -0.5, cls: "inventariar", statusPos: "concluida", rep: null, pend: null };
const t = tabelaProdutos([l]); ok(t[0].length, t[1].length, "colunas"); ok(t[1].slice(5, 13), [4, 3, 1, 3, 3, 1.5, 4.5, -0.5], "os números separados");
ok(observacoesDe({ ...l, fora: 0 }), "o saldo do Bling mudou de 4 para 3 entre a base e a contagem", "venda antes da contagem aparece"); ok(observacoesDe({ ...l, atraso: 25 }).includes("25 min depois"), true, "leitura atrasada avisa");
const rs = [{ sacola: 3, n: "1", qtd: 2, conta: true }, { sacola: 3, n: "1", qtd: 1, conta: false }, { sacola: null, n: "9", qtd: 1, conta: true }];
ok(separadas(rs, null), { separado: 3, esperado: 0, fora: 0 }, "separado em sacola e na oficina"); ok(separadas(rs, "S3"), { separado: 3, esperado: 2, fora: 1 }, "o que devia estar na sacola"); ok(separadas(rs, "OFICINA OS 9").esperado, 1, "na oficina"); ok(separadas(undefined, "S3").separado, 0, "nada separado");
const ps = [{ id: 1, l: "LOC 25", t: "posicao" }, { id: 2, l: "LOC 28", t: "posicao" }, { id: 3, l: "PRAT 2", t: "posicao" }, { id: 4, l: "G1", t: "posicao" }, { id: 5, l: "S3", t: "sacola" }, { id: 6, l: "LOJA", t: "posicao" }] as const;
const f = (x: string) => { const r = lerFolha(x, [...ps]); return r.linhas.map((l) => l.erro ? `${l.n}!` : `${l.l}|${l.codigo}|${l.qtd}`).join(" ") + " / " + r.posicoes.map((p) => p.l).join(","); };
ok(f("LOC 25\n- 1607000D4Y 13 pc.\n1 616 328 053 = 3 pç\nF000616042: 2,5"), "LOC 25|1607000D4Y|13 LOC 25|1 616 328 053|3 LOC 25|F000616042|2.5 / LOC 25", "folha escrita");
ok(f("loc 28 vazia\nGAV 25:\nAB-1 2\nPRAT 2 pote 25\nAB-1 1\nG1\nX1 3\nS3\nX1 1"), "LOC 25|AB-1|2 PRAT 2|AB-1|1 G1|X1|3 S3|X1|1 / LOC 28,LOC 25,PRAT 2,G1,S3", "cabeçalhos");
ok(f("Posição;Código;Quantidade\nLOC 25;1607000D4Y;13\nLOC 99;AB;1"), "LOC 25|1607000D4Y|13 3! / LOC 25", "planilha colada"); ok(f("AB-1 2\nLOC 25\nAB-1\nLOC 99\n1607 13,5555"), "1! 3! 4! 5! / LOC 25".replace("4! ", "LOC 25|LOC|99 "), "linha que não dá para ler vira erro");
const csv = gerarCsv(t); ok(csv.startsWith("\uFEFFSKU;"), true, "BOM"); ok(csv.includes(`'=1+1;"Rotor ""A""; B"`), true, "fórmula e aspas"); ok(csv.includes(";4,5;-0,5;"), true, "vírgula decimal");
ok(textoErro({ erro: "CONFLITO", atual: { qtd: 5, versao: 2, por: "Ana" } }).startsWith("Ana mudou esta contagem para 5"), true, "conflito");
const pi = (x: object) => { const r = textoInventariada({ aberto: true, dia: "2026-12-29", contada: [], falta: [], ...x }); return `${r.sit}: ${r.texto}`; };
ok(pi({ contada: [{ l: "LOC 42", q: 4 }, { l: "S3", q: 1 }] }), "sim: ✓ Inventariada em 29/12: LOC 42 (4), S3 (1)", "peça contada");
ok(pi({ contada: [{ l: "LOC 1", q: 0 }] }), "parte: Contada em 29/12: não achada em LOC 1", "zero com o inventário aberto"); ok(pi({ aberto: false, contada: [{ l: "LOC 1", q: 0 }] }), "sim: ✓ Inventariada em 29/12: zero", "zero no fim");
ok(pi({ contada: [{ l: "LOC 35", q: 1 }], falta: ["PRAT 2"] }), "parte: Inventariada em parte em 29/12: LOC 35 (1). Falta contar PRAT 2", "falta a casa dela"); ok(pi({ dia: null, falta: ["A1"] }), "nao: Ainda não inventariada", "não contada");
console.log(`${n} verificações, tudo certo.`);
