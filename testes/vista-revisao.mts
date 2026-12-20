// Vista explodida colorida na revisão: casamento das peças da OS com o desenho.
// Uso: node --experimental-strip-types testes/vista-revisao.mts
import { casarVista, marcadasPorPagina, type PecaVista } from "../src/lib/vista-revisao.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const v = (pagina: number, ordem: number, posicao: string, codigo: string, caixa: [number, number, number, number] | null, sub: string | null = null): PecaVista =>
  ({ pagina, ordem, posicao, codigo, substitutoFormatado: sub, caixa });

const vista = [
  v(1, 1, "12", "F000605185", [10, 10, 20, 20]),
  v(1, 2, "12", "F000605185", [30, 30, 40, 40]),          // Bosch repete a posição com outra coordenada
  v(1, 3, "20", "1615819028", [50, 50, 60, 60], "1 600 A01 U33"), // código antigo com substituto
  v(2, 4, "40", "1617000556", [5, 5, 9, 9]),
  v(2, 5, "88", "1619P01234", null),                       // na lista, sem ponto no desenho
];
const { pecas, marcas } = casarVista(vista, [
  { codigo: "F000605185", nome: "Induzido" },
  { codigo: "1600A01U33", nome: "Mancal" },                 // casa pelo substituto
  { codigo: "1 617 000 556", nome: "Eixo" },                // formato com espaços
  { codigo: "1619P01234", nome: "Sem ponto" },
  { codigo: "9999999999", nome: "Fora da vista" },
  { codigo: "", nome: "Sem código" },
], ["1617000556"]);

ok(pecas[0].situacao === "marcada" && pecas[0].posicoes.length === 1 && marcas.has("1-1") && marcas.has("1-2"), "posição repetida: marca as duas coordenadas, lista o nº uma vez");
ok(pecas[1].situacao === "marcada" && marcas.get("1-3")?.pedida === true, "casa pelo código atual (substituto) da vista");
ok(pecas[2].situacao === "marcada" && pecas[2].hunter && marcas.get("2-4")?.hunter === true, "código com espaços casa; Hunter vira contorno verde");
ok(marcas.get("1-1")?.hunter === false, "peça sem doadora não tem contorno verde");
ok(pecas[3].situacao === "sem_posicao" && !marcas.has("2-5"), "na lista da vista sem ponto: pendência, sem marca");
ok(pecas[4].situacao === "fora" && pecas[4].posicoes.length === 0, "fora da vista: sem correspondência, nada marcado");
ok(pecas[5].situacao === "fora", "sem código: nunca marca por aproximação");
const pp = marcadasPorPagina(vista, marcas);
ok(pp.get(1) === 2 && pp.get(2) === 1, "conta peças marcadas por página (posição repetida conta 1)");
const casoAtual = casarVista(vista, [{ codigo: "1615819028X", codigoAtual: "1 600 A01 U33", nome: "Mancal antigo" }], []);
ok(casoAtual.pecas[0].situacao === "marcada", "usa o código atual do de/para da OS");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
