// Picking na térmica MP-4200 TH (comandos ESC/POS). Nada é impresso.
// Uso: node --experimental-strip-types testes/picking-termica.mts
import { comandosPicking, impressoraErrada, juntarColeta, PAPEL_TESTE, PAPEL_TESTE_10, pickingBase64, quebrar, SEM_SACOLAS, textoEstoque, textoTermica, type PapelTermica } from "../src/lib/picking-termica.ts";

import { lerLocal, ordemRota, ROTA, textoLocal } from "../src/lib/rota-estoque.ts";
import type { Reserva } from "../src/lib/reservas.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const cortes = (s: string) => s.split("\x1bi").length - 1;

const p = (chave: string, qtd: number, local: string, sit = "") => ({ chave, codigo: chave, nome: `Peça ${chave}`, qtd, sit, local, saldo: 3 });
const na = (sacola: number, qtd = 1, mais: Partial<Reserva> = {}): Reserva => ({ sacola, qtd, n: String(sacola), maq: "", saida: null, origem: "Estoque", conta: true, ...mais });
const lote: PapelTermica = { lote: 12, sacolas: { X: [na(2)], Y: [na(8, 1, { conta: false, origem: "Hunter OS 90000" }), na(6, 1, { conta: false, entrada: "falta", origem: "Compra Loja" })] }, folhas: [
  { n: "94254", maq: "SERRA MÁRMORE", sacola: 1, saida: "sai seg 28/12", pecas: [p("X", 1, "B-2"), p("Y", 1, ""), p("Z", 1, "A-1", "ok")] },
  { n: "95081", maq: "FURADEIRA", sacola: 2, saida: "sai ter 29/12", pecas: [p("X", 2, "B-2")] },
] };
const um = comandosPicking({ ...PAPEL_TESTE }, "pickings"), tudo = comandosPicking(lote, "tudo");

ok(um.startsWith("\x1b@\x1d\xf9\x20\x01"), "zera a impressora e só depois entra em ESC/POS, sem gravar o modo");
ok(!tudo.includes("\x1d\xf9\x35"), "nunca usa o comando que grava o modo na impressora");
ok(um.endsWith("\x1d\xf9\x1f1"), "devolve o modo de antes no fim");
ok(um.includes("\x1d!\x77\x1bE\x01S7\n"), "número da sacola no maior tamanho");
ok(cortes(um) === 1 && cortes(tudo) === 3 && cortes(comandosPicking(lote, "coleta")) === 1, "um corte por papel: coleta e cada picking");
ok(tudo.includes("1o / LOTE 12") && tudo.includes("2o / LOTE 12"), "ordem e lote em cada picking");
const c = juntarColeta(lote.folhas);
ok(c.length === 2 && c[0].codigo === "X" && c[0].qtd === 3 && c[1].codigo === "Y", "coleta soma a peça igual, pula a que já está na sacola e deixa sem local no fim");
ok(juntarColeta([{ pecas: [{ ...p("X", 2, "B"), sit: "falta", tem: 1 }] }])[0].qtd === 1, "coleta não pede de novo o que já está na sacola");
// Os três números em todo papel (gestor, 28/12/2026).
const plano = (t: string) => t.replace(/\x1d![\s\S]|\x1bE[\s\S]/g, "").replace(/\n/g, " ");
for (const tipo of ["pickings", "coleta"] as const) {
  const onde = tipo === "coleta" ? "supermercado" : "picking", papel = plano(comandosPicking(lote, tipo));
  ok(papel.includes("estoque 3, livres 2, sacolas S2/1"), `${onde}: estoque, livres e sacolas`);
  ok(papel.includes("estoque 3, livres 3, sacolas S8/1 Hunter, S6/1 sem entrada"), `${onde}: peça do Hunter e comprada sem entrada aparecem e não descontam`);
  ok(plano(comandosPicking({ ...lote, sacolas: {} }, tipo)).includes("estoque 3, livres 3, sem sacola"), `${onde}: sem sacola, diz que não tem`);
  const falhou = plano(comandosPicking({ ...lote, sacolas: null }, tipo));
  ok(falhou.includes(textoTermica(SEM_SACOLAS)) && falhou.includes("estoque 3, sacolas nao lidas") && !falhou.includes("livres"), `${onde}: leitura das sacolas falhou, o papel avisa e não inventa o livre`);
  ok(!papel.includes(textoTermica(SEM_SACOLAS)), `${onde}: com a leitura certa, sem aviso`);
}
ok(plano(comandosPicking(lote, "coleta")).startsWith("\x1b@") && plano(comandosPicking(lote, "coleta")).includes("SUPERMERCADO"), "a lista conferida é a do supermercado");
ok(textoEstoque({ chave: "X", saldo: null }, { X: [na(5)] }) === "estoque ?, sacolas S5/1" && textoEstoque({ chave: "X", saldo: 0 }, {}) === "estoque 0, livres 0, sem sacola", "sem o Bling, a sacola aparece mesmo assim");
ok(textoTermica("Ação – peça\x1bi\n2º") === "Acao - peca i 2o", "sem acento e sem comando escondido no nome");
ok(quebrar("A".repeat(45), 40).join("|") === `${"A".repeat(40)}|${"A".repeat(5)}`, "código comprido não estoura a bobina");
// Nenhuma linha passa da largura, contando o tamanho da letra.
let vezes = 1, larga = 0;
for (const m of tudo.matchAll(/\x1d!([\s\S])|\x1bE[\s\S]|\x1d\xf9\x1f1|\x1b[@i]|\x1bt\x02|\x1d\xf9 \x01|([^\n\x1b\x1d]+)/g)) {
  if (m[1] !== undefined) vezes = (m[1].charCodeAt(0) & 7) + 1;
  else if (m[2]) larga = Math.max(larga, m[2].length * vezes);
}
ok(larga > 0 && larga <= 40, `cabe na bobina (linha mais larga: ${larga} de 40)`);
ok(Buffer.from(pickingBase64(lote, "tudo"), "base64").toString("latin1") === tudo, "base64 guarda os bytes dos comandos");
const dez = comandosPicking(PAPEL_TESTE_10, "pickings");
ok(cortes(dez) === 1 && PAPEL_TESTE_10.folhas[0].pecas.every((x) => dez.includes(x.codigo)) && PAPEL_TESTE_10.folhas[0].pecas.length === 10, "teste com 10 peças: todas no papel, um corte só");
ok(impressoraErrada("Microsoft Print to PDF") && impressoraErrada("Argox OS-214 plus series PPLA") && !impressoraErrada("MP-4200 TH"), "recusa impressora que não é a térmica");

// Caminho pelo estoque (gestor, 26/12/2026).
const em = (l: string[]) => l.map((local) => ({ local })).sort(ordemRota).map((x) => x.local).join(" | ");
ok(ROTA.map((r) => r.id).join(" ") === "G H B A PRAT C D E LOC", "ida pela esquerda, PRAT no fundo, volta pela direita");
ok(em(["LOC 2", "E 1", "D7 CX1", "C 3", "PRAT 1 PT5", "A 5", "B 6", "H1 PT9", "G7"]) === "G7 | H1 PT9 | B 6 | A 5 | PRAT 1 PT5 | C 3 | D7 CX1 | E 1 | LOC 2", "estantes na ordem do caminho");
ok(em(["G2 PT51", "G1 PT10", "G1 PT9", "LOC 10", "LOC 9", "G4", "G4 PT85"]) === "G1 PT9 | G1 PT10 | G2 PT51 | G4 PT85 | G4 | LOC 9 | LOC 10", "prateleira de baixo para cima, pote do menor ao maior");
ok(em(["", "AMCOR", "LOC 65", "G8", "G1"]) === "G1 | LOC 65 | AMCOR | G8 | ", "local não entendido no fim, sem local por último");
const lidos: [string, string][] = [["G1 PT48 *", "G1 PT48"], ["H3 POT 74", "H3 PT74"], ["PRAT 03 P50", "PRAT 3 PT50"], ["F5 P 108", "PRAT 5 PT108"], ["CAIXA G5", "G5"], ["D7 CX1 *", "D7 CX1"], ["GAV61", "LOC 61"], ["GAV 19", "LOC 19"], ["H388", "H3 PT88"], ["H1-PT 01", "H1 PT1"], ["H5- PT 26", "H5 PT26"], ["G3-PT124*", "G3 PT124"], ["G5 P´116", "G5 PT116"], ["D6 4 *", "D6 4"], ["D 6-4 *", "D6 4"], ["B5 CARCAÇA", "B5 CARCAÇA"], ["D5 CX", "D5 CX"], ["LOC 01", "LOC 1"]];
const errados = lidos.filter(([a, b]) => textoLocal(a) !== b || textoLocal(b) !== b || !lerLocal(b));
ok(!errados.length, `lê as escritas do Bling${errados.map(([a]) => `, errou ${a}: ${textoLocal(a)}`).join("")}`);
ok(["LOJA *", "OFICINA", "1", "CX 3", "AMA2", "F000605052", "G8 PT1", "PRAT 6", "LOC 66", "GAV0", "D388", ""].every((x) => lerLocal(x) === null), "não inventa lugar para o que não é do estoque");
const rota = comandosPicking({ lote: 3, folhas: [{ ...lote.folhas[0], pecas: [p("U", 1, "LOC 3"), p("V", 1, "G2 PT51"), p("W", 1, "G1 PT4")] }] }, "tudo");
ok(rota.split("ESTANTE G, LADO ESQUERDO").length === 2 && rota.includes("ESCANINHOS, LADO DIREITO") && rota.indexOf("G1 PT4") < rota.indexOf("G2 PT51") && rota.indexOf("G2 PT51") < rota.indexOf("LOC 3"), "térmica: um título por estante, na ordem");
ok(rota.lastIndexOf("G1 PT4") < rota.lastIndexOf("G2 PT51") && rota.lastIndexOf("G2 PT51") < rota.lastIndexOf("LOC 3"), "o picking de cada sacola segue a mesma ordem");

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
