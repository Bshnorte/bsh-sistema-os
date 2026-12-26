// Picking na térmica MP-4200 TH (comandos ESC/POS). Nada é impresso.
// Uso: node --experimental-strip-types testes/picking-termica.mts
import { comandosPicking, impressoraErrada, juntarColeta, PAPEL_TESTE, PAPEL_TESTE_10, pickingBase64, quebrar, textoEstoque, textoTermica, type PapelTermica } from "../src/lib/picking-termica.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const cortes = (s: string) => s.split("\x1bi").length - 1;

const p = (chave: string, qtd: number, local: string, sit = "") => ({ chave, codigo: chave, nome: `Peça ${chave}`, qtd, sit, local, saldo: 3 });
const lote: PapelTermica = { lote: 12, folhas: [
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
ok(um.includes("estoque 8, S5/2 S9/1\n") && !comandosPicking({ ...lote, folhas: [{ ...lote.folhas[0], pecas: [{ ...p("X", 1, ""), saldo: null }] }] }, "pickings").includes("estoque"), "estoque em letra pequena, com as outras sacolas; sem leitura do Bling não aparece");
ok(textoEstoque({ saldo: null, outras: "S5/1" }) === "S5/1" && textoEstoque({ saldo: 0, outras: "" }) === "estoque 0", "sem o Bling, a sacola aparece mesmo assim");
ok(juntarColeta([{ pecas: [{ ...p("X", 1, "B"), outras: "S2/1 S5/1" }] }, { pecas: [{ ...p("X", 1, "B"), outras: "S5/1 S9/1" }] }])[0].outras === "S2/1 S5/1 S9/1", "coleta junta as sacolas das OS sem repetir");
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

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
