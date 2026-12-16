// Porta de IA: regras puras (gestor, 16/12/2026). Dados fictícios.
// Uso: node --experimental-strip-types testes/ia.mts
import { custoUSD, inicioDoMesManaus, normalizarConfig, semDadosPessoais, situacaoTeto } from "../src/lib/ia-precos.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const perto = (a: number, b: number) => Math.abs(a - b) < 1e-9;

ok(perto(custoUSD("claude-sonnet-5-5", 1_000_000, 0), 2), "Sonnet 5.5: 1M de entrada = US$ 2");
ok(perto(custoUSD("gpt-6.2-sol", 0, 1_000_000), 10), "gpt-6.2-sol: 1M de saída = US$ 10");
ok(perto(custoUSD("claude-haiku-5-5", 2000, 1000), 0.0007), "Haiku 5.5: 2k/1k");
ok(perto(custoUSD("modelo-desconhecido", 1_000_000, 0), 8), "modelo desconhecido cobra pelo mais caro (8/40)");

ok(situacaoTeto(10, 50) === "livre", "teto: 20% livre");
ok(situacaoTeto(40, 50) === "aviso", "teto: 80% aviso");
ok(situacaoTeto(50, 50) === "parado", "teto: 100% parado");
ok(situacaoTeto(0, 0) === "parado", "teto zero = parado");

const c = normalizarConfig({ teto_usd: "abc", tarefas: { chavinha: { provedor: "xyz" } } });
ok(c.teto_usd === 50, "config inválida volta ao teto 50");
ok(c.tarefas.chavinha.provedor === null, "provedor desconhecido vira 'escolher depois'");
ok(c.tarefas.tecnico.modelo_anthropic === "claude-sonnet-5-5", "modelo padrão do técnico");
ok(normalizarConfig(null).reserva === false, "reserva desligada por padrão");

ok(inicioDoMesManaus(new Date("2026-12-01T02:00:00Z")).startsWith("2026-11-01"), "1/12 às 22h de Manaus ainda é novembro");
ok(inicioDoMesManaus(new Date("2026-12-16T15:00:00Z")).startsWith("2026-12-01"), "16/12 = dezembro");

const t = semDadosPessoais("Cliente João, (92) 99123-4567, cpf 123.456.789-09, joao@exemplo.com, peça 1619P07589 e 9618088985");
ok(!t.includes("99123"), "tira celular");
ok(!t.includes("123.456.789-09"), "tira CPF");
ok(!t.includes("joao@exemplo.com"), "tira e-mail");
ok(t.includes("1619P07589") && t.includes("9618088985"), "mantém códigos Bosch de 10 dígitos");
ok(!semDadosPessoais("ligar 92991234567").includes("92991234567"), "tira celular de 11 dígitos colado");
ok(!semDadosPessoais("CNPJ 12.345.678/0001-90").includes("0001-90"), "tira CNPJ");

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
