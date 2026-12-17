// Revisão da IA das OS orçadas: contas, cor, linha das observações, parecer e PDF.
// Uso: node --experimental-strip-types testes/revisao-ia.mts
import { writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  alertasFixos, osEmGarantia, coberto, calcularPeca, calcularTotais, escolherMaquinaNova, faixaDaOs, lerParecer, linhaObs, obsComRevisao, pareceMaquina, piorCor,
  textoParaIA, type Calculo,
  precoSugeridoMakita, textoEstoque, linhasInviavel, obsComInviavel,
  pontosBloqueio, lerAvaliacao, resultadoDaAvaliacao, podeLiberar, linhaLiberadaComJustificativa, oQueCorrigir, motivoDevolverSugerido,
  textoJustificativa, NOME_RESULTADO, type Justificativa,
} from "../src/lib/revisao-ia.ts";
import { gerarPdfRevisao } from "../src/lib/revisao-ia-pdf.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const base = { saldo: 0, cadastrada: true, precoCadastro: null, codigoAtual: null, saldoAtual: null, notas: [] as string[] };

// Peças da OS 95036 (exemplo aprovado pelo gestor): total das peças 1.060,99, custo 495,61.
const linhas: [string, string, number, number, number][] = [
  ["Induzido 127V", "F000605185", 195, 89.35, 1], ["Carcaça do motor", "16170006BS", 168, 76, 0], ["Interruptor", "1617200559", 115, 43.2, 0],
  ["Mancal de acionamento", "1600A01U33", 123, 51.72, 0], ["Porta-ferramenta", "1617000598", 107, 47.41, 1], ["Engrenagem de aço", "1616328055", 76, 31.35, 0],
  ["Êmbolo do martelo", "1600A01U34", 78.99, 35.91, 0], ["Flange intermediária", "16170006DX", 69, 31, 0], ["Eixo castelo", "1617000556", 100, 78.21, 0],
  ["Manípulo", "1612026037", 17, 6.34, 3], ["Bucha de borracha", "1610502016", 12, 5.12, 1],
];
const pecas = linhas.map(([nome, codigo, unitario, custo, saldo]) => calcularPeca({ ...base, nome, codigo, quantidade: 1, unitario, custoUnitario: custo, saldo }));
const t = calcularTotais(pecas, [{ nome: "Mão de obra", valor: 80 }], 1140.99, 0);
ok(t.cobradoPecas === 1060.99, `peças cobradas 1.060,99 (${t.cobradoPecas})`);
ok(t.custoPecas === 495.61, `custo 495,61 (${t.custoPecas})`);
ok(t.lucroPecas === 565.38, `lucro peças 565,38 (${t.lucroPecas})`);
ok(t.margemPecas === 53.3, `margem peças 53,3% (${t.margemPecas})`);
ok(t.lucroOs === 645.38, `lucro OS 645,38 (${t.lucroOs})`);
ok(t.margemOs === 56.6, `margem OS 56,6% (${t.margemOs})`);
ok(t.pixPaga === 1083.94 && t.pixLucro === 588.33, `Pix 5%: paga 1.083,94, lucro 588,33 (${t.pixPaga}, ${t.pixLucro})`);
ok(t.semEstoque === 7, `7 peças sem estoque (${t.semEstoque})`);
ok(pecas[8].margem === 21.8, `eixo castelo 21,8% (${pecas[8].margem})`);
const tDesc = calcularTotais(pecas, [], 900, 50);
ok(tDesc.pixPercentual === 0 && tDesc.pixPaga === 900, "OS com desconto: Pix = valor da OS (sem 5% a mais)");
const semCusto = calcularPeca({ ...base, nome: "X", codigo: "1", quantidade: 2, unitario: 10, custoUnitario: null });
ok(semCusto.cobrado === 20 && semCusto.lucro === null && semCusto.margem === null, "peça sem custo: sem lucro nem margem");

// Máquina nova.
const nova = escolherMaquinaNova([
  { nome: "INDUZIDO GBH 2-24 D 127V", codigo: "a", preco: 195, saldo: 2 },
  { nome: "MARTELETE GBH 2-24 D 220V BOSCH", codigo: "b", preco: 999.99, saldo: 1 },
  { nome: "MARTELETE GBH 2-24 D 127V BOSCH", codigo: "c", preco: 999.99, saldo: 0 },
], "GBH224D", "127V");
ok(nova?.codigo === "c", `máquina nova: mesma tensão, sem peça (${nova?.codigo})`);
ok(!pareceMaquina("CARCAÇA DO MOTOR GBH") && pareceMaquina("FURADEIRA GSB 13 RE"), "peça x máquina pelo nome");

const historico = { modelo: "GBH 2-24 D", aprovadas: 30, recusadas: 40, aprovacao: 43, mediana: 420, faixas: [{ rotulo: "acima de R$ 700", n: 14, aprovacao: 7 }], faixaDaOs: null as null | { rotulo: string; n: number; aprovacao: number } };
historico.faixaDaOs = faixaDaOs(1140.99, historico.faixas);
ok(historico.faixaDaOs?.aprovacao === 7, "faixa da OS: acima de R$ 700");
const fixos = alertasFixos({ pecas, totais: t, maquinaNova: nova, historico });
ok(fixos.cor === "amarelo", "alertas fixos dão amarelo");
ok(fixos.alertas.some((a) => a.includes("mais que a máquina nova")), "alerta: conserto acima da nova");
ok(fixos.alertas.some((a) => a.includes("Aprovação baixa")), "alerta: aprovação baixa");
ok(fixos.alertas.some((a) => a.includes("Eixo castelo") && a.includes("21,8")), "alerta: margem baixa do eixo castelo");
ok(alertasFixos({ pecas: pecas.map((p) => ({ ...p, saldo: 9 })), totais: { ...t, semEstoque: 0 }, maquinaNova: null, historico: null }).alertas.length === 1, "sem nova e com estoque: só a margem baixa");
ok(piorCor("verde", "amarelo") === "amarelo" && piorCor("vermelho", "amarelo") === "vermelho", "pior cor");

// Linha das observações internas.
const quando = new Date("2026-12-17T13:30:00Z"); // 09:30 em Manaus
const l1 = linhaObs("amarelo", quando, "https://x/revisao-ia/1");
ok(l1 === "REVISÃO IA AMARELO 17/12 09:30 · relatório: https://x/revisao-ia/1", `linha: ${l1}`);
ok(!/garantia/i.test(l1), "linha não tem a palavra garantia (robôs do Make procuram)");
const obs = "PAGOU R$ 100\nWHATSAPP: 92999999999 (ANA)";
const o1 = obsComRevisao(obs, l1);
ok(o1 === `${obs}\n${l1}`, "acrescenta no fim, sem mexer no resto");
const l2 = linhaObs("verde", quando, "https://x/revisao-ia/1");
const o2 = obsComRevisao(`${o1}\nCombinado retirada 20/12`, l2);
ok(o2 === `${obs}\n${l2}\nCombinado retirada 20/12`, "troca a linha anterior no mesmo lugar");
ok(obsComRevisao("", l1) === l1 && obsComRevisao(null, l1) === l1, "obs vazia");
ok(obsComRevisao(`Revisão IA VERMELHO 01/12 10:00 · relatório: a\nX\nREVISÃO IA VERDE 02/12`, l1).split("REVISÃO IA").length === 2, "duas linhas antigas viram uma");

// Parecer da IA.
const p1 = lerParecer('Aqui está:\n```json\n{"cor":"verde","erro_tecnico":true,"resumo":"Peça de 220V numa 127V.","bloqueia":["Induzido 220V"],"sugestoes":[],"confirmar":["tensão"],"confere":["resto"]}\n```');
ok(p1?.cor === "vermelho" && p1.erroTecnico && p1.bloqueia[0] === "Induzido 220V", "erro técnico vira vermelho");
ok(lerParecer("sem json") === null && lerParecer('{"cor":"verde"}') === null, "sem JSON ou sem resumo = falha");
ok(lerParecer('{"cor":"roxo","resumo":"ok"}')?.cor === "amarelo", "cor desconhecida = amarelo");

// Texto para a IA (sem dados pessoais no texto livre).
const calculo: Calculo = {
  os: { blingId: 1, numero: "95036", equipamento: "MARTELETE GBH 2-24 D 127V BOSCH", situacao: "Orçada", entrada: "2026-12-16", problema: "Ligar 92 99123-4567", obsServico: "Quebrou o rolamento traseiro", total: 1140.99, desconto: 0 },
  pecas, servicos: [{ nome: "Mão de obra", valor: 80 }], totais: t, maquinaNova: nova, candidatasNova: [], historico, vista: "GBH 2-24 D 127V 3 611 BA0 2D0",
  doadoras: ["- [OS 94543] GBH 2-24 D 127V | Montar equipamento | parada há 40 dias | orçadas para troca: nenhuma"], alertas: fixos.alertas, corMinima: fixos.cor,
};
const limpar = (s: string) => s.replace(/\d{2} \d{5}-\d{4}/g, "[telefone]");
const txt = textoParaIA(calculo, limpar);
ok(!txt.includes("99123") && txt.includes("[telefone]"), "telefone sai do texto");
ok(txt.includes("Máquina nova igual no Bling: MARTELETE GBH 2-24 D 127V BOSCH R$ 999,99"), "pacote tem a máquina nova");
ok(txt.includes("Faixa desta OS: acima de R$ 700, 7% de 14"), "pacote tem a aprovação histórica da faixa");
ok(txt.includes("[OS 94543]"), "pacote tem as doadoras");

// PDF.
const parecer = lerParecer(JSON.stringify({ cor: "amarelo", erro_tecnico: false, resumo: "As 11 peças estão certas, mas o conserto custa mais que a máquina nova.", bloqueia: ["Conserto mais caro que a nova"], sugestoes: ["Oferecer máquina nova"], confirmar: ["Induzido: está ruim?"], confere: ["Peças na vista 2D0"] }))!;
const pdf = await gerarPdfRevisao({ calculo, parecer, cor: "amarelo", versao: 1, geradoEm: quando, modeloIA: "claude-opus-5-5" });
const lido = await PDFDocument.load(pdf);
ok(lido.getPageCount() >= 1 && pdf.length > 3000, `PDF gerado (${lido.getPageCount()} pág., ${pdf.length} bytes)`);
const pdfErro = await gerarPdfRevisao({ calculo, parecer: null, cor: "amarelo", versao: 2, geradoEm: quando, erroIA: "teste" });
ok(pdfErro.length > 2000, "PDF sem parecer (só cálculo) também sai");
if (process.env.SALVAR_PDF) writeFileSync(process.env.SALVAR_PDF, pdf);

// Makita: preço sugerido e estoque da Makita.
ok(precoSugeridoMakita(10) === 22, "sugerido 10 x 2,2 = 22,00");
ok(precoSugeridoMakita(10.1) === 22.5, "sugerido arredonda para cima em 0,50 (22,22 -> 22,50)");
ok(precoSugeridoMakita(null) === null, "sem custo, sem sugerido");
const mkFalta = calcularPeca({ ...base, nome: "ESCOVA", codigo: "191962-4", quantidade: 1, unitario: 30, custoUnitario: 12, saldo: 0, makita: { saldo: 50, custo: 12, precoSugerido: 26.5 }, origemCusto: "makita" });
const mkSem = calcularPeca({ ...base, nome: "ROTOR", codigo: "513A", quantidade: 1, unitario: 200, custoUnitario: 80, saldo: null, cadastrada: false, makita: { saldo: 0, custo: 80, precoSugerido: 176 }, origemCusto: "makita" });
ok(textoEstoque(mkFalta) === "loja 0 · Makita 50", `texto do estoque (${textoEstoque(mkFalta)})`);
const tMk = calcularTotais([mkFalta, mkSem], [], 0, 0);
ok(tMk.semEstoque === 2 && tMk.makitaTem === 1, `2 sem estoque na loja, Makita tem 1 (${tMk.semEstoque}/${tMk.makitaTem})`);
const aMk = alertasFixos({ pecas: [mkFalta, mkSem], totais: tMk, maquinaNova: null, historico: null }).alertas.join(" ");
ok(aMk.includes("A Makita tem 1 delas") && /preço sugerido R\$\s176,00/.test(aMk), "alertas falam da Makita e do preço sugerido");

// Não vale a pena (conserto inviável).
const lin = linhasInviavel("o conserto | sai caro\nmuito", { nome: "MARTELETE GBH 2-24 D 127V BOSCH", codigo: "c", preco: 999.99, saldo: 0 });
ok(lin[0] === "CONSERTO INVIAVEL: o conserto sai caro muito", `linha do inviável numa linha só, sem | (${lin[0]})`);
ok(lin[1] === "MAQUINA NOVA: MARTELETE GBH 2-24 D 127V BOSCH R$ 999,99", `linha da máquina nova (${lin[1]})`);
ok(linhasInviavel("x y z", null).length === 1, "sem máquina nova, só a linha do motivo");
const obsInv = obsComInviavel("CLIENTE LIGA DEPOIS\nCONSERTO INVIAVEL: antigo\nMAQUINA NOVA: X R$ 1,00\nREVISÃO IA VERDE 17/12 09:30 · relatório: x", lin);
ok(obsInv === "CLIENTE LIGA DEPOIS\nREVISÃO IA VERDE 17/12 09:30 · relatório: x\n" + lin.join("\n"), `troca as linhas antigas (${JSON.stringify(obsInv)})`);
ok(obsComInviavel("", lin) === lin.join("\n"), "obs vazia");

// Trava do REPROVADO (Marcus, 17/12): justificativa ponto a ponto, IA avalia, quem libera.
ok(NOME_RESULTADO.vermelho === "REPROVADO" && NOME_RESULTADO.amarelo === "ATENÇÃO" && NOME_RESULTADO.verde === "APROVADO", "nomes do resultado");
ok(pontosBloqueio({ bloqueia: ["a", " ", "b"], resumo: "r" }).join("|") === "a|b", "pontos = o que a IA bloqueou");
ok(pontosBloqueio({ bloqueia: [], resumo: "fuso caro" })[0].includes("fuso caro"), "sem lista: um ponto com o resumo");
ok(pontosBloqueio(null).length === 1, "sem parecer: um ponto");
const av = lerAvaliacao('ok {"itens":[{"n":2,"procede":false,"motivo":"vaga"},{"n":1,"procede":true,"motivo":"já trocado"}]}', 2);
ok(!!av && av[0].procede === true && av[1].procede === false && av[1].comentario === "vaga", "avaliação na ordem pelo número");
ok(lerAvaliacao('{"itens":[{"n":1,"procede":true}]}', 2) === null, "faltou item: avaliação inválida");
ok(lerAvaliacao("sem json", 1) === null, "sem JSON");
ok(lerAvaliacao('{"itens":[{"n":1,"procede":"sim"}]}', 1)?.[0].procede === false, "procede só com true de verdade");
ok(resultadoDaAvaliacao(av) === "recusada" && resultadoDaAvaliacao([{ procede: true }]) === "aceita" && resultadoDaAvaliacao(null) === "sem_ia", "resultado da avaliação");
const jb = (resultado: Justificativa["resultado"]): Justificativa => ({ itens: [], por: { id: "u", nome: "Neto Silva" }, em: "", resultado });
ok(podeLiberar("amarelo", null, "vendedor").pode, "ATENÇÃO libera como antes");
ok(!podeLiberar("vermelho", null, "gestor").pode, "REPROVADO sem justificativa: ninguém libera, nem o gestor");
ok(podeLiberar("vermelho", jb("aceita"), "vendedor").pode, "IA aceitou: consultor libera");
ok(!podeLiberar("vermelho", jb("recusada"), "vendedor").pode, "IA recusou: consultor não libera");
ok(podeLiberar("vermelho", jb("recusada"), "gestor").pode, "IA recusou: gestor libera");
ok(!podeLiberar("vermelho", jb("sem_ia"), "vendedor").pode && podeLiberar("vermelho", jb("sem_ia"), "gestor").pode, "IA fora: só o gestor");
ok(linhaLiberadaComJustificativa("Neto Silva", "17/12 13:00", jb("aceita"), false) === "REPROVADO LIBERADO COM JUSTIFICATIVA 17/12 13:00 (Neto) · IA aceitou", "linha da obs (aceita)");
ok(linhaLiberadaComJustificativa("Marcus", "17/12 13:00", jb("recusada"), true).endsWith("IA não aceitou · liberado pelo gestor"), "linha da obs (gestor)");
ok(oQueCorrigir({ bloqueia: ["  a  b ", ""] }).join("|") === "a b", "o que corrigir");
const mot = motivoDevolverSugerido(["x".repeat(200), "y".repeat(200)]);
ok(mot.length <= 300 && mot.startsWith("1. x"), `motivo do Devolver cabe em 300 (${mot.length})`);
ok(motivoDevolverSugerido(["fuso", "serviço"]) === "1. fuso 2. serviço", "motivo do Devolver numerado");
{
  const k0 = JSON.parse(JSON.stringify(calculo)) as Calculo;
  const pdfJ = await gerarPdfRevisao({ calculo: k0, parecer: null, cor: "vermelho", versao: 2, geradoEm: new Date("2026-12-17T15:34:00Z"),
    justificativa: { itens: [{ ponto: "6072RSF fora da vista", resposta: "rolamento padrão 607 2RS, mesma medida", procede: true, comentario: "607 2RS é a medida da vista" }], por: { id: "u", nome: "vendas" }, em: "2026-12-17T19:50:00Z", resultado: "aceita" } });
  ok(pdfJ.length > 1000, "PDF com justificativa gera");
}
ok(textoJustificativa("DADOS", [{ ponto: "p1", resposta: "r1" }]).includes("1. Ponto: p1\n   Justificativa: r1"), "texto para a IA");


// Garantia com valor zero (Marcus, 17/12/2026)
{
  ok(osEmGarantia("ESMERILHADEIRA | GARANTIA BOSCH (linha industrial)") && osEmGarantia("x", true), "garantia pela palavra ou pela categoria");
  ok(!osEmGarantia("GARANTIA NEGADA: mau uso", true) && !osEmGarantia("cliente sem garantia") && !osEmGarantia("fora da garantia"), "negada / sem / fora da garantia não contam");
  ok(coberto(0) && coberto(0.01) && !coberto(0.5), "zero ou 0,01 = coberto");
  const zero = calcularPeca({ codigo: "1614010236", nome: "INDUZIDO", quantidade: 1, unitario: 0, custoUnitario: 120, saldo: 3, cadastrada: true, precoCadastro: 250, codigoAtual: null, saldoAtual: null, notas: [] });
  const cheia = calcularPeca({ codigo: "1607000123", nome: "CABO", quantidade: 1, unitario: 85, custoUnitario: 30, saldo: 3, cadastrada: true, precoCadastro: 85, codigoAtual: null, saldoAtual: null, notas: [] });
  const tG = calcularTotais([zero, cheia], [{ nome: "MAO DE OBRA", valor: 0 }], 85, 0);
  const g = alertasFixos({ pecas: [zero, cheia], totais: tG, maquinaNova: null, historico: null, garantia: true, servicos: [{ nome: "MAO DE OBRA", valor: 0 }] });
  ok(g.cor === "verde" && g.alertas.length === 0, "garantia: peça coberta não vira 'abaixo do custo'");
  ok(g.confirmar.length === 2 && /INDUZIDO/.test(g.confirmar[0]) && /mão de obra/.test(g.confirmar[1]), "garantia: pede confirmar peça e mão de obra cobertas");
  const n = alertasFixos({ pecas: [zero, cheia], totais: tG, maquinaNova: null, historico: null });
  ok(n.cor === "amarelo" && /abaixo do custo/.test(n.alertas.join(" ")), "sem garantia: zero continua sendo alerta");
}

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
