// Chavinha, financeiro: leitura da frase, datas e somas (sem banco, sem Bling, sem IA).
// Uso: node --experimental-strip-types testes/chavinha-financeiro.mts
import { combinaNome, entenderFinanceiro, fraseDasContas, intervaloDaConsulta, lerConsultaFin, pedidoEmPalavras, type ConsultaFin } from "../src/lib/chavinha-financeiro.ts";
import { INSTRUCOES_CHAVINHA, lerInterpretacao } from "../src/lib/chavinha-ia.ts";
import { nomeQueSobra } from "../src/lib/chavinha.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const HOJE = "2026-12-25"; // sexta
const le = (t: string) => entenderFinanceiro(t, HOJE, nomeQueSobra);
const espera = (t: string, e: Partial<ConsultaFin> | null) => {
  const r = le(t);
  ok(e === null ? r === null : JSON.stringify(r) === JSON.stringify({ situacao: "aberto", periodo: null, nome: null, ...e, ...{} }) || Boolean(r) && Object.entries({ situacao: "aberto", periodo: null, nome: null, ...e }).every(([k, v]) => JSON.stringify(r![k as keyof ConsultaFin]) === JSON.stringify(v)), `"${t}"${e === null ? " não é daqui" : ""} -> ${JSON.stringify(r)}`);
};

espera("contas a pagar", { assunto: "pagar" });
espera("Quais as contas a pagar de amanhã?", { assunto: "pagar", periodo: "amanha" });
espera("quanto tenho que pagar essa semana?", { assunto: "pagar", periodo: "semana" });
espera("contas a pagar atrasadas", { assunto: "pagar", situacao: "atrasado" });
espera("contas pagas em novembro", { assunto: "pagar", situacao: "quitado", periodo: { de: "2026-11-01", ate: "2026-11-30" } });
espera("contas a pagar em janeiro", { assunto: "pagar", periodo: { de: "2027-01-01", ate: "2027-01-31" } });
espera("contas a pagar da Makita", { assunto: "pagar", nome: "makita" });
espera("contas a receber no mês que vem", { assunto: "receber", periodo: "proximo_mes" });
espera("o que temos a receber hoje?", { assunto: "receber", periodo: "hoje" });
espera("contas a pagar dia 28/12", { assunto: "pagar", periodo: { de: "2026-12-28", ate: "2026-12-28" } });
espera("quanto vendemos ontem?", { assunto: "vendas", periodo: "ontem" });
espera("faturamento do mês passado", { assunto: "vendas", periodo: "mes_passado" });
espera("entradas e saídas do caixa hoje", { assunto: "caixa", periodo: "hoje" });
for (const t of ["quais as OS em aprovada?", "quanto falta receber da OS 95078", "OS atrasadas", "o Jonathan tem algo a pagar?", "contas a pagar de hoje e amanhã", "contas a pagar dia 31/02", "qual a margem das vendas", "peças a receber", "o que sai amanhã"]) espera(t, null);

const c = (x: Partial<ConsultaFin>): ConsultaFin => ({ assunto: "pagar", situacao: "aberto", periodo: null, nome: null, ...x });
const i = (x: Partial<ConsultaFin>) => Object.values(intervaloDaConsulta(c(x), HOJE)).join(" ");
ok(i({}) === "2025-12-25 2027-01-24" && i({ situacao: "atrasado" }) === "2025-12-25 2026-12-24", "sem período: atrasadas de 12 meses e 30 dias à frente");
ok(i({ periodo: "semana" }) === "2026-12-21 2026-12-27" && i({ periodo: "proximo_mes" }) === "2027-01-01 2027-01-31" && i({ periodo: "mes_passado" }) === "2026-11-01 2026-11-30", "semana de segunda a domingo e virada do ano");
ok(i({ situacao: "atrasado", periodo: "mes" }) === "2026-12-01 2026-12-24" && i({ assunto: "vendas" }) === "2026-12-01 2026-12-25", "atrasada só até ontem; vendas do mês até hoje");

const contas = [{ vencimento: "2026-12-10", valor: 100.1 }, { vencimento: "2026-12-25", valor: 200.2 }, { vencimento: "2026-12-30", valor: 0.3 }];
const f = fraseDasContas(c({}), contas, HOJE).replace(/\u00a0/g, " ");
ok(f.includes("1 conta atrasada, R$ 100,10") && f.includes("2 contas ainda no prazo, R$ 200,50") && f.includes("Total de R$ 300,60"), `soma sem erro de centavo, e a que vence hoje não é atrasada: ${f}`);
ok(!/R\$/.test(pedidoEmPalavras(c({ nome: "Makita" }), HOJE)), "o que segue para a IA não tem valor");
ok(combinaNome("CAIANA FRANCPOL FINANCEIRO", "francpol") && !combinaNome("BOSCH", "makita") && combinaNome("Salário", "salario"), "nome sem acento e pelo começo");

ok(lerConsultaFin({ assunto: "salarios" }) === null && lerConsultaFin({ assunto: "pagar", periodo: "um dia" }) === null && lerConsultaFin({ assunto: "pagar", periodo: { de: "2020-01-01", ate: "2026-01-01" } }) === null && lerConsultaFin({ assunto: "pagar", situacao: "x" }) === null, "pedido inválido: recusa");
const ia = lerInterpretacao('{"tipo":"financeiro","assunto":"pagar","situacao":"aberto","periodo":{"de":"2026-12-26","ate":"2026-12-30"},"nome":"aluguel"}', "");
ok(ia?.tipo === "financeiro" && ia.consulta.nome === "aluguel", "a IA só devolve o pedido");
ok(INSTRUCOES_CHAVINHA.includes('"tipo":"financeiro"'), "a IA conhece o financeiro");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
