// Cenários do relatório (BSH Flow v1.0, seção 4): atual x preço certo x alternativa condicionada.
// Uso: node --experimental-strip-types testes/cenarios-revisao.mts
import { calcularPeca, calcularTotais, lerAlternativa, lerParecer, type Calculo } from "../src/lib/revisao-ia.ts";
import { cenariosDaOs } from "../src/lib/cenarios-revisao.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const base = { cadastrada: true, precoCadastro: null, codigoAtual: null, saldoAtual: null, notas: [] as string[] };

// Exemplo da especificação (OS 94687): reparo só com rolamento R$ 20 + serviço R$ 45 = R$ 65.
const rol = calcularPeca({ ...base, nome: "Rolamento", codigo: "6082RSF", quantidade: 1, unitario: 20, custoUnitario: 5.02, saldo: 29 });
const esc = calcularPeca({ ...base, nome: "Escovas", codigo: "1607000D3N", quantidade: 1, unitario: 31, custoUnitario: 20.52, saldo: 0 });
const ind = calcularPeca({ ...base, nome: "Induzido", codigo: "1604010B9P", quantidade: 1, unitario: 150.03, custoUnitario: 87.6, saldo: 0 });
const pecas = [rol, esc, ind];
const servicos = [{ nome: "Mão de obra", valor: 45 }];
const k = {
  os: { blingId: 1, numero: "94687", equipamento: "GWS 850", situacao: "Orçada", entrada: null, problema: "", obsServico: "", total: 233.73, desconto: 0 },
  pecas, servicos, totais: calcularTotais(pecas, servicos, 233.73, 0),
  historico: { modelo: "GWS 850", aprovadas: 1, recusadas: 1, aprovacao: 50, mediana: null, faixas: [{ rotulo: "até R$ 200", n: 25, aprovacao: 96 }, { rotulo: "R$ 200 a 400", n: 20, aprovacao: 85 }], faixaDaOs: null },
} as unknown as Calculo;

const alt = lerAlternativa({ descricao: "Reparo só com rolamento.", remover: ["1607000D3N", "1604010B9P", "XYZ999"], servico: 45, condicao: "técnico confirmar induzido e escovas" });
ok(!!alt && alt.remover.length === 3, "lê a alternativa da IA");
ok(lerAlternativa({ descricao: "", remover: ["a"] }) === null && lerAlternativa({ descricao: "x", remover: [] }) === null && lerAlternativa(null) === null, "alternativa sem descrição ou sem mudança = nada");
const cs = cenariosDaOs(k, alt);
const atual = cs.find((c) => c.id === "atual")!, a = cs.find((c) => c.id === "alternativa")!;
ok(atual.receita === 233.73 && atual.custoPecas === 113.14 && atual.saldo === 120.59, `atual: receita 233,73, custo 113,14, saldo 120,59 (${atual.receita}, ${atual.custoPecas}, ${atual.saldo})`);
ok(a.receita === 65 && a.custoPecas === 5.02 && a.saldo === 59.98 && a.margemPecas === 74.9, `alternativa: 65,00, custo 5,02, saldo 59,98, margem 74,9% (${a.receita}, ${a.custoPecas}, ${a.saldo}, ${a.margemPecas})`);
ok(a.aprovacao.startsWith("96%") && atual.aprovacao.startsWith("85%"), `aprovação pela faixa de cada cenário (${atual.aprovacao} x ${a.aprovacao})`);
ok(a.naoAchados.join() === "XYZ999" && a.condicao.startsWith("Condicionada"), "código que não está na OS fica de fora e é avisado; cenário condicionado");
ok(a.pecasFora === 0 && atual.pecasFora === 2, "alternativa evita compra externa");
ok(k.totais.total === 233.73 && k.pecas.length === 3, "orçamento original intacto");
ok(cenariosDaOs({ ...k, os: { ...k.os, garantia: true } } as Calculo, alt).length === 0, "garantia: sem cenários");
ok(cenariosDaOs(k, null).every((c) => c.id !== "alternativa"), "sem alternativa da IA: só atual (e preço certo se mudar)");
const p = lerParecer('{"cor":"amarelo","erro_tecnico":false,"resumo":"ok","bloqueia":[],"sugestoes":[],"confirmar":[],"confere":[],"alternativa":{"descricao":"Só rolamento","remover":["6082RSF"],"servico":null,"condicao":"x"}}');
ok(p?.alternativa?.remover[0] === "6082RSF" && p.alternativa.servico === null, "parecer traz a alternativa");
ok(lerParecer('{"cor":"verde","resumo":"ok"}')?.alternativa === null, "parecer antigo/sem alternativa continua valendo");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
