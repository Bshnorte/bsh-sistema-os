// Preço de peças Makita com o desconto flat (15/12/2026), conferido com o
// pedido real que Marcus pagou em Manaus (print de 15/12).
// Uso: node --experimental-strip-types testes/makita-precos.mts [planilha-de-pecas.xlsb]
import { readFileSync } from "node:fs";
import { lerPecas, precoPeca } from "../src/lib/makita.ts";
import { lerPlanilha } from "../src/lib/planilha-leitor.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${ok ? "" : ` → ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}

// [código, lista Dez/2026, ST %, preço pago no pedido]
const pago: [string, number, number, number][] = [
  ["213527-3", 6.25, 0, 3.3], ["213431-6", 48.12, 0, 25.41], ["213394-6", 2.67, 0, 1.41],
  ["325732-1", 22.65, 14.0008682, 13.63], ["424245-0", 11.2, 0, 5.91], ["213656-2", 3.23, 0, 1.71],
  ["267407-5", 6.06, 14.0008682, 3.65], ["213958-6", 11.09, 0, 5.86], ["213611-4", 4.07, 0, 2.15],
  ["213218-6", 0.98, 0, 0.52], ["424244-2", 3.4, 0, 1.8], ["213432-4", 2.64, 0, 1.39],
  ["451435-2", 12.77, 0, 6.74], ["213030-4", 0.83, 0, 0.44],
];
for (const [cod, lista, st, valor] of pago) igual(`${cod} lista ${lista} → pago ${valor}`, precoPeca(lista, 0, st), valor);
// Rotor: a Makita cobrou 129,73; a conta dá 129,72 (1 centavo de arredondamento).
igual("513793-5 lista 245,70 → 129,72 (pago 129,73)", precoPeca(245.7, 0, 0), 129.72);

const arquivo = process.argv[2];
if (arquivo) {
  const { linhas } = lerPecas(lerPlanilha(new Uint8Array(readFileSync(arquivo))));
  const por = new Map(linhas.map((l) => [l.codigo, l]));
  for (const [cod, , , valor] of pago) igual(`planilha real: ${cod}`, por.get(cod)?.preco, valor);
  igual("planilha real: desconto à vista das peças", por.get("213527-3")?.desconto_avista, 2.5);
}

if (falhas) { console.log(`\n${falhas} falha(s)`); process.exit(1); }
console.log("\nTudo certo.");
