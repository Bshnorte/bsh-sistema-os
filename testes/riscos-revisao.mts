// Radar de riscos da revisão (BSH Flow v1.0): níveis, indeterminado sem dado, limites editáveis.
// Uso: node --experimental-strip-types testes/riscos-revisao.mts
import { calcularPeca, calcularTotais, type Calculo, type Parecer } from "../src/lib/revisao-ia.ts";
import { planoDeAcao, divergenciaTotal, idadeDias, LIMITES_PADRAO, limitesValidos, radarRiscos, riscoDominante, riscoFechamento, riscoFinanceiro, riscoPrazo, riscoTecnico } from "../src/lib/riscos-revisao.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const base = { cadastrada: true, precoCadastro: null, codigoAtual: null, saldoAtual: null, notas: [] as string[] };
const hoje = new Date("2026-12-20T12:00:00-04:00");

// Exemplo da especificação (OS 94687, GWS 850): rolamento na loja, escovas e induzido sem estoque.
const rol = calcularPeca({ ...base, nome: "Rolamento", codigo: "6082RSF", quantidade: 1, unitario: 20, custoUnitario: 5.02, saldo: 29 });
const esc = calcularPeca({ ...base, nome: "Escovas", codigo: "1607000D3N", quantidade: 1, unitario: 31, custoUnitario: 20.52, saldo: 0 });
const ind = calcularPeca({ ...base, nome: "Induzido", codigo: "1604010B9P", quantidade: 1, unitario: 150.03, custoUnitario: 87.6, saldo: 0 });
const pecas = [rol, esc, ind];
const servicos = [{ nome: "Mão de obra", valor: 45 }];
const k = {
  os: { blingId: 1, numero: "94687", equipamento: "GWS 850 127V", situacao: "Orçada", entrada: "2026-11-10", problema: "", obsServico: "", total: 233.73, desconto: 0 },
  pecas, servicos, totais: calcularTotais(pecas, servicos, 233.73, 0), maquinaNova: null, historico: null, doadorasInfo: [],
} as unknown as Calculo;

const d = divergenciaTotal(k);
ok(d.diferenca === 12.3 && !d.explicada, `divergência de R$ 12,30 (${d.diferenca})`);
const fin = riscoFinanceiro(k, LIMITES_PADRAO);
ok(fin.nivel === "moderado" && fin.motivos.some((m) => m.includes("Escovas") && m.includes("33,8")) && fin.motivos.some((m) => /Divergência de R\$\s12,30/.test(m)), `financeiro moderado: escova 33,8% e divergência (${fin.nivel})`);
const prz = riscoPrazo(k, LIMITES_PADRAO, hoje);
ok(prz.nivel === "alto" && prz.motivos[0].includes("2 peças sem estoque e sem fornecedor") && prz.motivos.some((m) => m.includes("40 dias")), `prazo alto: 2 sem estoque e OS antiga (${prz.motivos.join(" | ")})`);
const fec = riscoFechamento(k, LIMITES_PADRAO);
ok(fec.nivel === "indeterminado" && fec.motivos.some((m) => m.includes("máquina nova indisponível")), "fechamento sem dado = indeterminado e declara a indisponibilidade");
const fec2 = riscoFechamento({ ...k, historico: { modelo: "GWS 850", aprovadas: 50, recusadas: 9, aprovacao: 85, mediana: null, faixas: [], faixaDaOs: { rotulo: "R$ 200-300", n: 20, aprovacao: 85 } }, maquinaNova: { nome: "nova", codigo: "x", preco: 300, saldo: 1 } } as Calculo, LIMITES_PADRAO);
ok(fec2.nivel === "moderado" && fec2.motivos[0].includes("85% aprovam") && fec2.motivos[0].includes("não garantia"), `fechamento: 78% da nova = moderado; aprovação é histórico (${fec2.motivos.join(" | ")})`);

const parecer: Parecer = { cor: "amarelo", erroTecnico: true, resumo: "", bloqueia: ["Induzido sem justificativa no diagnóstico"], sugestoes: [], confirmar: ["medida do rolamento"], confere: [] };
ok(riscoTecnico(parecer).nivel === "alto", "técnico: erro técnico = alto");
ok(riscoTecnico({ ...parecer, bloqueia: ["Cabo com isolação danificada: risco de choque"] }).nivel === "critico", "técnico: segurança = crítico");
ok(riscoTecnico({ ...parecer, erroTecnico: false, bloqueia: [], confirmar: [] }).nivel === "baixo", "técnico: nada apontado = baixo");
ok(riscoTecnico(null).nivel === "indeterminado", "técnico: sem parecer = indeterminado");

const radar = radarRiscos(k, parecer, LIMITES_PADRAO, hoje);
ok(radar.map((r) => r.chave).join(",") === "financeiro,prazo,fechamento,tecnico", "radar: 4 riscos na ordem");
ok(riscoDominante(radar)?.chave === "prazo", `dominante: o primeiro de maior nível (${riscoDominante(radar)?.chave})`);
const gar = radarRiscos({ ...k, os: { ...k.os, garantia: true } } as Calculo, parecer, LIMITES_PADRAO, hoje);
ok(gar[0].nivel === "indeterminado" && gar[2].nivel === "indeterminado" && gar[0].principal.includes("Garantia"), "garantia: financeiro e fechamento não se aplicam");

const semCusto = calcularPeca({ ...base, nome: "X", codigo: "1", quantidade: 1, unitario: 10, custoUnitario: null, saldo: 1 });
const kSem = { ...k, pecas: [semCusto], servicos: [], totais: calcularTotais([semCusto], [], 10, 0) } as unknown as Calculo;
ok(riscoFinanceiro(kSem, LIMITES_PADRAO).nivel === "indeterminado", "financeiro sem custo = indeterminado");

const L = limitesValidos({ margem_moderado: 50, idade_alto_dias: "abc", nova_alto_pct: -3 });
ok(L.margem_moderado === 50 && L.idade_alto_dias === 30 && L.nova_alto_pct === 100, "limites: valor válido entra, inválido volta ao padrão");
ok(riscoFinanceiro(k, { ...LIMITES_PADRAO, margem_moderado: 70 }).nivel === "moderado", "limite editado muda o nível");
ok(idadeDias("2026-12-19", hoje) === 1 && idadeDias(null, hoje) === null, "idade em dias");

const plano = planoDeAcao(radar, true);
ok(plano.map((x) => x.chave).join(",") === "tecnico,financeiro,alternativa,prazo,liberar", `plano na ordem da especificação (${plano.map((x) => x.chave).join(",")})`);
ok(plano.at(-1)!.texto.includes("aprovação humana") && plano.every((x) => x.responsavel), "plano termina em liberar após aprovação humana; todo passo tem responsável");
const tudoBaixo = radar.map((r) => ({ ...r, nivel: "baixo" as const }));
ok(planoDeAcao(tudoBaixo, false).length === 1, "tudo baixo: só o passo de liberar");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
