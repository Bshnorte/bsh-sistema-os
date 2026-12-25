// Regras do Hunter (pedaço 3): doadoras da peça, máquina base e menor nº de doadoras.
// Uso: node --experimental-strip-types testes/hunter.mts
import {
  basesPorValor, chaveUsada, classificar, diasDesde, familiaModelo, escreverLocal, familiaNoTexto, funcaoDaMaquina, grafiasDoCodigo, lerCopiaDeLocais, maquinaUsaPeca,
  linhaDoacao, menorCombinacao, obsComDoacao, obsSemDoacao, pecaServe, planoMaquina, separarPorPeca, tensaoDaPeca, type MaquinaNaLoja, type UsoNoModelo,
} from "../src/lib/hunter.ts";
import { lerPagamento } from "../src/lib/painel.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
ok(["a04", "a-4", "a--04", "A- 04", "a-04"].every((t) => escreverLocal(t) === "a-04") && escreverLocal(" Chao ") === "chao", "a mesma prateleira escrita de vários jeitos");
const copia = lerCopiaDeLocais("b-04=95019, 95002\r\n\nlinha solta\nchao=80085,abc\n=123");
ok(copia.size === 3 && copia.get("95002") === "b-04" && copia.get("80085") === "chao", "lê a cópia das localizações e ignora o que não é OS");
const peca = (codigo: string, valor = 10) => ({ codigo, nome: `Peça ${codigo}`, quantidade: 1, valor });
const maq = (os: number, prioridade: number, pecas: string[], extra: Partial<MaquinaNaLoja> = {}): MaquinaNaLoja => ({
  os, numero: String(os), situacao: "", prioridade, dias: 10, tensao: "220V", total: 100, pecas: pecas.map((c) => peca(c)), ...extra,
});

// Código da peça: boas prováveis, já pedidas e já tiradas
const ms = [
  maq(1, 6, []),                       // sucata: por último
  maq(2, 1, ["515356-3"]),             // peça pedida = ruim provável
  maq(3, 2, [], { dias: 5 }),
  maq(4, 2, [], { dias: 50 }),         // mesma situação, parada há mais tempo = antes
  maq(5, 1, []),
];
const os = (l: MaquinaNaLoja[]) => l.map((m) => m.os).join(",");
const s1 = separarPorPeca(ms, new Set(["5153563"]), new Set([chaveUsada(5, "515356-3")]));
ok(os(s1.boas) === "4,3,1", `boas: situação, depois dias parada (${os(s1.boas)})`);
ok(os(s1.pedidas) === "2", "peça pedida na OS fica separada, mesmo com traço diferente");
ok(os(s1.tiradas) === "5", "\"Usei esta peça\" tira a sugestão daquela OS");
const s2 = separarPorPeca(ms, new Set(["ABC1", "5153563"]), new Set());
ok(os(s2.pedidas) === "2", "código antigo da mesma peça também conta como pedida");
ok(grafiasDoCodigo(["5153563"]).includes("515356-3") && grafiasDoCodigo(["515356-3"]).includes("5153563"), "código Makita com e sem traço");

// Quais máquinas usam a peça
const uso = (comPeca: string[], vistas: string[], orcada: string[]): UsoNoModelo => ({ comPeca: new Set(comPeca), vistas: new Set(vistas), orcada: new Set(orcada) });
ok(!maquinaUsaPeca("127V", undefined, ""), "modelo sem ligação com a peça não entra");
ok(maquinaUsaPeca("127V", uso(["127V"], ["127V", "220V"], []), "") && !maquinaUsaPeca("220V", uso(["127V"], ["127V", "220V"], []), ""), "peça só na vista 127V: 220V fica fora");
ok(maquinaUsaPeca("220V", uso(["127V"], ["127V", "220V"], ["220V"]), ""), "OS da mesma tensão com a peça confirma, mesmo fora da vista");
ok(maquinaUsaPeca("", uso(["127V"], ["127V"], []), "127V"), "máquina sem tensão entra (a tela avisa)");
ok(maquinaUsaPeca("220V", uso([], [], ["127V"]), "") && !maquinaUsaPeca("220V", uso([], [], ["127V"]), "127V"), "sem vista: engrenagem serve nas duas, induzido 127V não");
ok(maquinaUsaPeca("bateria", uso([""], [""], []), ""), "bateria: vista sem tensão vale");
ok(tensaoDaPeca("INDUZIDO 127V") === "127V" && tensaoDaPeca("MAKITA - ESTATOR 110V 0211C") === "127V" && tensaoDaPeca("ROTOR 220V 0210C") === "220V", "tensão lida do nome (110 = 127)");
ok(tensaoDaPeca("MAKITA - INDUZIDO MART HR2631 F127") === "127V", "induzido \"F127\" = 127V");
ok(tensaoDaPeca("JOGO ESCOVAS 127/220") === "" && tensaoDaPeca("PARAFUSO 4X110") === "" && tensaoDaPeca("ENGRENAGEM 10") === "", "escova 127/220 e parafuso servem em qualquer tensão");

// Modelos escritos de jeitos diferentes
ok(new Set(["GBH 2-24 D", "GBH 2-24", "gbh224d", "GBH 2-24 D 127V"].map(familiaModelo)).size === 1, "grafias do GBH 2-24 D juntas");
ok(familiaModelo("GSB 13 RE 127V") === familiaModelo("GSB 13 RE") && familiaModelo("HR 2470") === "HR2470", "tensão grudada e espaço não mudam o modelo");
ok(new Set(["GBH 2-24 D", "GBH 2-24 DSE", "GBH 2-26 DRE", "GWS 22-180"].map(familiaModelo)).size === 4, "modelos diferentes não se misturam");
const fams = new Set(["GBH 2-24 D", "HR2630", "GWS 850", "GWS 22-180"].map(familiaModelo));
ok(familiaNoTexto("MARTELETE GBH 2-24 D 220V BOSCH", fams) === "GBH224D", "modelo lido do texto da OS");
ok(familiaNoTexto("MARTELETE GBH 2-24 DSE 220V", fams) === null, "GBH 2-24 DSE não vira GBH 2-24 D");
ok(familiaNoTexto("MARTELETE HR2630 127V", fams) === "HR2630" && familiaNoTexto("PARAFUSADEIRA", fams) === null, "HR2630 sim; texto sem modelo não");

const semModelo = classificar([{ funcao: "Lava-jato", modelo: "" }, { funcao: "Plaina", modelo: "" }]);
ok(semModelo[0].tipo.chave === "lavadora" && semModelo[1].tipo.nome === "Plaina" && !semModelo[0].familia, "máquinas sem modelo não se juntam: cada uma com a sua função");

// Máquina base
const bs = basesPorValor([maq(10, 1, [], { total: 300 }), maq(11, 6, [], { total: 120 }), maq(12, 1, [], { total: 0 }), maq(13, 2, [], { total: 120 })]);
ok(bs.map((m) => m.os).join(",") === "10,12,13,11", `situação primeiro (sucata barata não passa na frente), depois a mais barata; sem valor no fim da situação (${bs.map((m) => m.os).join(",")})`);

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
// Busca pela OS: menor combinação e tensão da peça
const d = (o: number, prioridade: number, tem: string[]) => ({ os: o, prioridade, dias: 1, total: null, tem });
const mc = menorCombinacao(["A", "B", "C", "X"], [d(1, 1, ["A"]), d(2, 6, ["A", "B"]), d(3, 3, ["B", "C"]), d(4, 2, ["B", "C"])]);
ok(mc.doacoes.map((x) => `${x.doadora.os}:${x.codigos.join("")}`).join(" ") === "4:BC 1:A" && mc.comprar.join() === "X", "menor combinação: mais peças, depois a situação; o que ninguém tem = comprar");
ok(pecaServe("INDUZIDO 127V", "127V", "127V") && !pecaServe("INDUZIDO 127V", "220V", "127V") && pecaServe("INDUZIDO 127V", "", "127V"), "induzido 127V não sai de máquina 220V");
ok(!pecaServe("INDUZIDO", "220V", "127V") && pecaServe("ENGRENAGEM", "220V", "127V") && pecaServe("ESCOVAS 127/220", "220V", "127V"), "outra tensão: só peça que não é elétrica (ou serve nas duas)");
ok(diasDesde("2026-12-01", new Date("2026-12-09T15:00:00")) === 8, "dias parada");

// Função
const fn = (f: string, m: string) => funcaoDaMaquina(f, m).chave;
ok(fn("Martelo", "HR2470") === "martelete" && fn("Martelos 2-4 kg", "GBH 2-24 D") === "martelete", "Martelo HR2470 e GBH 2-24 D = martelete");
ok(fn("Martelo", "GBH 5-40 D") === "martelo" && fn("Martelo", "GSH 27") === "martelo", "GBH 5-40 e GSH 27 = rompedor");
ok(fn("Serra", "GST 650") === "tico_tico" && fn("Serra tico-tico", "4329") === "tico_tico", "tico-tico separada de \"Serra\"");
ok(fn("Serra", "GDC 150") === "serra_marmore" && fn("Serra", "GKS 190") === "serra_circular", "serra mármore e circular separadas");
ok(fn("Chave de impacto", "GDS 18 E") === "chave_impacto" && fn("Parafusadeira a bateria 3,6V", "DF001D") === "parafusadeira", "chave de impacto separada de parafusadeira");
ok(fn("Lixadeira 200w 127 V", "X") === "esmerilhadeira", "lixadeira = esmerilhadeira / lixadeira");
ok(funcaoDaMaquina("Soprador", "GBL 800").nome === "Soprador", "fora da lista: a 1ª palavra da função");
const cl = classificar([
  { funcao: "Parafusadeira", modelo: "TD090" }, { funcao: "Parafusadeira", modelo: "TD090" }, { funcao: "Chave de impacto", modelo: "TD 090" },
  { funcao: "Martelete", modelo: "GBH 2-24" }, { funcao: "Martelete", modelo: "GBH 2-24 D" }, { funcao: "Martelete", modelo: "GBH 2-24 D" },
]);
ok(cl.slice(0, 3).every((m) => m.tipo.chave === "parafusadeira"), "o mesmo modelo fica numa função só (a mais comum)");
ok(cl.slice(3).every((m) => m.nomeModelo === "GBH 2-24 D" && m.familia === "GBH224D"), "nome mostrado = a grafia mais comum");

// Peça doada nas observações internas
const ld = linhaDoacao({ codigo: "1619P07549", nome: "ROLAMENTO", destino: "95123", quando: "25/12/2026", quem: "Marcus Cesar" });
const comD = obsComDoacao("PG R$ 100,00\nCaixa azul", "1619P07549", ld);
ok(ld === "PECA DOADA 1619P07549 (ROLAMENTO) em 25/12/2026, usada no conserto 95123, por Marcus" && comD === `PG R$ 100,00\nCaixa azul\n${ld}`, "peça doada entra no fim das observações");
ok(obsComDoacao(comD, "1619P07549", ld) === comD && obsSemDoacao(comD, "1619P07549") === "PG R$ 100,00\nCaixa azul" && obsSemDoacao(comD, "1619P0754") === comD, "não repete a linha; desfazer tira só a peça certa");
ok(lerPagamento(comD).osCitadas.length === 0, "a linha da doação não junta os pagamentos das duas OS");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
