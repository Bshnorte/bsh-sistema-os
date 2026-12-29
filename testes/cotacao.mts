// Cotação rápida (modelo v7 aprovado por Marcus em 21/12/2026). Dados fictícios.
// Uso: node --experimental-strip-types testes/cotacao.mts
import { alternar, arredondarMeio, custoPeloSiteBosch, incluir, lerValor, margem, marcaDaCotacao, marcaPeloNome, precoItem, precoTabela, textoWhatsApp, tipoPeloNome, totais, type ItemCotacao } from "../src/lib/cotacao.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "OK    " : "FALHA "}${nome}${ok ? "" : ` => ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}

const base: ItemCotacao = { chave: "X", codigo: "X", nome: "ITEM TESTE", marca: "Makita", tipo: "Peça", origem: "teste", quantidade: 1, precoBling: null, saldoBling: null, custo: null, origemCusto: null, saldoMakita: null };
const item = (o: Partial<ItemCotacao>): ItemCotacao => ({ ...base, ...o });

igual("arredonda p/ cima a 0,50", [arredondarMeio(3.01), arredondarMeio(3.5), arredondarMeio(30.49)], [3.5, 3.5, 30.5]);

// Bling primeiro
igual("Bling vale mesmo com custo", precoTabela(item({ precoBling: 99, custo: 10, origemCusto: "makita" })).valor, 99);

// Makita: peça ×2,24, acessório ÷0,60, máquina ÷0,65
igual("Makita peça ×2,24", precoTabela(item({ custo: 13.61, origemCusto: "makita" })).valor, 30.5);
igual("Makita peça mínimo R$2", precoTabela(item({ custo: 0.3, origemCusto: "makita" })).valor, 2);
igual("Makita acessório margem 40%", precoTabela(item({ tipo: "Acessório", custo: 60, origemCusto: "makita" })).valor, 100);
igual("Makita máquina margem 35%", precoTabela(item({ tipo: "Máquina", custo: 650, origemCusto: "makita" })).valor, 1000);

// Bosch: peça ÷0,70, acessório ÷0,70, máquina ÷0,75
igual("Bosch peça margem 30%", precoTabela(item({ marca: "Bosch", custo: 70, origemCusto: "bling" })).valor, 100);
igual("Bosch peça mínimo R$5", precoTabela(item({ marca: "Bosch", custo: 1, origemCusto: "bling" })).valor, 5);
igual("Bosch acessório margem 30%", precoTabela(item({ marca: "Bosch", tipo: "Acessório", custo: 35, origemCusto: "bling" })).valor, 50);
igual("Bosch máquina margem 25%", precoTabela(item({ marca: "Bosch", tipo: "Máquina", custo: 750, origemCusto: "bling" })).valor, 1000);
igual("custo pelo site Bosch (×0,47×1,16)", custoPeloSiteBosch(100), 54.52);
igual("sem custo e sem Bling = sem preço", precoTabela(item({})).selo, "sem");
igual("conta explicada", precoTabela(item({ custo: 10, origemCusto: "makita" })).conta, "compra Makita R$ 10,00 · × 2,24");

// Negociado
const neg = precoItem(item({ custo: 10, origemCusto: "makita", negociado: 20 }));
igual("negociado: valor, selo e tabela", [neg.valor, neg.selo, neg.tabela], [20, "negociado", 22.5]);
igual("negociado igual à tabela = tabela", precoItem(item({ custo: 10, origemCusto: "makita", negociado: 22.5 })).selo, "estimado");
igual("preço escrito em item sem preço", precoItem(item({ negociado: 15 })).valor, 15);

// Margem
igual("margem sobre a venda", Math.round(margem(65, 100)!), 35);
igual("margem sem custo", margem(null, 100), null);

// Totais
const lista = [
  item({ chave: "A", custo: 10, origemCusto: "makita", quantidade: 2 }), // 22,50 ×2 = 45 (custo 20)
  item({ chave: "B", precoBling: 55, quantidade: 1 }), // sem custo: fora da margem
  item({ chave: "C" }), // sem preço
];
const t = totais(lista);
igual("total, estimados, sem preço", [t.total, t.estimados, t.semPreco], [100, 1, 1]);
igual("margem do pedido só com custo", [Math.round(t.margem!), t.lucro, t.totalComCusto], [56, 25, 45]);

// Lista
igual("alternar põe e tira", [alternar([], base).length, alternar([base], base).length], [1, 0]);
igual("incluir soma quantidade", incluir([item({ quantidade: 1 })], item({ quantidade: 2 }))[0].quantidade, 3);

// Leitura de preço digitado
igual("lerValor", [lerValor("1.234,50"), lerValor("99"), lerValor("R$ 12,3"), lerValor("12.5"), lerValor(""), lerValor("abc")], [1234.5, 99, 12.3, 12.5, null, null]);

// Tipo e marca pelo nome
igual("tipo pelo nome", [
  tipoPeloNome("MARTELETE PERFURADOR HR2470 MAKITA", 900),
  tipoPeloNome("DISCO DIAMANTADO 110MM", 30),
  tipoPeloNome("INDUZIDO MARTELETE GBH 2-24", 180),
  tipoPeloNome("ESCOVA DE CARVAO", 20),
], ["Máquina", "Acessório", "Peça", "Peça"]);
igual("marca pelo nome/código", [marcaPeloNome("ESCOVA MAKITA CB-325"), marcaPeloNome("PECA", "194992-4"), marcaPeloNome("INTERRUPTOR", "1617000525")], ["Makita", "Makita", "Bosch"]);

igual("Skil e DeWalt pelo nome", ["ROTOR SKIL 4400", "ESCOVA DEWALT", "CHAVE DE WALT", "ROTOR"].map((n) => marcaPeloNome(n)), ["Skil", "DeWalt", "DeWalt", "Bosch"]);
igual("marca guardada", ["Skil", "DeWalt", "Makita", "Vonder", null].map(marcaDaCotacao), ["Skil", "DeWalt", "Makita", "Bosch", "Bosch"]);
igual("Skil e DeWalt com o mesmo preço de antes (regra Bosch)", (["Skil", "DeWalt"] as const).map((marca) => precoTabela(item({ marca, custo: 70, origemCusto: "bling" })).valor), [100, 100]);

// WhatsApp (sem custo nem margem no texto)
const txt = textoWhatsApp([item({ nome: "ESCOVA", codigo: "CB-325", custo: 10, origemCusto: "makita", saldoBling: 3, quantidade: 2 }), item({ chave: "Z", nome: "ROTOR", codigo: "R1" })], new Date("2026-12-21T18:00:00Z"), "Cliente Teste");
igual("WhatsApp: linha com qtd e estimado", txt.includes("• 2x ESCOVA (CB-325) – R$ 22,50* cada = R$ 45,00 · pronta entrega"), true);
igual("WhatsApp: sem preço sob consulta", txt.includes("ROTOR (R1) – sob consulta · sob encomenda"), true);
igual("WhatsApp: não mostra custo/margem", /custo|margem/i.test(txt), false);
igual("WhatsApp: cliente e validade", [txt.includes("Cliente: Cliente Teste"), txt.includes("Cotação válida por 7 dias.")], [true, true]);

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
