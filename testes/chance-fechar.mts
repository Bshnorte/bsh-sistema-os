// Chance de fechar (gestor, 20/12/2026): cliente + máquina + financeiro, Hunter acima de 50% da nova.
// Uso: node --experimental-strip-types testes/chance-fechar.mts
import { chanceDeFechar, classeMaquina, lerListaLinhas, linhasValidas, LINHAS_PADRAO, notaCliente, sugestaoHunter } from "../src/lib/chance-fechar.ts";
import { LIMITES_PADRAO, riscoFechamento, rotuloNivel } from "../src/lib/riscos-revisao.ts";
import type { Calculo } from "../src/lib/revisao-ia.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const L = LIMITES_PADRAO;

// Classe da máquina
ok(classeMaquina("FURADEIRA PSB 500 RE BOSCH", 900, LINHAS_PADRAO, L).classe === "hobby", "Bosch verde (PSB) = hobby, mesmo com nova cara");
ok(classeMaquina("MARTELO GSH 11 E 220V", null, LINHAS_PADRAO, L).classe === "industria", "GSH 11 = indústria pela lista");
ok(classeMaquina("ESMERILHADEIRA M9510B MAKITA", null, LINHAS_PADRAO, L).classe === "hobby", "Makita M9510 = hobby");
ok(classeMaquina("GWS 850 127V", 700, LINHAS_PADRAO, L).classe === "profissional", "fora da lista, nova R$ 700 = profissional");
ok(classeMaquina("GWS 850 127V", 2000, LINHAS_PADRAO, L).classe === "industria", "fora da lista, nova R$ 2.000 = indústria");
ok(classeMaquina("GWS 850 127V", null, LINHAS_PADRAO, L).classe === null, "sem lista e sem preço = indeterminada");
ok(classeMaquina("GBH 2-24 D", null, LINHAS_PADRAO, L).classe === null, "GBH 2 não casa com GBH 5 (começo de palavra)");
ok(lerListaLinhas("psb, pst\nGSH 11").join("|") === "PSB|PST|GSH 11", "lista do formulário: vírgula ou linha, maiúsculas");
ok(linhasValidas({ hobby: ["x", "ab"] }).hobby.join() === "AB" && linhasValidas(null).industria.length === LINHAS_PADRAO.industria.length, "linhas: inválido volta ao padrão");

// Cliente
ok(notaCliente({ os: 0, aprovadas: 0, recusadas: 0, mesmaMaquina: null, empresa: false, excecao: false }).nota === 50, "cliente novo = 50 (neutro)");
ok(notaCliente({ os: 5, aprovadas: 4, recusadas: 1, mesmaMaquina: null, empresa: false, excecao: false }).nota === 80, "aprovou 4 de 5 = 80");
const mm = notaCliente({ os: 3, aprovadas: 1, recusadas: 2, mesmaMaquina: { numero: "90000", total: 500 }, empresa: true, excecao: false });
ok(mm.nota === 100 && mm.motivos[0].includes("mesma máquina"), "mesma máquina com valor parecido + empresa = 100, motivo no topo");
ok(notaCliente(undefined).nota === null, "revisão antiga sem cliente = sem dado");

// Global e Hunter
const pecas = [
  { nome: "Induzido", codigo: "1614010245", codigoAtual: null, cobrado: 300, custo: 150 },
  { nome: "Escova", codigo: "1607000V37", codigoAtual: null, cobrado: 40, custo: 15 },
];
const base = {
  os: { equipamento: "MARTELO GBH 2-24 D 127V", garantia: false }, totais: { total: 600 }, pecas,
  maquinaNova: { preco: 1000 }, historico: null,
  doadorasInfo: [{ trocas: ["1607000V37"] }],
  cliente: { os: 4, aprovadas: 4, recusadas: 0, mesmaMaquina: null, empresa: false, excecao: false },
};
const h = sugestaoHunter(base, L);
ok(!!h && h.pecas.length === 1 && h.pecas[0].nome === "Induzido" && h.novoTotal === 450 && h.pctNova === 45, `Hunter: 60% da nova, induzido da doadora pelo custo = R$ 450 (45%) (${JSON.stringify(h)})`);
ok(sugestaoHunter({ ...base, totais: { total: 400 } }, L) === null, "até 50% da nova: sem sugestão do Hunter");
const c = chanceDeFechar(base, LINHAS_PADRAO, L);
// cliente 100, máquina profissional (nova 1000) 65, financeiro 60% = 30 -> (100*40 + 65*30 + 30*30)/100 = 68,5 -> 69
ok(c.chance === 69 && c.faixa === "media", `chance ponderada 69% = média (${c.chance})`);
ok(chanceDeFechar({ ...base, os: { ...base.os, garantia: true } }, LINHAS_PADRAO, L).faixa === "indeterminada", "garantia: não se aplica");
const r = riscoFechamento(base as unknown as Calculo, L);
ok(r.nivel === "moderado" && rotuloNivel(r) === "Chance média de fechar (69%)" && r.acao.includes("Hunter"), `cartão: chance média (69%), ação = avaliar Hunter (${rotuloNivel(r)} · ${r.acao})`);
const alta = riscoFechamento({ ...base, totais: { total: 250 } } as unknown as Calculo, L);
ok(alta.nivel === "baixo" && rotuloNivel(alta).startsWith("Alta chance de fechar"), `25% da nova + bom cliente = alta chance (${rotuloNivel(alta)})`);

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
if (falhas) process.exit(1);
