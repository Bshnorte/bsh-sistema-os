// Modo Cliente (BSH Flow v1.0): rascunho sem dados internos.
// Uso: node --experimental-strip-types testes/modo-cliente.mts
import { calcularPeca, calcularTotais, type Calculo } from "../src/lib/revisao-ia.ts";
import { cenariosDaOs } from "../src/lib/cenarios-revisao.ts";
import { rascunhoCliente } from "../src/lib/modo-cliente.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const base = { cadastrada: true, precoCadastro: null, codigoAtual: null, saldoAtual: null, notas: [] as string[] };
const rol = calcularPeca({ ...base, nome: "Rolamento", codigo: "6082RSF", quantidade: 1, unitario: 20, custoUnitario: 5.02, saldo: 29 });
const ind = { ...calcularPeca({ ...base, nome: "Induzido", codigo: "1604010B9P", quantidade: 1, unitario: 150.03, custoUnitario: 87.6, saldo: 0 }), fornecedores: [{ nome: "TVLAR AGRO", preco: 80, padrao: true }] };
const pecas = [rol, ind];
const servicos = [{ nome: "Mão de obra", valor: 45 }];
const k = {
  os: { blingId: 1, numero: "94687", equipamento: "GWS 850 127V\nobs", situacao: "Orçada", entrada: null, problema: "Não liga", obsServico: "", total: 215.03, desconto: 0 },
  pecas, servicos, totais: calcularTotais(pecas, servicos, 215.03, 0), historico: null,
  doadorasInfo: [{ os: 9, numero: "81976", modelo: "GWS 850", tensao: "127V", situacao: "Sucata", dias: 400, trocas: [] }],
} as unknown as Calculo;
const cs = cenariosDaOs(k, { descricao: "Só rolamento", remover: ["1604010B9P"], servico: 45, condicao: "confirmar induzido" });
const t = rascunhoCliente(k, cs);
ok(t.includes("OS 94687") && t.includes("GWS 850 127V") && !t.includes("obs"), "cabeçalho com OS e máquina (1ª linha)");
ok(t.includes("Rolamento") && t.includes("Induzido") && /Total: R\$\s215,03/.test(t), "peças e total que o cliente já vê");
ok(!/5,02|87,60|custo|margem|lucro|TVLAR|fornecedor|Hunter|81976|doador/i.test(t), "sem custo, margem, fornecedor nem doadoras");
ok(/aproximadamente R\$\s65,00/.test(t) && t.includes("confirmação do técnico"), "alternativa só como possibilidade condicionada");
ok(t.includes("encomendada"), "prazo sem prometer data");
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
