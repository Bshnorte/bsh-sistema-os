// Informativos do modelo: ordem, ligação mais forte, trecho da busca e link na página.
// Uso: node --experimental-strip-types testes/informativos.mts
import { ligacaoMaisForte, linkNaPagina, ordenarInformativos, paginaFichaTecnica, trechoDaPagina, type Informativo } from "../src/lib/informativos.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "OK    " : "FALHA "}${nome}${ok ? "" : ` => ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}

const doc = (id: string, ligacao: Informativo["ligacao"], ano: number | null): Informativo => ({
  id, fabricante: "Bosch", tipo: "manual", titulo: id, numero: "", ano, url: "https://x/a.pdf", paginas: 10, uso: "publico", observacao: "", ligacao,
});

igual("ligação mais forte", ligacaoMaisForte(["modelo", "codigo_familia"]), "codigo_familia");
igual("ligação exata vence", ligacaoMaisForte(["modelo", "codigo_exato", "codigo_familia"]), "codigo_exato");
igual("sem ligação = modelo", ligacaoMaisForte([]), "modelo");
igual("ordem: ligação e depois ano", ordenarInformativos([doc("a", "modelo", 2025), doc("b", "codigo_exato", 2010), doc("c", "codigo_exato", 2018)]).map((d) => d.id), ["c", "b", "a"]);
igual("link na página do PDF", linkNaPagina("https://x/m.pdf", 9), "https://x/m.pdf#page=9");
igual("link de vídeo sem página", linkNaPagina("https://youtu.be/abc", 9), "https://youtu.be/abc");

const texto = "Manutenção e limpeza\nRetire o plugue da tomada.\n" + "x ".repeat(200) + "Em caso de desgaste das escovas de carvão, leve a ferramenta à assistência autorizada. " + "y ".repeat(200);
const t = trechoDaPagina(texto, "escovas", 120);
igual("trecho mostra a palavra marcada", t.includes("[[escovas]]"), true);
igual("trecho cortado com reticências", t.startsWith("…") && t.endsWith("…"), true);
igual("trecho curto", t.replace(/\[\[|\]\]/g, "").length <= 125, true);
igual("busca sem acento acha com acento", trechoDaPagina("Lubrificação da engrenagem", "lubrificacao").includes("[[Lubrificação]]"), true);
igual("acento: marca o trecho certo", trechoDaPagina("Faça a lubrificação da engrenagem", "lubrificacao"), "Faça a [[lubrificação]] da engrenagem");
igual("sem termo: começo da página", trechoDaPagina("Avisos de segurança gerais", ""), "Avisos de segurança gerais");


// Ficha técnica: página de "Dados técnicos" com a tabela (casos reais dos manuais Bosch/Makita).
const pg = (pagina: number, texto: string) => ({ pagina, texto });
igual("ficha: título + tabela vence citação solta", paginaFichaTecnica([
  pg(10, "deveriam ser considerados os períodos nos quais o aparelho dados técnicos."),
  pg(11, "Dados técnicos\nSerra mármore GDC 150\nNúmero de produto 3 601 E48 6..\nPotência nominal absorvida W 1500\nNº de rotações em vazio rpm 12200"),
]), { pagina: 11, pontos: 12 });
igual("ficha Makita: ESPECIFICAÇÕES", paginaFichaTecnica([pg(3, "ESPECIFICAÇÕES\nModelo HR2470\nCapacidades Concreto 24 mm\nRotação sem carga 0 - 1.100\nPeso líquido 2,6 kg")])?.pagina, 3);
igual("ficha: sem página clara = null", paginaFichaTecnica([pg(1, "Indicações de segurança. Tensão nominal da rede."), pg(2, "Manutenção e limpeza")]), null);

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
