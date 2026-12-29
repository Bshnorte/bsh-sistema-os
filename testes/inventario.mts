import assert from "node:assert/strict";
import { classificar, gerarCsv, lerEndereco, lerQuantidade, mapaFixo, montarPosicoes, SEM_LOCAL, tabelaProdutos, textoErro } from "../src/lib/inventario.ts";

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

const l = { sku: "=1+1", id: 5, nome: 'Rotor "A"; B', original: "GAV 2", local: "LOC 2", normalizada: "LOC 2", onde: "", bling: 4, esperado: 3, fora: 1, sacolas: 3, posicoes: 1.5, completo: true, dif: -0.5, cls: "inventariar", statusPos: "concluida", rep: null, pend: null };
const t = tabelaProdutos([l]); ok(t[0].length, t[1].length, "colunas"); ok(t[1].slice(5, 11), [4, 3, 3, 1.5, 4.5, -0.5], "os números separados");
const csv = gerarCsv(t); ok(csv.startsWith("\uFEFFSKU;"), true, "BOM"); ok(csv.includes(`'=1+1;"Rotor ""A""; B"`), true, "fórmula e aspas"); ok(csv.includes(";4,5;-0,5;"), true, "vírgula decimal");
ok(textoErro({ erro: "CONFLITO", atual: { qtd: 5, versao: 2, por: "Ana" } }).startsWith("Ana mudou esta contagem para 5"), true, "conflito");
console.log(`${n} verificações, tudo certo.`);
