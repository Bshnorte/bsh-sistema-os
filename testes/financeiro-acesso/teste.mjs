// Financeiro da Chavinha: roda a função REAL do servidor (chavinha/acoes.ts) com usuário, banco e Bling
// falsos. Confere quem pode ver, que nada é lido do Bling para quem não pode, e as somas.
// Uso: node testes/financeiro-acesso/teste.mjs (precisa do esbuild: ver testes/chavinha-tela/montar.mjs)
import { build } from "esbuild";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const raiz = new URL("../../", import.meta.url).pathname;
const FALSOS = {
  "server-only": "",
  "@/lib/usuario": "export const usuarioAtual = async () => globalThis.T.eu;",
  "@/lib/supabase/admin": `export const clienteAdmin = () => ({ from: (t) => { const q = { select: () => q, eq: () => q, not: () => q, order: () => q, range: async () => ({ data: globalThis.T.painel, error: null }), maybeSingle: async () => t === "parametros_loja" ? globalThis.T.parametro : { data: null, error: null }, upsert: async (v) => { globalThis.T.parametro = { data: { valor: v.valor }, error: null }; return { error: null }; } }; return q; } });`,
  "../painel/dados": "export const carregarPainel = async () => ({ lista: globalThis.T.painel });",
  "@/lib/bling": `export class ErroBling extends Error { constructor(c, m, s) { super(m); this.codigo = c; this.status = s; } }
    export const medidorBling = {}, clienteAdmin = 0;
    export const blingGet = async (c, p) => { globalThis.T.bling.push([c, p]); const r = globalThis.T.responde(c, p ?? {}); if (typeof r === "number") throw new ErroBling("HTTP", "x", r); return { data: r }; };`,
};
// O resto que acoes.ts importa do servidor não é usado aqui.
const VAZIOS = ["../resumo/acoes", "@/lib/ia-porta", "@/lib/oficina-servidor"];
const saida = join(mkdtempSync(join(tmpdir(), "fin-")), "acoes.mjs");
await build({
  stdin: { contents: `export { consultarFinanceiro } from "@/app/(sistema)/chavinha/acoes"; export { liberarFinanceiro } from "@/lib/financeiro-acesso";`, resolveDir: raiz, loader: "ts" },
  bundle: true, format: "esm", platform: "node", outfile: saida, alias: { "@": join(raiz, "src") }, logLevel: "error",
  plugins: [{ name: "falsos", setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => a.path in FALSOS || VAZIOS.includes(a.path) ? { path: a.path, namespace: "falso" } : null);
    b.onLoad({ filter: /.*/, namespace: "falso" }, (a) => ({ contents: FALSOS[a.path] ?? "export const atualizarResumoAoAbrir = 0, perguntarIA = 0, quadroDaOficina = 0;", loader: "js" }));
  } }],
});

const G = { id: "g", perfil: "gestor" }, P = { id: "patricia", perfil: "vendedor" }, N = { id: "neto", perfil: "vendedor" }, H = { id: "henrique", perfil: "pcp" };
const iso = (d) => new Date(Date.now() + d * 86400e3).toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
const CONTAS = [
  { id: 1, situacao: 1, vencimento: iso(-5), valor: 100, contato: { id: 11 } },
  { id: 2, situacao: 3, vencimento: iso(-2), valor: 1000, contato: { id: 12 } },
  { id: 3, situacao: 1, vencimento: iso(3), valor: 50.55, contato: { id: 11 } },
  { id: 5, situacao: 2, vencimento: iso(-1), valor: 7777, contato: { id: 11 } },
  { id: 4, situacao: 5, vencimento: iso(3), valor: 9999, contato: { id: 11 } },
];
const T = globalThis.T = { eu: G, parametro: { data: null, error: null }, bling: [], responde(c, p) {
  if (c === "/contas/pagar") return p.situacao ? CONTAS.filter((x) => x.situacao === p.situacao && x.situacao !== 3) : CONTAS; // como o Bling real: o filtro 3 não traz as pagas em parte
  if (c === "/contatos") return [{ id: 11, nome: "BOSCH EXEMPLO" }, { id: 12, nome: "CAIANA EXEMPLO" }];
  if (c.startsWith("/contas/pagar/")) return c.endsWith("/2") ? { saldo: 400, historico: "ALUGUEL LOJA" } : { saldo: 1, historico: "Peças" };
  if (c === "/pedidos/vendas") return [{ id: 1, numero: 7, data: iso(0), total: 10.1, contato: { nome: "A" }, situacao: { id: 9, valor: 1 } }, { id: 2, numero: 8, data: iso(0), total: 500, contato: { nome: "B" }, situacao: { id: 12, valor: 2 } }];
  // Como o Bling real: páginas curtas, sem respeitar limite.
  if (c === "/caixas") return p.pagina <= 4 ? [{ id: `c${p.pagina}`, debCred: "C", valor: 30, data: iso(0) }, { id: `d${p.pagina}`, debCred: "D", valor: 12, data: iso(0), contato: { nome: "Luz" } }, { id: "repetido", debCred: "D", valor: 1, data: iso(0) }] : [];
  return 404;
} };
const { consultarFinanceiro, liberarFinanceiro } = await import(pathToFileURL(saida));

let falhas = 0;
const ok = (c, t) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const pagar = { assunto: "pagar", situacao: "aberto", periodo: null, nome: null };
const como = async (eu, c = pagar) => { T.eu = eu; T.bling = []; const r = await consultarFinanceiro(c); return { ...r, texto: r.texto.replace(/\u00a0/g, " "), leu: T.bling.length }; };

for (const u of [P, N, H]) for (const assunto of ["pagar", "receber", "vendas", "caixa", "os"]) {
  const r = await como(u, { ...pagar, assunto });
  ok(!r.ok && r.leu === 0 && !r.linhas, `sem liberação, ${u.id} não vê ${assunto} e nada é lido`);
}
const normal = T.responde;
let r = await como(G);
ok(r.ok && r.linhas.length === 3 && r.texto.includes("2 contas atrasadas, R$ 500,00") && r.texto.includes("Total de R$ 550,55"), `gestor vê; paga em parte entra pelo saldo; paga e cancelada ficam fora: ${r.texto}`);
ok(r.linhas[0].titulo === "BOSCH EXEMPLO" && !/R\$|BOSCH/.test(r.resumo), "nome do fornecedor vem, e o resumo para a IA não leva valor nem nome");
await liberarFinanceiro("patricia", true, "g");
ok((await como(P)).ok && !(await como(N)).ok && !(await como(H)).ok, "liberada só a Patricia: ela vê, os outros não");
await liberarFinanceiro("patricia", false, "g");
ok(!(await como(P)).ok, "tirou a liberação: deixa de ver na hora");
await liberarFinanceiro("patricia", true, "g");
const antes = T.parametro; T.parametro = { data: null, error: { message: "caiu" } };
ok(!(await como(P)).ok && (await como(P)).leu === 0, "banco falhou ao ler a liberação: fecha, não abre");
T.parametro = antes;

r = await como(G, { ...pagar, nome: "aluguel" });
ok(r.linhas.length === 1 && r.texto.includes("R$ 400,00"), "acha pela descrição quando o nome não bate");
T.responde = (c, p) => (c === "/contas/pagar" ? (p.pagina <= 2 ? Array.from({ length: p.pagina === 1 ? 100 : 60 }, (_, i) => ({ id: p.pagina * 1000 + i, situacao: 1, vencimento: iso(1), valor: 1, contato: { id: 11 } })) : []) : c.startsWith("/contas/pagar/") ? 404 : c === "/contatos" ? [{ id: 11, nome: "BOSCH EXEMPLO" }] : 404);
r = await como(G, { ...pagar, nome: "aluguel" });
ok(!r.ok && r.texto.includes("160 contas") && !r.texto.includes("Nenhuma"), `contas demais para olhar a descrição: diz isso, não diz que não há conta: ${r.texto}`);
T.responde = normal;
r = await como(G, { ...pagar, assunto: "vendas" });
ok(r.texto.includes("1 pedido de venda") && r.texto.includes("R$ 10,10"), "venda cancelada não soma");
r = await como(G, { ...pagar, assunto: "caixa" });
ok(r.texto.includes("entraram R$ 120,00 e saíram R$ 49,00"), `caixa lê todas as páginas curtas e não repete lançamento: ${r.texto}`);
const os = (bling_id, chave, falta) => ({ bling_id, chave, situacao: chave, falta, cliente: "X", cliente_id: "x" });
T.painel = [os(1, "servico_concluido", 100), os(2, "aprovada", 50), os(3, "orcada", 70), os(4, "montar", 5000), os(5, "remontado", 900), os(6, "aprovada", 0)];
r = await como(G, { ...pagar, assunto: "os" });
ok(r.texto.includes("Falta receber R$ 150,00 em 2 OS") && r.texto.includes("Orçamentos ainda sem aprovação (1 OS) somam R$ 70,00") && r.linhas.length === 3, `recusada não entra no que falta receber: ${r.texto}`);
T.responde = () => 403; r = await como(G);
ok(!r.ok && r.texto.includes("não liberou Contas a Pagar"), "Bling sem permissão: diz o que falta");
T.responde = (c) => (c === "/contas/pagar" ? Array.from({ length: 100 }, (_, i) => ({ id: Math.random(), situacao: 1, vencimento: iso(1), valor: i, contato: { id: 11 } })) : normal(c, {})); r = await como(G);
ok(!r.ok && r.texto.includes("período menor"), "contas demais: não mostra soma pela metade");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO OK");
process.exit(falhas ? 1 : 0);
