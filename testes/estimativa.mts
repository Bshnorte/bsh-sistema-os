// Estimativa de gasto por modelo e prazo do orçamento (gestor, 16/12/2026).
// Uso: node --experimental-strip-types testes/estimativa.mts
import {
  acharChave, blocoDaPeca, chaveModelo, decisaoEstimativa, emAlerta, linhaCompacta, montarEstimativas, percentil,
  problemaDaOs, suficiente, type OsParaEstimativa,
} from "../src/lib/estimativa-modelo.ts";
import { dataDoOrcamento, diaCurto, diasDeFila, lerCapacidade, lerFeriados } from "../src/lib/agenda-orcamento.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

// Situações (lista do gestor)
for (const s of ["Finalizada", "serviço concluído", "Aprovada", "Em andamento", "aguardando peça", "Aguardando componentes", "consertar equipamento"])
  ok(decisaoEstimativa(s) === "aprovada", `aprovada: ${s}`);
for (const s of ["Finalizada sem conserto", "Não aprovada", "montar equipamento", "remontar equipamento", "remontado sem conserto"])
  ok(decisaoEstimativa(s) === "recusada", `recusada: ${s}`);
for (const s of ["Em aberto", "Orçada", "Aguardando aprovação", "Sucata", "teste", "GARANTIA BOSCH", null])
  ok(decisaoEstimativa(s) === null, `fora da conta: ${s}`);

// Modelo
ok(chaveModelo("GBH 2-24 D") === "GBH224D", "chave sem espaço e traço");
const chaves = ["GBH224D", "GBH224DSE", "GWS850", "GDC150", "HR2470"];
ok(acharChave(chaves, "gbh 2-24d") === "GBH224D", "escrita diferente acha o mesmo modelo");
ok(acharChave(chaves, "Martelete GBH 2-24 D 127V Bosch") === "GBH224D", "texto com função, tensão e marca");
ok(acharChave(chaves, "GBH 2-24 DSE") === "GBH224DSE", "DSE é outra máquina");
ok(acharChave(["GBH224D"], "GBH 2-24 DSE") === null, "DSE não pega a estimativa da D");
ok(acharChave(chaves, "GWS 850 220V") === "GWS850", "tensão não atrapalha");
ok(acharChave(chaves, "xx") === null, "texto curto não procura");
ok(acharChave(chaves, "Furadeira qualquer") === null, "modelo desconhecido");

// Blocos pelo nome da peça
ok(blocoDaPeca("Induzido 127V") === "Induzido" && blocoDaPeca("Rotor completo 127V") === "Induzido", "induzido / rotor");
ok(blocoDaPeca("Conjunto porta-escova") === "Porta-escovas", "porta-escovas antes de escova");
ok(blocoDaPeca("Escova de carvão") === "revisao" && blocoDaPeca("Rolamento 608") === "revisao", "escova e rolamento são revisão");
ok(blocoDaPeca("Interruptor") === "Interruptor e cabo" && blocoDaPeca("Cabo com plugue") === "Interruptor e cabo", "interruptor e cabo");
ok(blocoDaPeca("Módulo eletrônico") === "Módulo eletrônico", "módulo");
ok(blocoDaPeca("Porta-ferramenta") === "Porta-ferramenta", "porta-ferramenta");
ok(blocoDaPeca("Coroa") === "Engrenagens" && blocoDaPeca("Tubo") === "Mecanismo de impacto", "engrenagens / impacto");
const p = (nome: string, valor: number) => ({ nome, quantidade: 1, valor_unitario: valor, desconto: 0 });
ok(problemaDaOs([p("Cabo", 30), p("Induzido 127V", 250), p("Escova", 20)]) === "Induzido", "problema = bloco de maior valor");
ok(problemaDaOs([p("Escova", 20), p("Rolamento", 15)]) === "Só revisão", "só peças de revisão");
ok(problemaDaOs([]) === "Sem peça lançada", "sem peça");
ok(percentil([100, 200, 300, 400, 500], 0.5) === 300 && percentil([], 0.5) === null, "percentil");

// Estimativa (dados fictícios)
const oss: OsParaEstimativa[] = [];
for (let i = 0; i < 30; i++) oss.push({ modelo: "GBH 2-24 D", situacao: "Finalizada", total: 200 + i * 10, data: "2026-01-10", pecas: [p("Induzido 127V", 150)] });
for (let i = 0; i < 6; i++) oss.push({ modelo: "GBH 2-24 D", situacao: "Finalizada sem conserto", total: 800 + i, data: "2026-06-01", pecas: [p("Engrenagem", 300)] });
oss.push({ modelo: "GBH 2-24 D", situacao: "Finalizada", total: 0, data: "2026-02-01", pecas: [] }); // garantia: fora
oss.push({ modelo: "GBH 2-24 D", situacao: "Finalizada", total: 100000, data: "2026-02-01", pecas: [] }); // marcador: fora
oss.push({ modelo: "GBH 2-24 D", situacao: "Em aberto", total: 300, data: "2026-02-01", pecas: [] }); // não decidida
for (let i = 0; i < 5; i++) oss.push({ modelo: "GWS 22-180", situacao: "Aprovada", total: 900, data: "2026-03-01", pecas: [p("Induzido", 400)] });
const est = montarEstimativas(oss);
const gbh = est.find((e) => e.chave === "GBH224D")!;
ok(gbh.aprovadas === 30 && gbh.recusadas === 6, "conta aprovadas e recusadas (fora: garantia, marcador, em aberto)");
ok(gbh.aprovacao === 83, `aprovação 30/36 = 83% (${gbh.aprovacao})`);
ok(gbh.mediana === 345 && gbh.p25 === 273 && gbh.p75 === 418, `mediana e faixa (${gbh.p25}/${gbh.mediana}/${gbh.p75})`);
ok(gbh.faixas.find((f) => f.rotulo === "acima de R$ 700")?.aprovacao === 0, "acima de R$ 700: 0% aprovam");
ok(gbh.problemas[0]?.nome === "Induzido" && gbh.problemas[0].mediana === 345, "problema mais comum com valor típico");
ok(gbh.de === "2026-01-10" && gbh.ate === "2026-06-01", "período");
ok(suficiente(gbh) && !emAlerta(gbh), "GBH tem histórico e não fica vermelha");
ok(linhaCompacta(gbh) === "GBH 2-24 D · R$ 273–418 · 83% aprovam", `linha compacta: ${linhaCompacta(gbh)}`);
const gws = est.find((e) => e.chave === "GWS22180")!;
ok(!suficiente(gws), "5 aprovadas: ainda sem histórico suficiente");
ok(emAlerta(gws), "típico acima de R$ 700 fica vermelho");
ok(montarEstimativas([{ modelo: "GBH 2-24 D 127V", situacao: "Aprovada", total: 100, data: null, pecas: [] }])[0].chave === "GBH224D", "tensão escrita no modelo é ignorada");

// Prazo do orçamento (fila ÷ capacidade, dias úteis)
const fer = new Set(lerFeriados(["2026-12-25", "lixo", 3]));
ok(fer.size === 1, "feriados: só datas válidas");
ok(diasDeFila(0, 9) === 1 && diasDeFila(8, 9) === 1 && diasDeFila(9, 9) === 2 && diasDeFila(27, 9) === 4, "dias de fila (a OS nova entra no fim)");
// qua 16/12/2026
ok(dataDoOrcamento(5, 9, "2026-12-16", fer) === "2026-12-17", "fila pequena: amanhã (qui 17)");
ok(dataDoOrcamento(10, 9, "2026-12-16", fer) === "2026-12-18", "2 dias: sex 18");
ok(dataDoOrcamento(20, 9, "2026-12-16", fer) === "2026-12-21", "3 dias pula o fim de semana: seg 21");
ok(dataDoOrcamento(62, 9, "2026-12-16", fer) === "2026-12-28", "7 dias pula o Natal: seg 28");
ok(dataDoOrcamento(0, 9, "2026-12-19", fer) === "2026-12-21", "sábado: próximo dia útil é segunda");
ok(diaCurto("2026-12-18") === "sex 18/12", "dia curto");
ok(lerCapacidade({ por_dia: 12 }) === 12 && lerCapacidade({ por_dia: 0 }) === 9 && lerCapacidade(null) === 9, "capacidade guardada / valor ruim volta a 9");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
