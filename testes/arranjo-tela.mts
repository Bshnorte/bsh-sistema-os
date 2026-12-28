// Largura das colunas da Central. Uso: node --experimental-strip-types testes/arranjo-tela.mts
import { arrastar, colunas, filaFechada, lerArranjo, PADRAO } from "../src/lib/arranjo-tela.ts";
let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
ok([null, "", "{", "null", "3", '{"fila":"x","modo":"y"}'].every((t) => igual(lerArranjo(t), PADRAO)), "guardado estragado vira o padrão");
ok(lerArranjo('{"fila":5,"conversa":99999}').fila === 200 && lerArranjo('{"fila":5,"conversa":99999}').conversa === 1600, "largura absurda é corrigida");
const a = arrastar(PADRAO, "conversa", 520, 1330);
ok(a.conversa === 520 && igual(lerArranjo(JSON.stringify(a)), a), "guarda e volta igual");
ok(arrastar(PADRAO, "conversa", 5000, 1330).conversa === 1330 - 270 - 20 - 340 && arrastar(PADRAO, "conversa", 10, 1330).conversa === 280 && arrastar(PADRAO, "fila", 10, 1330).fila === 200, "a negociação nunca some, nem as colunas");
const c = { ...PADRAO, modo: "conversa" as const };
ok(filaFechada(c) && /^44px .*min\(62%, 100% - 404px\)$/.test(colunas(c)), "conversa grande recolhe a fila");
ok(arrastar(c, "conversa", 600, 1330).fechada && arrastar(c, "conversa", 600, 1330).modo === "igual" && !arrastar(c, "fila", 300, 1330).fechada, "arrastar sai do modo grande sem mexer na fila; arrastar a fila abre");
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo."); process.exit(falhas ? 1 : 0);
