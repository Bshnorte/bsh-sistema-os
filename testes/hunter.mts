// Regras do Hunter (pedaço 3): doadoras da peça, máquina base e menor nº de doadoras.
// Uso: node --experimental-strip-types testes/hunter.mts
import { basesDoTipo, tipoDaMaquina, basesPorValor, chaveUsada, diasDesde, doadorasDaPeca, planoMaquina, type MaquinaNaLoja } from "../src/lib/hunter.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const peca = (codigo: string, valor = 10) => ({ codigo, nome: `Peça ${codigo}`, quantidade: 1, valor });
const maq = (os: number, prioridade: number, pecas: string[], extra: Partial<MaquinaNaLoja> = {}): MaquinaNaLoja => ({
  os, numero: String(os), situacao: "", prioridade, dias: 10, tensao: "220V", total: 100, pecas: pecas.map((c) => peca(c)), ...extra,
});

// Modo Peça
const ms = [
  maq(1, 6, []),                       // sucata: por último
  maq(2, 1, ["INDUZIDO"]),             // induzido orçado = ruim provável
  maq(3, 2, [], { dias: 5 }),
  maq(4, 2, [], { dias: 50 }),         // mesma situação, parada há mais tempo = antes
  maq(5, 1, [], { tensao: "127V" }),
  maq(6, 4, [], { tensao: "" }),       // tensão desconhecida serve, com aviso
];
const d = doadorasDaPeca("INDUZIDO", ms, new Set(), "220V").map((m) => m.os);
ok(!d.includes(2), "peça orçada na OS não é sugerida");
ok(!d.includes(5), "tensão diferente fica fora");
ok(d.includes(6), "tensão desconhecida entra");
ok(d.join(",") === "4,3,6,1", `ordem: situação, depois dias parada (${d.join(",")})`);
const d2 = doadorasDaPeca("INDUZIDO", ms, new Set([chaveUsada(4, "INDUZIDO")]), "220V").map((m) => m.os);
ok(!d2.includes(4), "\"Usei esta peça\" tira a sugestão daquela OS");
ok(doadorasDaPeca("INDUZIDO", ms, new Set()).length === 5, "sem filtro de tensão: todas menos a que orçou");

// Máquina base
const bs = basesPorValor([maq(10, 1, [], { total: 300 }), maq(11, 6, [], { total: 120 }), maq(12, 1, [], { total: 0 }), maq(13, 2, [], { total: 120 })]);
ok(bs.map((m) => m.os).join(",") === "13,11,10,12", `base = mais barata; empate pela situação; sem valor no fim (${bs.map((m) => m.os).join(",")})`);

// Menor número de doadoras
const base = maq(20, 2, ["A", "B", "C", "D"], { total: 90 });
const outras = [
  base,
  maq(21, 1, ["A", "B", "C"]),          // dá só D
  maq(22, 5, ["D"]),                    // dá A, B, C (situação pior, mas cobre mais)
  maq(23, 1, ["A", "B", "C", "D"]),     // não dá nada
  maq(24, 3, ["A"]),                    // dá B, C, D
];
const pl = planoMaquina(base, outras, new Set());
ok(pl.doacoes.length === 2, `2 doadoras cobrem tudo (${pl.doacoes.length})`);
ok(pl.doacoes[0].doadora.os === 24 && pl.doacoes[0].pecas.length === 3, "1ª doadora = a que cobre mais (empate: melhor situação)");
ok(pl.comprar.length === 0, "nada a comprar");
ok(pl.economia === 40, `economia = soma das peças (${pl.economia})`);
const pl2 = planoMaquina(base, [base, maq(21, 1, ["A", "B", "C"])], new Set());
ok(pl2.comprar.map((p) => p.codigo).join(",") === "A,B,C", "o que nenhuma doadora tem = comprar");
const pl3 = planoMaquina(base, outras, new Set(), new Set(["A", "B", "C", "D"]));
ok(pl3.doacoes.length === 0 && pl3.jaTiradas.length === 4, "peças já tiradas para a base não faltam mais");
const pl4 = planoMaquina(base, outras, new Set([chaveUsada(24, "B"), chaveUsada(24, "C"), chaveUsada(24, "D")]));
ok(!pl4.doacoes.some((x) => x.doadora.os === 24), "peça já usada de uma doadora não é sugerida de novo");
ok(diasDesde("2026-12-01", new Date("2026-12-09T15:00:00")) === 8, "dias parada");

// Tipo genérico (modo Montar máquina)
ok(tipoDaMaquina("Martelo", "HR2470").chave === "martelete", "Martelo HR2470 = martelete");
ok(tipoDaMaquina("Martelos 2-4 kg", "GBH 2-24 D").chave === "martelete", "Martelos 2-4 kg GBH = martelete");
ok(tipoDaMaquina("Parafusadeira a bateria 3,6V", "DF001D").chave === "parafusadeira", "parafusadeira a bateria = parafusadeira");
ok(tipoDaMaquina("Lixadeira 200w 127 V", "X").chave === "esmerilhadeira", "lixadeira = esmerilhadeira / lixadeira");
ok(tipoDaMaquina("Soprador", "GBL 800").nome === "Soprador", "fora dos grupos: a 1ª palavra da função");
const ps = [
  { ...maq(30, 2, [], { total: 200 }), tipo: { chave: "martelete" } },
  { ...maq(31, 1, [], { total: 90, tensao: "127V" }), tipo: { chave: "martelete" } },
  { ...maq(32, 3, [], { total: 80 }), tipo: { chave: "serra_marmore" } },
  { ...maq(33, 1, [], { total: 150 }), tipo: { chave: "martelete" } },
];
ok(basesDoTipo(ps, "martelete", "220V").map((m) => m.os).join(",") === "33,30", "bases: só o tipo e a tensão, mais barata primeiro");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
