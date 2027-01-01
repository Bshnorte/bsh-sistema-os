// Busca do Painel de OS (fase 1 da retirada, 31/12/2026). Dados FICTÍCIOS.
// Uso: node --experimental-strip-types testes/busca-painel.mts
import { diferenca, FORA, PARECIDO, semPrefixoOs, som } from "../src/lib/busca-painel.ts";
import { filtro, lerFiltros, notaDoPainel, ordenarPainel, testeDaBusca, type OsFiltravel } from "../src/lib/painel-filtros.ts";
import { situacaoDoPainel } from "../src/lib/painel.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const datas = { hoje: "2026-12-31", proximo: "2027-01-02" };
let id = 0;
const os = (numero: string, cliente: string, telefone = "", x: Partial<OsFiltravel> = {}): OsFiltravel => {
  const s = situacaoDoPainel(x.situacao ?? "serviço concluído");
  return { bling_id: ++id, numero, cliente, telefone, situacao: "serviço concluído", chave: s.chave, grupo: s.grupo, data: "2026-12-20", pessoa: "fisica", maquina: "ESMERILHADEIRA M9510", marca: "Makita",
    dias: 1, faixa: "ok", falta: 100, chance: null, vendedor: 1, acao: "Avisar o cliente", textoBusca: "", dataPrevista: null, taxaReceber: null, ...x };
};
const L = [
  os("94959", "Maxwel de Almeida Exemplo", "92991234567", { falta: 10 }),
  os("94960", "MAXWELL EXEMPLO TESTE", "92988887777", { falta: 900, situacao: "Em andamento" }),
  os("94961", "Maxuel Ferreira", "9233334444"),
  os("94962", "João da Silva", "92981110001"),
  os("94963", "Joao Silva Neto", "92981110002", { vendedor: 2 }),
  os("94964", "José Lima", "92981110003"),
  os("94965", "Josefa Lira", "92981110004"),
  os("94966", "Maria Souza", "92981110005"),
  os("94967", "Mário Sousa", "92981110006"),
  os("94968", "Luiz Gonçalves", "92981110007", { maquina: "MARTELETE GBH 2-24 D", marca: "Bosch" }),
  os("94969", "Cliente não ligado", "92981110008", { clienteBling: "Wellington Teste" }),
  os("94970", "Marlete Prado", "92981110009"),
  os("94971", "JN Comércio Ltda", "9732221111", { textoBusca: "whatsapp: (92) 99555-6677 (carlos)" }),
  os("85123", "Thiago Raphael", "11981110010"),
  os("94972", "Maximiano Reis", "92981110011"),
];
/** Achadas em ordem: as certas, "|", as parecidas. */
const busca = (q: string) => {
  const nota = notaDoPainel(q), l = ordenarPainel(L.filter((o) => nota(o) < FORA), "", datas, q);
  const n = (f: (o: OsFiltravel) => boolean) => l.filter(f).map((o) => o.numero).join();
  return `${n((o) => nota(o) < PARECIDO)}|${n((o) => nota(o) >= PARECIDO)}`;
};
const igual = (q: string, esperado: string, t: string) => { const r = busca(q); ok(r === esperado, `${t}: "${q}" → ${r}${r === esperado ? "" : ` (esperado ${esperado})`}`); };
const conj = (q: string) => busca(q).split("|").map((x) => x.split(",").sort().join());

// Nomes
for (const q of ["maxwel", "Maxwell", "MAXUEL", "maxuell"]) ok(["94959", "94960", "94961"].every((n) => busca(q).includes(n)), `"${q}" acha os três jeitos de escrever: ${busca(q)}`);
igual("maxwel", "94959,94960|94961", "o escrito igual vem antes do que começa igual, mesmo valendo menos; o parecido, no fim");
igual("maxwel almeida", "94959|", "nome e sobrenome");
igual("exemplo almeida maxwell", "|94959", "sobrenomes fora de ordem e grafia diferente");
ok(conj("João da Silva")[0] === "94962,94963" && conj("joao silva")[0] === "94962,94963" && conj("silva joao")[0] === "94962,94963", "João da Silva = joao silva = silva joao");
ok(busca("João da Silva").startsWith("94962"), "nome completo igual vem primeiro");
ok(conj("jaoo silva")[1] === "94962,94963", "letras invertidas");
igual("luis gonsalves", "|94968", "Luis Gonsalves acha Luiz Gonçalves");
igual("tiago rafael", "|85123", "Tiago Rafael acha Thiago Raphael");
igual("welington", "|94969", "OS sem cliente ligado é achada pelo nome do contato no Bling");
igual("max well almeida", "|94959", "nome separado de outro jeito");
ok(conj("max").join("|") === "94959,94960,94961,94972|", "nome incompleto é direto, sem marca de parecido");
ok(!busca("lima").includes("94965"), "Lima não acha Lira");
ok(!busca("maria").includes("94967") && busca("maria souza") === "94966|", "Maria não acha Mário");
ok(!busca("martelete").includes("94970") && busca("martelete") === "94968|", "martelete não acha Marlete");
igual("luis martelete", "|94968", "nome parecido junto com a máquina");

// Telefone
for (const q of ["92991234567", "(92) 99123-4567", "+55 92 99123-4567", "092 99123 4567", "99123-4567", "9123-4567", "(92) 9123.4567", "4567"]) igual(q, "94959|", "telefone em qualquer formato");
igual("(11) 99123-4567", "|", "DDD diferente não é o mesmo telefone");
igual("(92) 99555-6677", "94971|", "telefone anotado nas observações");
igual("maxwell 7777", "94960|", "nome e final do telefone");

// Nº da OS
for (const q of ["94959", "OS 94959", "os94959", "O.S. nº 94959", "OS-94959"]) ok(busca(q).split(/[,|]/)[0] === "94959", `nº da OS inteiro: "${q}" → ${busca(q)}`);
igual("85123", "85123|", "nº inteiro");
igual("851", "85123|", "começo do nº");
igual("959", "94959|", "fim do nº");
ok(semPrefixoOs("Osvaldo") === "Osvaldo" && semPrefixoOs("os 12") === "12", "Osvaldo não perde o Os");

// O que já funcionava continua: tudo que a busca direta acha, esta também acha
for (const q of ["m9510", "m 9510", "gbh2 24d", "makita", "avisar", "carlos", "jn comercio", "9496", "ze", "esmerilhadeira makita", "949", "2-24"]) {
  const antes = L.filter(testeDaBusca(q)), nota = notaDoPainel(q);
  ok(antes.every((o) => nota(o) < PARECIDO), `"${q}" continua achando ${antes.length} OS`);
}
ok(busca("---") === "|", "só sinais não mostra tudo");
ok(L.every((o) => notaDoPainel("  ")(o) === 0), "vazio mostra tudo");

// Com os filtros da tela, e a ordem escolhida dentro de cada grupo
const f = lerFiltros({ q: "joao silva", vend: "1" }, { meu: "", sits: "" }, []);
ok(L.filter((o) => filtro(f, { ...datas, estadiaDesde: 8 })(o)).map((o) => o.numero).join() === "94962", "o filtro de vendedor continua valendo com a busca");
ok(ordenarPainel(L.filter((o) => notaDoPainel("exemplo")(o) < FORA), "valor", datas, "exemplo").map((o) => o.numero).join() === "94960,94959", "dentro do mesmo grupo vale a ordem escolhida");
ok(som("Maxwell") === som("Maxuel") && diferenca("abc", "acb", 1) === 1 && diferenca("abc", "xyz", 1) === 2, "som e diferença");

const maq = (q: string, maquina: string) => notaDoPainel(q)({ ...L[0], bling_id: 9999, maquina, cliente: "Outro Nome", clienteBling: undefined });
ok(maq("esmerilhadera", "ESMERILHADEIRA M9510") < PARECIDO && maq("parafuzadeira gsr", "PARAFUSADEIRA GSR 120") < PARECIDO && maq("lixadeira", "FURADEIRA HP1640") === FORA, "máquina escrita com erro acha, sem marcar como nome parecido");

// Rápida o bastante para agir enquanto se digita
const muitas = Array.from({ length: 1500 }, (_, i) => ({ ...L[i % L.length], bling_id: 10000 + i }));
notaDoPainel("aquece")(muitas[0]); const t0 = performance.now();
for (const q of ["maxw", "maxwe", "maxwell", "maxwell almeida", "99123-4567"]) { const nota = notaDoPainel(q); muitas.forEach(nota); }
const ms = (performance.now() - t0) / 5;
ok(ms < 60, `1.500 OS em ${ms.toFixed(1)} ms por busca`);

console.log(falhas ? `${falhas} FALHA(S)` : "Tudo certo");
process.exit(falhas ? 1 : 0);
