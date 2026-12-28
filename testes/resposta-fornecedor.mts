// A IA lê a resposta do fornecedor: só contas, sem chamar IA. Uso: npm run teste:compras
import { lerRetorno } from "../src/lib/compras.ts";
import { juntar, lerDaIa, leuTudo, textoParaLer } from "../src/lib/resposta-fornecedor.ts";

let falhas = 0;
const ok = (c: boolean, m: string, x?: unknown) => { console.log(`${c ? "OK    " : "FALHA "}${m}${c || x === undefined ? "" : ` → ${JSON.stringify(x)}`}`); if (!c) falhas++; };
const P = [{ codigo: "ZT-1", nome: "ROTOR", qtd: 2 }, { codigo: "ZT-2", nome: "ESCOVA", qtd: 1 }, { codigo: "ZT-3", nome: "CABO", qtd: 1 }];
const ia = (pecas: unknown[], texto: string) => lerDaIa(`Aqui está:\n${JSON.stringify({ pecas })}`, texto, P);

const t = "o rotor sai a 1.250,50 cada, chega amanhã. escova não tenho. cabo 40";
const a = ia([{ n: 1, tem: true, preco: 1250.5, qtd: null, prazo: "24 horas", duvida: null }, { n: 2, tem: false }, { n: 3, tem: true, preco: 45, prazo: "logo" }, { n: 9, tem: true, preco: 1 }], t)!;
ok(a.get("ZT-1")!.preco === 1250.5 && a.get("ZT-1")!.prazo === "24 horas" && a.get("ZT-1")!.duvida === null, "lê o preço escrito com ponto e vírgula", a.get("ZT-1"));
ok(a.get("ZT-2")!.naoTem && a.size === 3, "não tem, e ignora peça fora da lista");
ok(/não está escrito/.test(a.get("ZT-3")!.duvida ?? "") && a.get("ZT-3")!.prazo === null, "preço inventado vira dúvida e prazo solto não entra", a.get("ZT-3"));
ok(/mais de uma vez/.test(ia([{ n: 1, tem: true, preco: 40 }, { n: 1, tem: true, preco: 50 }], "40 ou 50")!.get("ZT-1")!.duvida ?? ""), "a mesma peça duas vezes vira dúvida");
ok(lerDaIa("não entendi", t, P) === null && lerDaIa("{\"x\":1}", t, P) === null && ia([{ n: 1, tem: null, preco: -3 }, null, "x"], t)!.size === 0, "saída estranha não preenche nada");

const fixa = lerRetorno("ZT-1 R$ 50,00 2 horas\nZT-2 não tenho", ["ZT-1", "ZT-2"]);
ok(leuTudo(fixa, ["ZT-1", "ZT-2"]) && !leuTudo(fixa, ["ZT-1", "ZT-2", "ZT-3"]), "leitura fixa completa não gasta IA");
const j = juntar(fixa, new Map([["ZT-1", { naoTem: false, preco: 55, qtd: null, prazo: null, duvida: null }]]));
ok(/duas leituras/.test(j.get("ZT-1")!.duvida ?? "") && j.get("ZT-1")!.prazo === "2 horas" && j.get("ZT-2")!.naoTem, "as duas leituras discordam: o PCP confere", j.get("ZT-1"));
const env = textoParaLer("tenho", P);
ok(/1\. código ZT-1, ROTOR, 2 un\./.test(env) && !/OS |cliente/i.test(env), "para a IA vão só código, nome e quantidade", env);
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo"); process.exit(falhas ? 1 : 0);
