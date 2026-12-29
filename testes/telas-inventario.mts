// Telas do inventário físico, no computador e no celular, com dois operadores. Dados FICTÍCIOS e Bling simulado aqui
// dentro, que RECUSA e anota qualquer escrita. Banco LOCAL com as migrações.
// Antes: npx next build && BLING_API_SIMULADO_LOCAL=http://127.0.0.1:3999 BLING_CLIENT_ID=id-teste \
//   BLING_CLIENT_SECRET=segredo-teste npx next start
// Uso: node --env-file=.env.local --experimental-strip-types testes/telas-inventario.mts [pasta-prints]
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import type { Page, Browser } from "playwright";

const { chromium } = createRequire(import.meta.url)("playwright") as { chromium: { launch: () => Promise<Browser> } };
const B = process.env.BASE_URL || "http://127.0.0.1:3000", prints = process.argv[2];
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL!)) throw new Error("Só no banco local.");
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
let falhas = 0, feitos = 0;
const ok = (c: unknown, t: string) => { feitos++; console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const certo = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };

// ---------- Bling simulado ----------
const P = [
  [1, "ZT-1", "Rotor teste", "LOC 1", 5], [2, "ZT-2", "Escova teste", "LOC 1 *", 4], [3, "ZT-3", "Induzido teste", "GAV 2", 2.5], [4, "ZT-4", "Mancal teste", "LOC 8 #", 1],
  [5, "ZT-5", "Peça sem endereço", "AMCOR", 3], [6, "ZT-6", "Kit no 1", "1", 7], [7, "ZT-7", "Parafuso teste", "G1 POTE 3", 40], [8, "ZT-8", "Disco teste", "PRAT 2 CX 4", 6], [9, "ZT-9", "Peça da LOC 20", "LOC 20", 2],
] as const;
/** O Bling muda durante a contagem: a loja está aberta. */
const agora = new Map<number, number>();
const escritas: string[] = [], ajustes: string[] = [];
/** Produto em que o Bling dá erro no próximo lançamento. */
let cai = 0;
const bling = createServer((req, res) => {
  const u = new URL(req.url!, "http://x"), manda = (d: unknown, s = 200) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  req.resume();
  if (u.pathname === "/oauth/token") return manda({ access_token: "a", refresh_token: "r", expires_in: 21600 });
  if (u.pathname === "/estoques" && req.method === "POST") {
    let c = ""; req.on("data", (d) => { c += d; }); req.on("end", () => {
      const x = JSON.parse(c), id = Number(x.produto.id), tinha = agora.get(id) ?? P.find((p) => p[0] === id)![4];
      ajustes.push(`${P.find((p) => p[0] === id)![1]} ${x.operacao}${x.quantidade}`);
      if (id === cai) { cai = 0; return manda({}, 500); }
      agora.set(id, tinha + (x.operacao === "E" ? 1 : -1) * x.quantidade); manda({ data: { id: ajustes.length } }, 201);
    });
    return;
  }
  if (u.pathname === "/depositos") return manda({ data: [{ id: 77, descricao: "Geral", padrao: true }] });
  if (req.method !== "GET") { escritas.push(`${req.method} ${u.pathname}`); return manda({}, 403); }
  if (u.pathname === "/produtos") return manda({ data: Number(u.searchParams.get("pagina")) > 1 ? [] : [...P.map(([id, codigo, nome]) => ({ id, codigo, nome, tipo: "P", formato: "S", situacao: "A" })), { id: 50, codigo: "SV", nome: "Mão de obra", tipo: "S", formato: "S" }] });
  if (u.pathname === "/estoques/saldos") return manda({ data: P.filter((p) => u.searchParams.getAll("idsProdutos[]").includes(String(p[0]))).map((p) => ({ produto: { id: p[0] }, saldoFisicoTotal: agora.get(p[0]) ?? p[4], saldoVirtualTotal: 999, depositos: [{ id: 77, saldoFisico: agora.get(p[0]) ?? p[4] }] })) });
  const p = P.find((x) => u.pathname === `/produtos/${x[0]}`);
  return p ? manda({ data: { id: p[0], codigo: p[1], nome: p[2], estoque: { localizacao: p[3], saldoVirtualTotal: 999 } } }) : manda({ data: [] });
}).listen(3999, "127.0.0.1");

// ---------- pessoas e OS ----------
async function pessoa(email: string, senha: string, nome: string, perfil: string) {
  let id = certo(await admin.from("usuarios").select("id").eq("email", email).maybeSingle())?.id as string | undefined;
  if (!id) { const r = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome } }); if (r.error) throw r.error; id = r.data.user.id; }
  certo(await admin.from("usuarios").update({ perfil, ativo: true }).eq("id", id));
  return id;
}
const OS = 990_000_001;
const foto = async () => JSON.stringify(await Promise.all(["oficina_os", "oficina_pecas", "os_bling", "os_bling_itens"].map(async (t) => certo(await admin.from(t).select("*").order(t === "os_bling_itens" ? "os_bling_id" : "bling_id")))).then(async (x) => [...x, certo(await admin.from("estoque_pecas").select("*").order("produto_id"))]));

const browser = await chromium.launch();
const erros: string[] = [];
async function entrar(email: string, senha: string, tela: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport: tela, hasTouch: tela.width < 500, isMobile: tela.width < 500 }), p = await ctx.newPage();
  p.on("pageerror", (e) => erros.push(e.message));
  await p.goto(B + "/login"); await p.fill("#email", email); await p.fill("#senha", senha); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  return p;
}
const t = (p: Page, x: string) => p.locator(`[data-teste="${x}"]`);
const item = (p: Page, sku: string) => p.locator(`[data-teste=inv-item][data-sku="${sku}"]`);
const campo = (p: Page, sku: string) => item(p, sku).locator("input.inv-qtd");
const salvo = (p: Page) => p.waitForSelector("[data-teste=inv-sinc][data-estado=salvo]");
const print = async (p: Page, n: string) => { if (prints) await p.screenshot({ path: `${prints}/${n}.png`, fullPage: false }); };
let sessao = 0;
const contado = async (sku: string, loc: string) => {
  const r = certo(await admin.from("inventario_contagens").select("quantidade_contada, automatico, inventario_produtos!inner(sku), inventario_posicoes!inner(localizacao)").eq("sessao_id", sessao).eq("inventario_produtos.sku", sku).eq("inventario_posicoes.localizacao", loc));
  return r!.length ? Number(r![0].quantidade_contada) : null;
};
const posicao = async (loc: string) => certo(await admin.from("inventario_posicoes").select("id, status").eq("sessao_id", sessao).eq("localizacao", loc).single())!;
const ir = async (p: Page, loc: string) => { await p.goto(`${B}/inventario?p=${(await posicao(loc)).id}`); await t(p, "inv-posicao-atual").getByRole("heading", { name: new RegExp(`: ${loc}( |$)`) }).waitFor(); await p.waitForSelector("[data-teste=inv-item], [data-teste=inv-vazia]"); };
const concluir = async (p: Page) => { await t(p, "inv-concluir").click(); await t(p, "inv-concluir-sim").click(); await t(p, "inv-concluir-sim").waitFor({ state: "detached" }); };

try {
  const gestor = await pessoa("marcus.teste@exemplo.com", "Gestor-12345", "Marcus Teste", "gestor");
  const equipe = [await pessoa("ana.inventario@exemplo.com", "Oficina-12345", "Ana Teste", "pcp"),
    await pessoa("bia.inventario@exemplo.com", "Vendas-12345", "Bia Teste", "vendedor")];
  // Nem a chave do servidor grava direto nas tabelas: só pelas funções.
  ok((await admin.from("inventario_acessos").insert({ usuario_id: equipe[0] })).error, "gravação direta na tabela é recusada pelo banco");
  for (const p of equipe) certo(await admin.rpc("inventario_acesso", { p_usuario: gestor, p_pessoa: p, p_liberar: false }));
  for (const s of certo(await admin.from("inventario_sessoes").select("id").in("status", ["preparando", "aberta"]))!) certo(await admin.rpc("inventario_status", { p_usuario: gestor, p_sessao: s.id, p_status: "cancelada" }));
  await admin.from("os_bling").delete().in("bling_id", [OS, OS + 1]);
  certo(await admin.from("os_bling").insert({ bling_id: OS, numero: "99001", situacao_nome: "Aprovada", equipamento: "SERRA TESTE" }));
  certo(await admin.from("os_bling_itens").insert({ os_bling_id: OS, tipo: "peca", ordem: 1, codigo: "ZT-1", nome: "Rotor teste", quantidade: 2 }));
  certo(await admin.from("oficina_os").insert({ bling_id: OS, sacola: 3 }));
  certo(await admin.from("oficina_pecas").insert({ bling_id: OS, chave: "ZT1", situacao: "ok", origem: "estoque" }));
  const antes = await foto();

  // ---------- acesso ----------
  const g = await entrar("marcus.teste@exemplo.com", "Gestor-12345", { width: 1400, height: 900 });
  const r = await g.request.get(B + "/api/bling/conectar", { maxRedirects: 0 });
  await g.goto(`${B}/api/bling/retorno?code=codigo-ok&state=${new URL(r.headers().location).searchParams.get("state")}`);
  const ana = await entrar("ana.inventario@exemplo.com", "Oficina-12345", { width: 390, height: 844 });
  const bia = await entrar("bia.inventario@exemplo.com", "Vendas-12345", { width: 1200, height: 800 });
  await ana.goto(B + "/inventario"); ok(!ana.url().endsWith("/inventario") || !(await t(ana, "tela-inventario").count()), "PCP não liberado não abre o inventário");
  await bia.goto(B + "/inventario"); ok(!(await t(bia, "tela-inventario").count()), "vendedor não liberado não abre o inventário");
  ok((await bia.request.get(B + "/inventario/dados?ver=painel&sessao=1")).status() === 403, "rota recusa quem não foi liberado");
  ok((await bia.request.get(B + "/inventario/exportar?tipo=relatorio&formato=csv&sessao=1")).status() === 403, "exportação recusa quem não foi liberado");
  ok((await g.request.post(B + "/inventario/dados", { data: { acao: "criar", nome: "x" }, headers: { Origin: "https://outro.exemplo.com" } })).status() === 403, "gravação vinda de outro site é recusada");
  const fora = await (await browser.newContext()).newPage(); await fora.goto(B + "/inventario"); ok(fora.url().includes("/login"), "sem login vai para a entrada");

  // ---------- preparar ----------
  await g.goto(B + "/inventario"); ok(await g.locator("a[href='/inventario']").count(), "gestor vê Inventário no menu");
  if (await t(g, "aba-preparar").count()) await t(g, "aba-preparar").click(); // já houve um inventário encerrado
  await t(g, "prep-nome").fill("Teste de telas"); await t(g, "prep-ensaio").uncheck(); await t(g, "prep-criar").click();
  await t(g, "prep-ler").click(); await t(g, "prep-validar").waitFor({ timeout: 60_000 });
  sessao = certo(await admin.from("inventario_sessoes").select("id").order("id", { ascending: false }).limit(1).single())!.id;
  const locs = certo(await admin.from("inventario_posicoes").select("localizacao, grupo").eq("sessao_id", sessao))!;
  ok(locs.filter((x) => x.grupo === "LOC").length === 65, "as 65 LOC existem, também as vazias");
  ok(locs.some((x) => x.localizacao === "S3"), "a sacola S3 é uma posição");
  const prod = certo(await admin.from("inventario_produtos").select("sku, saldo_bling, localizacao_original, inventario_posicoes(localizacao)").eq("sessao_id", sessao))! as unknown as { sku: string; saldo_bling: number; localizacao_original: string; inventario_posicoes: { localizacao: string } | null }[];
  const casa = (s: string) => prod.find((x) => x.sku === s)?.inventario_posicoes?.localizacao;
  ok(casa("ZT-3") === "LOC 2" && casa("ZT-2") === "LOC 1" && casa("ZT-4") === "LOC 8", "GAV 2 vira LOC 2; * e # são ignorados");
  ok(casa("ZT-6") === "LOJA", "endereço 1 é o salão da loja, não a LOC 1");
  ok(prod.find((x) => x.sku === "ZT-3")?.localizacao_original === "GAV 2", "endereço original fica guardado");
  ok(Number(prod.find((x) => x.sku === "ZT-1")?.saldo_bling) === 5, "saldo é o físico, não o virtual");
  await print(g, "1-preparar");
  for (const n of ["Ana Teste", "Bia Teste"]) { await t(g, "prep-pessoas").getByLabel(n).click(); await t(g, "of-aviso").filter({ hasText: `${n} pode contar` }).waitFor(); }
  await t(g, "prep-abrir").click(); await t(g, "prep-confirmar").click(); await t(g, "inv-posicao-atual").waitFor();
  ok(true, "gestor criou, leu a base, liberou a equipe e abriu");

  // ---------- contar ----------
  await ir(g, "LOC 1");
  ok((await campo(g, "ZT-1").inputValue()) === "" && (await item(g, "ZT-1").innerText()).includes("pendente"), "não contado aparece pendente, não zero");
  await campo(g, "ZT-1").fill("2"); await campo(g, "ZT-1").press("Enter"); await salvo(g); await g.waitForTimeout(500);
  ok((await contado("ZT-1", "LOC 1")) === 2, "quantidade digitada vai para o banco");
  ok(await campo(g, "ZT-2").evaluate((e) => e === document.activeElement), "Enter passa para o próximo campo");
  await g.reload(); await item(g, "ZT-1").waitFor(); ok((await campo(g, "ZT-1").inputValue()) === "2", "atualizar a página mantém a contagem");
  await print(g, "2-contagem-computador");
  await ir(ana, "LOC 1"); ok((await campo(ana, "ZT-1").inputValue()) === "2", "o celular continua de onde o computador parou");
  ok(await ana.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no celular não sobra tela para o lado");
  await print(ana, "3-contagem-celular");
  await t(g, "inv-concluir").click(); ok((await t(g, "inv-zerar").innerText()).includes("1 produto"), "ao concluir, avisa o que vai ficar com zero");
  ok((await contado("ZT-2", "LOC 1")) === null, "antes de confirmar, continua pendente no banco");
  await print(g, "4-concluir"); await t(g, "inv-concluir-sim").click(); await t(g, "inv-concluir-sim").waitFor({ state: "detached" });
  ok((await contado("ZT-2", "LOC 1")) === 0 && (await posicao("LOC 1")).status === "concluida", "não contado vira zero ao concluir");

  // ---------- requisito principal: LOC 1 com 2, 3 achadas na LOC 8 ----------
  await ir(ana, "LOC 8");
  await t(ana, "inv-busca").fill("zt1"); await t(ana, "inv-achei").first().click();
  await t(ana, "dev-qtd").fill("3"); ok((await t(ana, "dev-explica").innerText()).includes("já foi concluída"), "o destino certo vem escolhido e a tela explica");
  await print(ana, "5-devolver-celular");
  await t(ana, "dev-gravar").dblclick(); await t(ana, "dev-gravar").waitFor({ state: "detached" });
  ok((await contado("ZT-1", "LOC 1")) === 5 && (await posicao("LOC 1")).status === "concluida", "LOC 1 passou de 2 para 5 e continua concluída");
  ok((await contado("ZT-1", "LOC 8")) === null, "nada ficou somado na LOC 8");
  ok(certo(await admin.from("inventario_reposicionamentos").select("id").eq("sessao_id", sessao))!.length === 1, "toque duplo registrou uma vez só");
  await ir(g, "LOC 1"); ok((await campo(g, "ZT-1").inputValue()) === "5", "o computador vê as 5");
  // já contada na origem
  await ir(ana, "LOC 8"); await t(ana, "inv-busca").fill("ZT-2"); await t(ana, "inv-achei").first().click();
  await t(ana, "dev-qtd").fill("4"); await t(ana, "dev-aqui").click(); await t(ana, "dev-gravar").click(); await t(ana, "dev-gravar").waitFor({ state: "detached" });
  ok((await contado("ZT-2", "LOC 8")) === 4, "peça que fica é contada onde está");
  await item(ana, "ZT-2").locator("[data-teste=inv-mover]").click(); await t(ana, "dev-qtd").fill("3"); await t(ana, "dev-contada-sim").click(); await t(ana, "dev-gravar").click(); await t(ana, "dev-gravar").waitFor({ state: "detached" });
  ok((await contado("ZT-2", "LOC 8")) === 1 && (await contado("ZT-2", "LOC 1")) === 3, "já contada na origem: sai de lá e entra no destino juntas");
  // destino não contado
  await t(ana, "inv-busca").fill("ZT-9"); await t(ana, "inv-achei").first().click(); await t(ana, "dev-qtd").fill("2"); await t(ana, "dev-gravar").click(); await t(ana, "dev-gravar").waitFor({ state: "detached" });
  ok((await contado("ZT-9", "LOC 20")) === null, "destino ainda não contado não soma nada");
  await ir(ana, "LOC 20"); ok((await item(ana, "ZT-9").innerText()).includes("conte junto"), "e a tela de lá avisa para contar junto");
  await campo(ana, "ZT-9").fill("2"); await campo(ana, "ZT-9").blur(); await salvo(ana); await concluir(ana);
  ok((await contado("ZT-9", "LOC 20")) === 2, "contada lá uma vez só");

  // ---------- internet caindo ----------
  await ir(ana, "G1"); await ana.context().setOffline(true);
  await campo(ana, "ZT-7").fill("38"); await campo(ana, "ZT-7").blur();
  await ana.waitForSelector("[data-teste=inv-sinc][data-estado=sem-rede]"); ok((await contado("ZT-7", "G1")) === null, "sem internet a tela avisa que não salvou");
  await print(ana, "6-sem-internet");
  await ana.context().setOffline(false); await salvo(ana); await ana.waitForTimeout(300); ok((await contado("ZT-7", "G1")) === 38, "a internet voltou e salvou sozinha");
  // resposta perdida: o servidor grava e o aparelho não fica sabendo
  let perdeu = false;
  await ana.route("**/inventario/dados", async (rota) => { if (rota.request().method() === "POST" && !perdeu) { perdeu = true; await rota.fetch(); await rota.abort(); } else await rota.continue(); });
  await campo(ana, "ZT-7").fill("39"); await campo(ana, "ZT-7").blur(); await ana.waitForSelector("[data-teste=inv-sinc][data-estado=sem-rede]"); await salvo(ana); await ana.unroute("**/inventario/dados");
  const h = certo(await admin.from("inventario_historico").select("dados_novos").eq("sessao_id", sessao).not("produto_id", "is", null))!.filter((x) => JSON.stringify(x.dados_novos).includes(":39"));
  ok(perdeu && (await contado("ZT-7", "G1")) === 39 && h.length === 1, "resposta perdida: reenvia e grava uma vez só");

  // ---------- dois ao mesmo tempo ----------
  await ir(g, "PRAT 2"); await ir(bia, "PRAT 2");
  await campo(g, "ZT-8").fill("6"); await campo(g, "ZT-8").blur(); await salvo(g);
  await campo(bia, "ZT-8").fill("9"); await campo(bia, "ZT-8").blur(); await t(bia, "of-aviso").waitFor();
  ok((await contado("ZT-8", "PRAT 2")) === 6, "quem estava com a tela velha não apaga a contagem do outro");
  await bia.waitForTimeout(500); ok((await campo(bia, "ZT-8").inputValue()) === "6", "e a tela passa a mostrar a contagem certa");

  // ---------- sacola, vazia, correção, reabrir ----------
  await ir(g, "S3"); ok((await item(g, "ZT-1").innerText()).includes("2"), "a sacola mostra o esperado"); await campo(g, "ZT-1").fill("2"); await campo(g, "ZT-1").blur(); await salvo(g); await print(g, "7-sacola"); await concluir(g);
  await ir(g, "LOC 40"); ok(await t(g, "inv-vazia").count(), "posição vazia abre"); await concluir(g); ok((await posicao("LOC 40")).status === "concluida", "e pode ser concluída");
  await ir(g, "LOC 20"); await campo(g, "ZT-9").fill("3"); await campo(g, "ZT-9").blur(); await salvo(g); await g.waitForTimeout(300); ok((await contado("ZT-9", "LOC 20")) === 3 && (await posicao("LOC 20")).status === "concluida", "correção em posição concluída");
  await t(g, "inv-reabrir").click(); await t(g, "inv-reabrir-sim").click(); await t(g, "inv-concluir").waitFor(); ok((await contado("ZT-9", "LOC 20")) === 3, "reabrir mantém o que foi contado");

  // ---------- loja aberta: uma sacola nova levou 1 disco da PRAT 2 e chegaram 2 ----------
  const lidas = async () => { for (let i = 0; i < 40; i++) { const r = certo(await admin.rpc("inventario_leituras_faltam", { p_sessao: sessao, p_limite: 0 })) as { faltam: number }; if (!r.faltam) return true; await g.waitForTimeout(500); } return false; };
  ok(await lidas(), "o saldo da hora de cada contagem é lido sozinho");
  certo(await admin.from("os_bling").insert({ bling_id: OS + 1, numero: "99002", situacao_nome: "Aprovada", equipamento: "SERRA TESTE" }));
  certo(await admin.from("os_bling_itens").insert({ os_bling_id: OS + 1, tipo: "peca", ordem: 1, codigo: "ZT-8", nome: "Disco teste", quantidade: 1 }));
  certo(await admin.from("oficina_os").insert({ bling_id: OS + 1, sacola: 4 })); certo(await admin.from("oficina_pecas").insert({ bling_id: OS + 1, chave: "ZT8", situacao: "ok", origem: "estoque" }));
  const comSacolaNova = await foto();
  agora.set(8, 8); await ir(g, "PRAT 2"); await campo(g, "ZT-8").fill("7"); await campo(g, "ZT-8").blur(); await salvo(g); await g.waitForTimeout(300);
  ok(await lidas(), "contou de novo, leu de novo"); await concluir(g);
  agora.set(8, 5); // vendeu 3 depois de contar
  await ir(g, "LOC 20"); await concluir(g); ok(await lidas(), "nada por ler");

  // ---------- folha de papel ----------
  await t(g, "aba-folha").click(); await t(g, "folha-dia").fill("2026-12-20"); await t(g, "folha-contador").fill("Caio Teste"); await t(g, "folha-texto").fill("LOC 2\nZT-3 2\nLOC 41 vazia\nLOC 42\nXX-99 1");
  await t(g, "folha-conferir").click(); await t(g, "folha-problemas").waitFor(); ok((await t(g, "folha-linhas").innerText()).includes("Linha 5: código não encontrado"), "código errado na folha é apontado"); await print(g, "8a-folha-erro");
  ok((await contado("ZT-3", "LOC 2")) === null, "e nada é lançado");
  await t(g, "folha-texto").fill("LOC 2\nZT-3 2\nLOC 41 vazia\nLOC 42"); await t(g, "folha-inteira-LOC 42").uncheck(); await t(g, "folha-conferir").click(); await t(g, "folha-certa").waitFor(); ok((await contado("ZT-3", "LOC 2")) === null, "conferir não lança"); await print(g, "8b-folha-certa");
  await t(g, "folha-lancar").click(); await g.getByText("Folha lançada").waitFor();
  ok((await contado("ZT-3", "LOC 2")) === 2 && (await posicao("LOC 2")).status === "concluida" && (await posicao("LOC 41")).status === "concluida" && (await posicao("LOC 42")).status === "pendente", "lança e conclui só as posições completas");
  ok(await lidas(), "lê o saldo da folha"); await g.reload(); await t(g, "aba-folha").click(); ok((await t(g, "folhas-lancadas").innerText()).includes("Contada em 20/12 por Caio Teste"), "a folha guarda quem contou"); ok(!(await t(g, "aba-recontar").count()), "não há mais lista de recontagem");
  await t(g, "folha-nome").fill("Caio T."); await t(g, "folha-nome-salvar").click(); await t(g, "folhas-lancadas").getByText("por Caio T.").waitFor(); await print(g, "8c-quem-contou"); ok(true, "o nome pode ser corrigido");
  await ir(g, "LOC 2"); ok((await t(g, "inv-posicao-atual").innerText()).includes("Contada na folha por Caio T., 20/12"), "a posição mostra quem contou, não quem lançou");

  // ---------- a peça já foi inventariada? ----------
  const peca = (p: Page, c: string) => p.request.get(`${B}/api/inventario-pecas?c=${c}`).then((x) => x.json());
  const pz = await peca(bia, "ZT-3,zt1,NADA"); ok(pz.ZT3?.contada[0].l === "LOC 2" && pz.ZT3.dia === "2026-12-20" && pz.ZT1 && !pz.NADA, `vendedor lê a situação da peça ${JSON.stringify(pz)}`);
  ok(!(await (await fora.request.get(`${B}/api/inventario-pecas?c=ZT3`)).text()).includes("LOC 2"), "sem login não lê nada");
  await t(g, "inv-busca").fill("ZT-3"); await t(g, "inv-resultados").getByText("Inventariada em 20/12: LOC 2 (2)").waitFor(); ok(true, "a busca do inventário mostra a situação"); await print(g, "8d-peca");

  // ---------- acompanhar e exportar ----------
  await t(g, "aba-painel").click(); await t(g, "inv-kpi").first().waitFor(); ok((await g.getByRole("button", { name: "✓ LOC 2", exact: true }).getAttribute("title"))?.includes("por Caio T."), "o painel diz quem contou"); await print(g, "8-painel");
  await t(g, "aba-historico").click(); await t(g, "inv-historico").waitFor(); ok((await t(g, "inv-historico").innerText()).includes("Ana Teste"), "histórico mostra quem fez"); await print(g, "9-historico");
  await t(g, "aba-relatorio").click(); await t(g, "inv-relatorio").waitFor(); await print(g, "10-relatorio");
  const baixar = async (n: string) => { const [d] = await Promise.all([g.waitForEvent("download"), t(g, n).click()]); return readFileSync(await d.path()); };
  const csv = (await baixar("baixar-relatorio-csv")).toString("utf8"); console.log(csv.split("\n").slice(0, 3).join("\n"));
  const cab = csv.replace(/^\uFEFF/, "").split(/\r?\n/)[0].split(";"), l1 = csv.split(/\r?\n/).find((l) => /^"?ZT-1"?;/.test(l))?.split(";") ?? [];
  console.log(cab.map((c, i) => `${c}=${l1[i]}`).join(" | "));
  // Posições 5 + sacola 2 - Bling 5 = +2: a sacola é extensão do estoque.
  ok(l1.some((x, i) => /diverg|diferen/i.test(cab[i]) && Number(x.replace(/[^\d,.-]/g, "").replace(",", ".")) === 2), "divergência do ZT-1: 5 nas posições + 2 na sacola - 5 no Bling = 2");
  const l8 = csv.split(/\r?\n/).find((l) => l.startsWith("ZT-8;"))?.split(";") ?? [], col = (n: string) => l8[cab.indexOf(n)];
  ok(col("Saldo original do Bling") === "6" && col("Saldo do Bling na hora da contagem") === "8" && col("Em sacola na hora da contagem") === "1" && col("Divergência") === "0", `entrada, sacola nova e venda no meio não viram divergência (${l8.slice(5, 13).join(" ")})`);
  for (const x of ["relatorio", "contagens", "reposicionamentos"]) ok((await baixar(`baixar-${x}-xlsx`)).subarray(0, 2).toString() === "PK", `Excel de ${x}`);

  // ---------- encerrar ----------
  await t(g, "aba-preparar").click(); await t(g, "prep-encerrar").click(); await t(g, "prep-confirmar").click(); await g.locator("[data-teste=of-aviso].erro").waitFor(); ok(true, "não encerra com posição pendente");
  const resto = certo(await admin.from("inventario_posicoes").select("id, tipo").eq("sessao_id", sessao).neq("status", "concluida"))!.sort((a, b) => Number(a.tipo === "sem_local") - Number(b.tipo === "sem_local"));
  const post = (data: object) => g.request.post(B + "/inventario/dados", { data, headers: { Origin: B } }).then((x) => x.json());
  for (let i = 0; i < resto.length - 1; i += 10) await Promise.all(resto.slice(i, Math.min(i + 10, resto.length - 1)).map((x) => post({ acao: "concluir", pos: x.id, op: randomUUID() })));
  await post({ acao: "concluir", pos: resto.at(-1)!.id, op: randomUUID() });
  const cedo = await post({ acao: "status", sessao, status: "concluida" }); ok(cedo.codigo === "FALTA_LER", "não encerra antes de ler o saldo da hora de tudo");
  await g.reload(); ok(await lidas(), "a tela aberta termina de ler"); await t(g, "aba-preparar").click(); await t(g, "prep-encerrar").click(); await t(g, "prep-confirmar").click();
  await g.getByText("Encerrado", { exact: true }).waitFor(); ok(true, "com tudo concluído, encerra");
  const nao = await post({ acao: "contar", pos: (await posicao("LOC 1")).id, produto: 1, qtd: 1, versao: 0, op: randomUUID() }); ok(nao.erro, "encerrado não aceita mais contagem");

  // ---------- ajuste no Bling ----------
  ok(!ajustes.length, "até aqui nada foi ao Bling");
  ok((await ana.request.post(B + "/inventario/dados", { data: { acao: "ajustar", sessao, produto: 1, dif: 1 }, headers: { Origin: B } })).status() === 403 && (await ana.request.get(`${B}/inventario/dados?ver=ajustes-bling&sessao=${sessao}`)).status() === 403, "quem só conta não ajusta");
  await t(g, "aba-ajuste").click(); await t(g, "aj-item").first().waitFor(); const aj = (s: string) => g.locator(`[data-teste=aj-item][data-sku="${s}"]`);
  ok((await aj("ZT-3").innerText()).includes("2,5 para 2") && (await aj("ZT-1").innerText()).includes("5 para 7"), "mostra o saldo de agora e o novo"); ok(await t(g, "aj-gravar").isDisabled(), "nada vem marcado");
  agora.set(4, 9); // o ZT-4 mudou no Bling depois da contagem
  await t(g, "aj-todos").click(); ok((await t(g, "aj-item").count()) === 4 || (await t(g, "aj-item").count()) > 2, "só o grupo escolhido"); const n = await t(g, "aj-item").count(); await print(g, "13-ajuste");
  await t(g, "aj-gravar").click(); await print(g, "14-ajuste-confirma"); ok(!ajustes.length, "sem confirmar, nada sai"); cai = 3; await t(g, "aj-sim").click(); await t(g, "aj-feitos").waitFor({ timeout: 30_000 }); await t(g, "aj-pulados").waitFor();
  const pu = await t(g, "aj-pulados").innerText(); console.log(n, ajustes.join(" "), "|", pu.replace(/\n/g, " "));
  ok(pu.includes("ZT-4: o saldo no Bling mudou") && !ajustes.some((x) => x.startsWith("ZT-4")), "pula o que mudou no Bling"); ok(ajustes.includes("ZT-1 E2") && ajustes.includes("ZT-3 S0.5"), "grava a diferença, entrada ou saída");
  ok(pu.includes("ZT-3: o Bling não confirmou") && !(await aj("ZT-3").count()) && ajustes.filter((x) => x.startsWith("ZT-3")).length === 1, "sem confirmação do Bling, trava e não repete"); await print(g, "15-ajuste-feito");
  const li = t(g, "aj-feitos").locator("li", { hasText: "ZT-1" }); await li.locator("[data-teste=aj-desfazer]").click(); await t(g, "aj-sim").click(); await li.getByText("Desfeito").waitFor(); ok(ajustes.at(-1) === "ZT-1 S2" && agora.get(1) === 5, "desfazer volta ao saldo de antes");

  // ---------- segundo inventário: as sacolas conferidas no primeiro ----------
  const criado = await post({ acao: "criar", nome: "Teste de telas 2", ensaio: true }) as { id: number };
  for (let i = 0, pagina: number | null = 1; i < 60; i++) { const b = await post({ acao: "base", sessao: criado.id, pagina }) as { fim?: true; erro?: string; pagina?: number | null }; if (b.erro) throw new Error(b.erro); if (b.fim) break; pagina = b.pagina ?? null; }
  await post({ acao: "status", sessao: criado.id, status: "aberta" }); await g.goto(`${B}/inventario`); await t(g, "aba-preparar").click(); await t(g, "sac-ver").click(); await t(g, "sac-iguais").waitFor();
  ok((await t(g, "sac-iguais").innerText()).includes("S3") && (await t(g, "sac-contar").innerText()).includes("S4 (nova"), "S3 continua igual; S4 é nova e fica para contar"); await print(g, "12-sacolas");
  await t(g, "sac-gravar").click(); await g.getByText("Sacolas conferidas registradas").waitFor();
  const sacs = certo(await admin.from("inventario_posicoes").select("localizacao, status").eq("sessao_id", criado.id).in("localizacao", ["S3", "S4"]))!; ok(sacs.find((x) => x.localizacao === "S3")?.status === "concluida" && sacs.find((x) => x.localizacao === "S4")?.status === "pendente", "só a igual entra como contada");
  await post({ acao: "status", sessao: criado.id, status: "cancelada" });

  ok(escritas.length === 0, `fora do ajuste, nenhuma escrita no Bling ${escritas.join(", ")}`);
  ok((await foto()) === comSacolaNova && comSacolaNova !== antes, "OS, sacolas, peças e estoque do BSHFlow ficaram iguais");
  ok(!erros.length, `nenhum erro de tela ${erros.join(" | ")}`);
} catch (e) {
  falhas++; console.error("PAROU", e);
  let n = 0; for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `/tmp/parou-${n++}.png` }).catch(() => {});
} finally {
  await browser.close(); bling.close(); bling.closeAllConnections();
  await admin.from("os_bling").delete().in("bling_id", [OS, OS + 1]);
}
console.log(falhas ? `${falhas} de ${feitos} FALHARAM` : `Tudo certo: ${feitos} verificações`);
process.exit(falhas ? 1 : 0);
