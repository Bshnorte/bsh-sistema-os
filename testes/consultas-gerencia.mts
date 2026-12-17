// Consultas prontas da Gerência (assistente, pedaço 1). Dados fictícios.
// Uso: node --experimental-strip-types testes/consultas-gerencia.mts
import {
  atrasadas, CONSULTAS, dinheiroPorEstacao, donoDaOs, filaDaPessoa, lerMetas, lucroDaOs, metaDoMes, nomeCurtoCliente, osDoCliente,
  paradas, pecasDaOs, prontasNaoRetiradas, situacaoDaOs, type OsConsulta,
} from "../src/lib/consultas-gerencia.ts";
import { situacaoDoPainel } from "../src/lib/painel.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

const vend = new Map([[1, "PATRICIA POLICARPO"], [2, "jose oliveira neto"]]);
const ctx = { nomeVendedor: (c: number) => vend.get(c) ?? null, lidoEm: "15:20" };
let n = 95000;
function os(sit: string, dias: number | null, valor: number | null, extra: Partial<OsConsulta> = {}): OsConsulta {
  const s = situacaoDoPainel(sit);
  return {
    bling_id: ++n, numero: String(n), data: "2026-12-15", cliente: "RAIMUNDO SILVA", pessoa: "fisica", maquina: "Esmerilhadeira GA7020 220V",
    situacao: sit, chave: s.chave, grupo: s.grupo, dias, uteis: false, estimado: false, faixa: dias != null && dias > 7 ? "vermelho" : "ok",
    valor, falta: valor, vendedor: 1, acao: "Acompanhar", ...extra,
  };
}
const lista: OsConsulta[] = [
  os("Aguardando componentes", 9, 690),
  os("Aguardando componentes", 8, 1180, { cliente: "AMAZON ACO LTDA", pessoa: "juridica" }),
  os("Aguardando aprovação", 7, 520),
  os("Serviço concluído", 6, 880, { vendedor: 2 }),
  os("Em aberto", 2, 300),
  os("Aguardando componentes", 12, 400, { data: "2026-11-02" }), // antiga: fica de fora dos alertas
  os("Não aprovada", 20, 100, { faixa: "vermelho" }),
  os("Aguardando consultor", 1, 750),
  os("Orçada", 0, 210),
  os("remontado sem conserto", 3, 0),
];

ok(CONSULTAS.length === 10, "10 consultas no catálogo");

// Dono
ok(donoDaOs(lista[0], ctx.nomeVendedor) === "PCP", "componentes = PCP");
ok(donoDaOs(lista[4], ctx.nomeVendedor) === "Oficina", "em aberto = Oficina");
ok(donoDaOs(lista[2], ctx.nomeVendedor) === "Patricia", "aguardando aprovação = vendedor (1º nome)");
ok(donoDaOs(lista[7], ctx.nomeVendedor) === "Consultor", "aguardando consultor = Consultor");
ok(donoDaOs(lista[8], ctx.nomeVendedor) === "Revisão da IA", "orçada = revisão da IA");
ok(donoDaOs({ ...lista[2], vendedor: null }, ctx.nomeVendedor) === "Vendas (sem vendedor)", "sem vendedor");

// Nome curto (sem documento; pessoa = 1º nome)
ok(nomeCurtoCliente(lista[0]) === "Raimundo", "pessoa física = 1º nome");
ok(nomeCurtoCliente(lista[1]) === "AMAZON ACO LTDA", "empresa = nome todo");

// 1. Paradas
const p = paradas(lista, 5, ctx);
ok(p.linhas.length === 5, "5 paradas há mais de 5 dias (a antiga fica fora)");
const numsP = p.linhas.map((l) => l.os);
ok(!numsP.includes(lista[5].numero), "OS antiga (antes de 14/12) fica fora");
ok(p.fonte.includes("1 OS antiga ficou de fora"), "fonte diz quantas antigas ficaram fora");
ok(p.linhas[0].os === lista[6].numero, "ordem: mais dias primeiro");
const somaP = p.linhas.reduce((s, l) => s + Number(l.valor ?? 0), 0);
ok(p.resumo.includes((690 + 1180 + 520 + 880 + 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })), "resumo soma os valores da tabela");
ok(somaP === 3370, "soma da tabela = 3370");
ok(/Lido às 15:20/.test(p.fonte), "fonte com a hora");
ok(paradas(lista, 50, ctx).linhas.length === 0 && /Nenhuma/.test(paradas(lista, 50, ctx).resumo), "nenhuma parada");

// 2. Situação de uma OS
const s = situacaoDaOs(lista, `OS ${lista[1].numero}`, ctx);
ok(s.resumo.includes("AMAZON ACO LTDA") && s.resumo.includes("PCP") && s.resumo.includes("passou do prazo"), "situação da OS com dono e prazo");
ok(/encerrada: Finalizada/.test(situacaoDaOs(lista, "90001", ctx, { situacao: "Finalizada", total: 300 }).resumo), "OS encerrada");
ok(/Não achei/.test(situacaoDaOs(lista, "1", ctx).resumo), "OS inexistente");

// 3. Meta
const m = metaDoMes({ entraram: 148, projecao: 230, esperadoAteHoje: 150, aprovacao: 0.84, ticket: 285 }, lerMetas(null), ctx);
ok(m.resumo.includes("230") && m.resumo.includes("meta 300"), "meta: projeção de entradas");
ok(m.resumo.includes((94500).toLocaleString("pt-BR", { minimumFractionDigits: 2 })), "meta de valor = 300 × 90% × 350 = 94.500");
ok(lerMetas({ entrada: 320, aprovacao: 0.85, ticket: "x" }).ticket === 350 && lerMetas({ entrada: 320 }).entrada === 320, "metas gravadas + padrão");

// 4. Dinheiro por estação
const d = dinheiroPorEstacao(lista, ctx);
const pecas = d.linhas.find((l) => String(l.estacao).startsWith("Peças"))!;
ok(pecas.qtd === 3 && pecas.valor === 2270, "peças: 3 OS, R$ 2.270");
ok(d.linhas.reduce((s, l) => s + Number(l.qtd), 0) === lista.length, "toda OS cai em uma estação");
ok(/Peças/.test(d.resumo), "maior estação = peças");

// 5. Atrasadas
const a = atrasadas(lista, ctx);
ok(a.linhas.length === 2 && !a.linhas.some((l) => l.os === lista[6].numero), "atrasadas: sem recusadas e sem antigas");

// 6. Fila da pessoa
ok(filaDaPessoa(lista, "pcp", ctx).linhas.length === 3, "fila do PCP (inclui antiga)");
ok(filaDaPessoa(lista, "Patricia", ctx).linhas.length === 2, "fila da Patricia = negociação e retirada dela (não a do consultor)");
ok(filaDaPessoa(lista, "neto", ctx).linhas.length === 1, "fila do Neto pelo sobrenome");
ok(/Diga o nome/.test(filaDaPessoa(lista, "", ctx).resumo), "sem nome pede o nome");

// 7. Cliente
ok(osDoCliente(lista, "amazon aço", ctx).linhas.length === 1, "cliente sem acento");
ok(/3 letras/.test(osDoCliente(lista, "am", ctx).resumo), "busca curta pede 3 letras");

// 8. Prontas
const pr = prontasNaoRetiradas(lista, { valor_dia: 2, a_partir_do_dia: 8 }, ctx);
ok(pr.linhas.length === 2 && /1 OS pronta espera/.test(pr.resumo), "prontas + remontadas");
ok(pr.linhas.find((l) => l.os === lista[3].numero)?.estadia === 0, "6 dias: ainda sem estadia");
ok(pr.linhas.find((l) => l.os === lista[3].numero)?.dono === "Jose", "dono da pronta = vendedor");

// 9 e 10. Peças e lucro
const calc = {
  numero: "95024", equipamento: "GA7020", situacao: "Orçada",
  pecas: [
    { codigo: "A1", nome: "Induzido", quantidade: 1, saldo: 0, codigoAtual: null, saldoAtual: null, makitaSaldo: 3, cobrado: 200, custo: 90, lucro: 110 },
    { codigo: "B2", nome: "Escova", quantidade: 2, saldo: 5, codigoAtual: null, saldoAtual: null, makitaSaldo: null, cobrado: 40, custo: 10, lucro: 30 },
    { codigo: "C3", nome: "Rolamento", quantidade: 1, saldo: 0, codigoAtual: "C4", saldoAtual: 2, makitaSaldo: null, cobrado: 30, custo: null, lucro: null },
    { codigo: "D5", nome: "Chave", quantidade: 1, saldo: null, codigoAtual: null, saldoAtual: null, makitaSaldo: 0, cobrado: 20, custo: null, lucro: null },
  ],
  totais: { total: 450, servicos: 160, cobradoPecas: 290, custoPecas: 100, lucroOs: 300, margemOs: 67, pecasSemCusto: 2 },
};
const pc = pecasDaOs(calc, ctx);
ok(/Faltam 2 peças de 4/.test(pc.resumo) && /Makita Manaus tem 1/.test(pc.resumo), "faltam 2, Makita tem 1");
ok(pc.linhas[2].situacao === "tem", "código novo do de/para com saldo conta como tem");
ok(pc.linhas[3].loja === "sem cadastro", "peça sem cadastro");
ok(/Todas as/.test(pecasDaOs({ ...calc, pecas: [calc.pecas[1]] }, ctx).resumo), "todas com estoque");
const lu = lucroDaOs(calc, ctx);
ok(/lucro bruto R\$\s?300,00 \(67%\)/.test(lu.resumo) && /2 peças estão sem custo/.test(lu.resumo), "lucro com aviso de peça sem custo");
ok(/abaixo de 30%/.test(lucroDaOs({ ...calc, totais: { ...calc.totais, margemOs: 25, pecasSemCusto: 0 } }, ctx).resumo), "alerta de margem < 30%");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
