// Preço das peças na vista explodida e lista rápida (16/12/2026).
// Uso: node --experimental-strip-types testes/preco-pecas.mts
import { alternarItem, arredondarMeio, mudarQuantidade, precoDaPeca, precoEstimado, textoCodigoNovo, textoLista, totaisLista, type ItemLista } from "../src/lib/preco-pecas.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "OK    " : "FALHA "}${nome}${ok ? "" : ` => ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}

igual("arredonda p/ cima a 0,50", [arredondarMeio(3.01), arredondarMeio(3.5), arredondarMeio(3.51), arredondarMeio(7), arredondarMeio(195.36)], [3.5, 3.5, 4, 7, 195.5]);
// Exemplos do doc de conferência: induzido Bosch site 159,97 → 195,36 → 195,50; cabo Makita custo 13,61 × 2,24 = 30,49 → 30,50.
igual("estimado Bosch", precoEstimado("Bosch", { precoSite: 159.97 }), 195.5);
igual("estimado Makita", precoEstimado("Makita", { custoMakita: 13.61 }), 30.5);
igual("mínimo Bosch R$5", precoEstimado("Bosch", { precoSite: 1 }), 5);
igual("mínimo Makita R$2", precoEstimado("Makita", { custoMakita: 0.34 }), 2);
igual("sem base", [precoEstimado("Bosch", { precoSite: null }), precoEstimado("Makita", { custoMakita: 0 }), precoEstimado("Bosch", { custoMakita: 10 })], [null, null, null]);

igual("Bling maior que a conta: fica o Bling, conta como referência",
  precoDaPeca("Bosch", { bling: { preco: 11, saldo: 3 }, precoSite: 5.74 }), { valor: 11, selo: "bling", referencia: 7.5, saldo: 3 });
igual("Bling menor que a conta: fica o Bling, conta como referência",
  precoDaPeca("Bosch", { bling: { preco: 12, saldo: 0 }, precoSite: 12.37 }), { valor: 12, selo: "bling", referencia: 15.5, saldo: 0 });
igual("Bling sem base de conta",
  precoDaPeca("Makita", { bling: { preco: 40, saldo: 1 } }), { valor: 40, selo: "bling", referencia: null, saldo: 1 });
igual("fora do Bling: estimado",
  precoDaPeca("Makita", { bling: null, custoMakita: 13.61 }), { valor: 30.5, selo: "estimado", referencia: null, saldo: null });
igual("Bling com preço zerado: estimado e avisa",
  precoDaPeca("Bosch", { bling: { preco: 0, saldo: 2 }, precoSite: 159.97 }), { valor: 195.5, selo: "estimado", referencia: null, saldo: 2, blingSemPreco: true });
igual("sem nada: sem preço", precoDaPeca("Bosch", {}), { valor: null, selo: "sem", referencia: null, saldo: null });

// Lista: clicar põe, clicar de novo tira; quantidade 1..999.
const a = { chave: "A", codigo: "1 607 000 D3N", nome: "Escova de carvão", posicao: "12", preco: { valor: 35, selo: "bling" as const, referencia: null, saldo: 2 } };
const b = { chave: "B", codigo: "1 610 210 187", nome: "Anel-O", posicao: "3", preco: { valor: 7.5, selo: "estimado" as const, referencia: null, saldo: null } };
const c = { chave: "C", codigo: "X1", nome: "Parafuso", posicao: "40", preco: { valor: null, selo: "sem" as const, referencia: null, saldo: null } };
let l: ItemLista[] = [];
l = alternarItem(l, a);
l = alternarItem(l, b);
igual("põe na lista com qtd 1", l.map((i) => [i.chave, i.quantidade]), [["A", 1], ["B", 1]]);
l = alternarItem(l, a);
igual("clicar de novo tira", l.map((i) => i.chave), ["B"]);
l = alternarItem(l, a);
l = mudarQuantidade(l, "B", 1);
l = mudarQuantidade(mudarQuantidade(l, "A", -1), "A", -1);
igual("quantidade não fica abaixo de 1", l.map((i) => [i.chave, i.quantidade]), [["B", 2], ["A", 1]]);
l = alternarItem(l, c);
igual("totais", totaisLista(l), { total: 50, itens: 3, estimados: 1, semPreco: 1 });

const texto = textoLista("GBH 2-24 D 127 V (3 611 BA0 2D0)", l, new Date("2026-12-16T04:40:00Z"), true);
igual("texto para WhatsApp", texto.split("\n"), [
  "*Peças: GBH 2-24 D 127 V (3 611 BA0 2D0)*",
  "16/12/2026, 00:40",
  "",
  "• 2x Anel-O (1 610 210 187) – R$ 7,50* cada = R$ 15,00",
  "• 1x Escova de carvão (1 607 000 D3N) – R$ 35,00",
  "• 1x Parafuso (X1) – sem preço",
  "",
  "*Total: R$ 50,00*",
  "* valor estimado (a confirmar)",
  "1 peça(s) sem preço fora do total",
]);
igual("texto sem preço (técnico)", textoLista("M", [l[1]], new Date("2026-12-16T04:40:00Z"), false).split("\n").slice(3), ["• 1x Escova de carvão (1 607 000 D3N)"]);

// Código novo pelo de/para (17/12): a lista mostra o código do Bling e o antigo.
const novo = { codigo: "1619P16293", tipo: "novo" as const, fonte: "Nome do produto no Bling" };
igual("texto do código novo", [textoCodigoNovo(novo), textoCodigoNovo({ ...novo, tipo: "citado" })], ["código novo: 1619P16293", "no Bling como 1619P16293 (a confirmar)"]);
const itemNovo: ItemLista = { chave: "1619P14111", codigo: "1 619 P14 111", nome: "Jogo De Engrenagens", posicao: "838", quantidade: 1, preco: { ...precoDaPeca("Bosch", { bling: { preco: 105, saldo: 1 } }), codigoNovo: novo } };
igual("lista com código novo", textoLista("GWS", [itemNovo], new Date("2026-12-17T16:00:00Z"), true).split("\n")[3], "• 1x Jogo De Engrenagens (1619P16293, antigo 1 619 P14 111) – R$ 105,00");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
if (falhas) process.exit(1);
