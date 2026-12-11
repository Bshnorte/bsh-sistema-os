// Etiqueta da Argox: tem de sair IGUAL à do Make (cenário Boas-vindas 7083441).
// Uso: node --experimental-strip-types testes/etiqueta.mts
import { comandosEtiqueta, dataEtiqueta, estadoDoTrabalho, etiquetaBase64, primeiraLinha, textoEtiqueta } from "../src/lib/etiqueta.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

// Mesma montagem do Make: "~" = STX, "^" = SOH, "|" = CRLF.
function comoOMake(numero: string, dt: string, nome: string, eq: string) {
  const s = "~n|~M1500|~O0220|~V0|~f322|^D|~L|m|D11|H15|141100002350040OS " + numero + "|121100001700040Entrada: " + dt + "|121100001050040" + nome + "|121100000400040" + eq
    + "|141100002350490OS " + numero + "|121100001700490Entrada: " + dt + "|121100001050490" + nome + "|121100000400490" + eq + "|Q0001|E|";
  return s.replaceAll("~", "\x02").replaceAll("^", "\x01").replaceAll("|", "\r\n");
}

const nossa = comandosEtiqueta({ numero: "94995", data: "2026-12-11", cliente: "José da Silva Construções Ltda", equipamento: "Martelete GBH 2-24 D 220V Bosch\nsem maleta" });
ok(nossa === comoOMake("94995", "11/12/2026", "JOSE DA SILVA CONSTRUCOE", "MARTELETE GBH 2-24 D 220"), "igual à etiqueta do Make (2 lado a lado)");
ok(textoEtiqueta("Ação ç ã é") === "ACAO C A E", "maiúsculas sem acento");
ok(textoEtiqueta("x".repeat(40)).length === 24, "corta em 24 letras");
ok(textoEtiqueta("A|B") === "A B", "barra vertical não quebra o comando");
ok(primeiraLinha("linha 1\nlinha 2") === "linha 1", "só a 1ª linha do equipamento");
ok(dataEtiqueta("2026-12-01T10:00:00") === "01/12/2026" && dataEtiqueta("0000-00-00") === "" && dataEtiqueta(null) === "", "data DD/MM/AAAA");
ok(Buffer.from(etiquetaBase64({ numero: "1", data: null, cliente: null, equipamento: null }), "base64").toString("latin1").startsWith("\x02n\r\n"), "base64 começa no comando da Argox");
ok(estadoDoTrabalho("done") === "impressa" && estadoDoTrabalho("expired") === "falhou" && estadoDoTrabalho("error") === "falhou", "done/expired/error");
ok(estadoDoTrabalho("new") === "na_fila" && estadoDoTrabalho("sent_to_client") === "na_fila" && estadoDoTrabalho(null) === "na_fila", "new/sent_to_client = na fila");

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
