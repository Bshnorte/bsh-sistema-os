// Aba Makita / Bling (14/12/2026): envio das 3 planilhas (só gestor), busca,
// saldo do Bling simulado, divergência, "Várias peças de uma vez" e bloqueio
// do vendedor. Dados FICTÍCIOS (códigos ZT-), planilhas geradas aqui.
//
// Pré-requisitos: banco LOCAL (supabase start) com a migração 20261214010000,
// Bling simulado (node testes/bling-simulado.mjs 3999) e next start com
// BLING_API_SIMULADO_LOCAL=http://127.0.0.1:3999 BLING_CLIENT_ID=id-teste
// BLING_CLIENT_SECRET=segredo-teste.
// Uso: node --env-file=.env.local --experimental-strip-types testes/telas-makita.mts [pasta-prints]
// Opcional: MAKITA_REAIS=estoque.xlsx,maquinas.xlsx,pecas.xlsb envia também as planilhas reais (não versionadas).
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { gerarXlsx } from "../src/lib/planilha-escrever.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const B = process.env.BASE_URL || "http://127.0.0.1:3000";
const prints = process.argv[2];
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
let falhas = 0;
const ok = (c: unknown, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

// ---------- planilhas fictícias ----------
const pasta = mkdtempSync(join(tmpdir(), "makita-"));
const vazia = (n: number) => Array.from({ length: n }, () => [] as (string | number)[]);
const arq = (nome: string, linhas: (string | number | null)[][]) => { const f = join(pasta, nome); writeFileSync(f, gerarXlsx(linhas)); return f; };
const fEstoque = arq("saldo.xlsx", [
  ["PRODUTO", "ALTERNATIVO", "DESCR", "LOCALIZACAO", "ARMAZEM", "SALDO"],
  ["ZT100Z", "", "PARAFUSADEIRA TESTE ZT100", "A01B      ", "56", 3],
  ["ZT-0001-1", "", "ROTOR TESTE", "C18G05A", "56", 2],
  ["ZT-0002-2", "", "ESCOVA TESTE", "C18G05B", "56", 5],
  ["ZT100RTE", "", "PARAFUSADEIRA TESTE ZT100 KIT", "A01C", "56", 1],
]);
const CAB_M = ["FAM", "CÓDIGO MAKITA", "GRUPO LINHA / SEGMENTO", "MODELO", "DESCRICAO RESUMIDA", "RESP", "PRECO LISTA Dez/2026", "IPI", "IVA AM/AM", "ST", "NCM", "DESC PROMO",
  "À PRAZO (COM IMPOSTOS)", "À VISTA C/ 4% DESC (VALOR LÍQUIDO)", "À VISTA C/ 4% DESC PROMO (VALOR LÍQUIDO)", "À VISTA C/ 4% DESC (COM IMPOSTOS)", "À VISTA C/ 4% DESC PROMO (COM IMPOSTOS)"];
const fMaquinas = arq("maquinas.xlsx", [
  ...vazia(1), [null, "TABELA DE PREÇOS MAKITA - Máquinas e Acessórios"], [null, "Vigência DEZEMBRO/2026"], ...vazia(5),
  CAB_M,
  ["MAQ", "ZT100Z", "BATERIA 18V", "ZT100", "PARAFUSADEIRA TESTE ZT100", "Comercial", 2000, 0, 0, 0, "84672100", 0, 1000, 950, 999, 960.5, 999],
  ["MAQ", "ZT100RTE", "BATERIA 18V", "ZT100", "PARAFUSADEIRA TESTE ZT100", "Comercial", 4000, 0, 0, 0, "84672100", 0, 2000, 1900, 1999, 1920, 1999],
  ["MAQ", "ZT200-220V", "ESMERILHADEIRAS", "ZT200", "ESMERILHADEIRA TESTE ZT200 220V", "Comercial", 800, 0, 0, 0, "84672910", 0, 400, 380, 399, 384, 399],
  ["ACE", "ZT-ACE-1", "ACESSORIOS", "", "MALETA TESTE", "Descontinuado", 100, 0, 0, 14, "42029200", 30, 60, 50, 35, 57.6, 40.32],
]);
const CAB_P = ["FAM", "CÓDIGO MAKITA", "DESCRIÇÃO RESUMIDA", "APLICAÇÃO", "STATUS", "ALTERNATIVO", "LINHA", "NCM", "PREÇO LISTA Dez/2026", "IPI", "ST",
  "À PRAZO (COM IMPOSTOS)", "À VISTA C/ 2.5% DESC (VALOR LÍQUIDO)", "À VISTA C/ 2.5% DESC (COM IMPOSTOS)"];
const fPecas = arq("pecas.xlsx", [
  ...vazia(1), [null, "TABELA DE PREÇOS MAKITA - Peças e Acessórios"], [null, "Vigência DEZEMBRO/2026"], ...vazia(5),
  CAB_P,
  ["PEC", "ZT-0001-1", "ROTOR TESTE", "ZT200/ZT100/ZT300", "Em linha", "", "Peças Elétricas", "84679900", 100, 0, 0, 90, 87.75, 87.75],
  ["PEC", "ZT-0002-2", "ESCOVA TESTE", "ZT200", "Em linha", "", "Peças Elétricas", "84679900", 20, 0, 0, 18, 17.55, 17.55],
  ["PEC", "ZT-0003-3", "CARCACA TESTE", "ZT100", "Descontinuado com estoque", "", "Peças Elétricas", "84679900", 50, 0, 0, 45, 43.88, 43.88],
]);

async function garantirGestor() {
  const email = "marcus.teste@exemplo.com";
  const { data: u } = await admin.from("usuarios").select("id").eq("email", email).maybeSingle();
  if (!u) {
    const { data } = await admin.auth.admin.createUser({ email, password: "Gestor-12345", email_confirm: true, user_metadata: { nome: "Marcus Teste" } });
    await admin.from("usuarios").update({ perfil: "gestor" }).eq("id", data.user!.id);
  } else await admin.from("usuarios").update({ perfil: "gestor", ativo: true }).eq("id", u.id);
}

const browser = await chromium.launch();
try {
  await garantirGestor();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  const p = await ctx.newPage();
  await p.goto(B + "/login");
  await p.fill("#email", "marcus.teste@exemplo.com");
  await p.fill("#senha", "Gestor-12345");
  await p.click("button[type=submit]");
  await p.waitForURL(B + "/");
  // Liga o Bling simulado (mesmo caminho do Diagnóstico).
  const r = await p.request.get(B + "/api/bling/conectar", { maxRedirects: 0 });
  const estado = new URL(r.headers().location).searchParams.get("state");
  await p.goto(B + `/api/bling/retorno?code=codigo-ok&state=${estado}`);

  await p.goto(B + "/makita");
  ok(await p.locator(".abas >> text=Makita / Bling").count() === 1, "aba Makita / Bling no menu");

  // Arquivo errado no quadro errado.
  await p.setInputFiles("[data-teste=arquivo-pecas]", fEstoque);
  await p.waitForSelector("[data-teste=planilha-pecas] [role=alert]");
  ok((await p.textContent("[data-teste=planilha-pecas] [role=alert]"))!.includes("saldo de estoque"), "planilha de saldo no quadro de peças é recusada");

  for (const [tipo, f, n] of [["estoque", fEstoque, 4], ["maquinas", fMaquinas, 4], ["pecas", fPecas, 3]] as const) {
    await p.setInputFiles(`[data-teste=arquivo-${tipo}]`, f);
    await p.waitForSelector("[data-teste=confirmar-troca]");
    ok((await p.textContent("[data-teste=confirmar-troca]"))!.includes(`${n} itens`), `${tipo}: pede confirmação com ${n} itens`);
    await p.click("[data-teste=trocar-tabela]");
    await p.waitForSelector(".mk-ok-envio");
    await p.waitForSelector(`[data-teste=planilha-${tipo}] >> text=Atualizada hoje`);
  }
  const { data: lotes } = await admin.from("makita_lotes").select("tipo, situacao, linhas");
  ok(lotes!.filter((l) => l.situacao === "ativo").length === 3, "3 tabelas ativas");

  // Busca por modelo.
  await p.fill("[data-teste=busca-makita]", "ZT100");
  await p.waitForSelector('[data-teste=linha-makita][data-codigo="ZT100Z"]');
  const linhas = await p.locator("[data-teste=linha-makita]").evaluateAll((es) => es.map((e) => e.getAttribute("data-codigo")));
  ok(linhas.includes("ZT-0001-1") && linhas.includes("ZT-0003-3") && !linhas.includes("ZT-0002-2"), `modelo ZT100 traz máquinas e peças que servem nele (${linhas.join(",")})`);
  ok((await p.textContent("[data-teste=resumo-makita]"))!.includes("Itens do ZT100"), "título Itens do ZT100");
  await p.waitForFunction(() => !document.querySelector('[data-codigo="ZT100Z"] td:nth-child(3)')?.textContent?.includes("…"));
  const linhaMaq = (await p.textContent('[data-codigo="ZT100Z"]'))!;
  ok(linhaMaq.includes("960,50"), "preço = à vista 4% com impostos (960,50)");
  ok(linhaMaq.includes("Só a ferramenta") && linhaMaq.includes("a confirmar"), "máquina Z mostra conteúdo 'a confirmar'");
  ok(await p.locator('[data-codigo="ZT100Z"].div').count() === 0, "ZT100Z: Bling 3 = Makita 3, sem divergência");
  ok(await p.locator('[data-codigo="ZT-0001-1"].div').count() === 1, "ZT-0001-1: Bling 1 x Makita 2 = laranja");
  ok(await p.locator('[data-codigo="ZT-0003-3"].semmk').count() === 1, "ZT-0003-3 sem saldo Makita = vermelho leve");
  ok((await p.textContent('[data-codigo="ZT-0001-1"] .mk-apl'))!.includes("ZT100"), "peça mostra Serve em com o modelo");
  ok(await p.locator('[data-codigo="ZT-0001-1"] .mk-apl mark').textContent() === "ZT100", "modelo buscado destacado");
  if (prints) await p.screenshot({ path: `${prints}/makita-busca-modelo.png`, fullPage: true });

  // Detalhe de um item com divergência.
  await p.click('[data-codigo="ZT-0001-1"]');
  await p.waitForSelector("[data-teste=saldo-bling]");
  await p.waitForSelector("[data-teste=detalhe-makita] >> text=GAVETA 7");
  const det = (await p.textContent("[data-teste=detalhe-makita]"))!;
  ok(det.includes("GAVETA 7") && det.includes("C18G05A"), "detalhe mostra local no Bling e na Makita");
  ok(det.includes("Saldo diferente") && det.includes("2,5% de desconto"), "detalhe avisa saldo diferente e mostra o desconto da peça (2,5%)");
  ok(det.includes("ZT200") && det.includes("ZT300"), "detalhe lista todos os modelos em que serve");

  // Código sem traço no Bling.
  await p.fill("[data-teste=busca-makita]", "ZT-0002-2");
  await p.waitForSelector('[data-codigo="ZT-0002-2"]');
  await p.waitForSelector("[data-teste=saldo-bling]");
  ok((await p.textContent("[data-teste=saldo-bling]")) === "5", "acha no Bling cadastrado sem traço (ZT00022)");
  ok((await p.textContent("[data-teste=detalhe-makita]"))!.includes("Oficina"), "mostra saldo por depósito do Bling");

  // Máquina com tensão: no Bling o código tem espaço ("ZT200 220V").
  await p.fill("[data-teste=busca-makita]", "ZT200-220V");
  await p.waitForSelector('[data-codigo="ZT200-220V"]');
  await p.waitForSelector("[data-teste=saldo-bling]");
  ok((await p.textContent("[data-teste=saldo-bling]")) === "2", "acha no Bling a máquina cadastrada com espaço antes da tensão (ZT200 220V)");

  // Filtro Máquinas = configurações; promoção do acessório.
  await p.fill("[data-teste=busca-makita]", "ZT100");
  await p.click("[data-teste=fam-MAQ]");
  await p.waitForSelector("[data-teste=resumo-makita] >> text=Configurações do ZT100");
  ok(await p.waitForFunction(() => document.querySelectorAll("[data-teste=linha-makita]").length === 2).then(() => true, () => false), "Máquinas: 2 configurações do ZT100");
  await p.click("[data-teste=fam-tudo]");
  await p.fill("[data-teste=busca-makita]", "maleta");
  await p.waitForSelector('[data-codigo="ZT-ACE-1"]');
  ok((await p.textContent('[data-codigo="ZT-ACE-1"]'))!.replace(/\s/g, " ").includes("promo R$ 40,32"), "acessório em promoção mostra o preço promo");
  await p.fill("[data-teste=busca-makita]", "XYZNADA");
  await p.waitForSelector("[data-teste=nada-encontrado]");
  ok(true, "busca sem resultado avisa");

  // Várias peças de uma vez.
  await p.click("[data-teste=modo-lote]");
  await p.fill("[data-teste=lista-codigos]", "ZT-0001-1 2\nZT00022 1\nZT-0003-3\nNAOEXISTE 1\nZT100Z 4");
  await p.click("[data-teste=conferir-lista]");
  await p.waitForSelector("[data-teste=linha-lote]");
  const sits = await p.locator("[data-teste=linha-lote] .mk-sit").allTextContents();
  ok(sits.join("|") === "Saldo diferente|Tem|Sem estoque|Não encontrado|Falta 1", `situações da lista (${sits.join("|")})`);
  ok((await p.textContent("[data-teste=totais-lote]"))!.includes("3.984,56"), "total à vista da lista (2×52,80 + 10,56 + 26,40 + 4×960,50; peças com desconto flat)");
  if (prints) await p.screenshot({ path: `${prints}/makita-varias-pecas.png`, fullPage: true });

  // Troca a tabela de estoque: a antiga some.
  await p.click("text=Buscar um item");
  const fEst2 = arq("saldo2.xlsx", [["PRODUTO", "ALTERNATIVO", "DESCR", "LOCALIZACAO", "ARMAZEM", "SALDO"], ["ZT100Z", "", "PARAFUSADEIRA TESTE ZT100", "A01B", "56", 7]]);
  await p.setInputFiles("[data-teste=arquivo-estoque]", fEst2);
  await p.waitForSelector("[data-teste=confirmar-troca] >> text=Sai a de");
  await p.click("[data-teste=trocar-tabela]");
  await p.waitForSelector(".mk-ok-envio");
  const { count } = await admin.from("makita_estoque").select("*", { count: "exact", head: true });
  ok(count === 1, `estoque trocado inteiro: só a linha nova fica (${count})`);

  // Planilhas reais (opcional, local).
  if (process.env.MAKITA_REAIS) {
    const [e, m, pc] = process.env.MAKITA_REAIS.split(",");
    for (const [tipo, f] of [["estoque", e], ["maquinas", m], ["pecas", pc]] as const) {
      const t0 = Date.now();
      await p.setInputFiles(`[data-teste=arquivo-${tipo}]`, f);
      await p.waitForSelector("[data-teste=confirmar-troca]", { timeout: 60000 });
      await p.click("[data-teste=trocar-tabela]");
      await p.waitForSelector(`[data-teste=planilha-${tipo}] .mk-conf`, { state: "detached", timeout: 300000 });
      ok(true, `planilha real ${tipo} enviada em ${Math.round((Date.now() - t0) / 1000)} s: ${await p.textContent(".mk-ok-envio")}`);
    }
    for (const [busca, cod, preco] of [["DHP484", "DHP484Z", "1.017,28"], ["DA332DZ", "DA332DZ", "673,48"], ["DHP490", "DHP490Z", "625,77"]]) {
      await p.fill("[data-teste=busca-makita]", busca);
      await p.waitForSelector(`[data-teste=linha-makita][data-codigo="${cod}"]`);
      ok((await p.textContent(`[data-codigo="${cod}"]`))!.includes(preco), `real: ${cod} à vista 4% = R$ ${preco}`);
    }
    await p.fill("[data-teste=busca-makita]", "DHP490");
    await p.click("[data-teste=fam-PEC]");
    await p.waitForSelector("[data-teste=resumo-makita] >> text=Itens do DHP490");
    if (prints) await p.screenshot({ path: `${prints}/makita-real-dhp490-pecas.png`, fullPage: true });
    await p.click("[data-teste=fam-MAQ]");
    await p.waitForSelector("[data-teste=resumo-makita] >> text=Configurações do DHP490");
    if (prints) await p.screenshot({ path: `${prints}/makita-real-dhp490.png`, fullPage: true });
  }

  // Vendedor: consulta, mas não envia.
  const email = `vend.makita.${Date.now()}@exemplo.com`;
  await admin.auth.admin.createUser({ email, password: "Vend-12345", email_confirm: true, user_metadata: { nome: "Vendedor Makita" } });
  const p2 = await (await browser.newContext()).newPage();
  await p2.goto(B + "/login"); await p2.fill("#email", email); await p2.fill("#senha", "Vend-12345");
  await p2.click("button[type=submit]"); await p2.waitForURL(B + "/");
  await p2.goto(B + "/makita");
  ok(await p2.locator("[data-teste=busca-makita]").count() === 1, "vendedor consulta");
  ok(await p2.locator("[data-teste^=arquivo-]").count() === 0, "vendedor não tem botão de envio");
  const v = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  await v.auth.signInWithPassword({ email, password: "Vend-12345" });
  const r1 = await v.rpc("makita_novo_lote", { p_tipo: "estoque", p_arquivo: "x.xlsx", p_vigencia: "", p_linhas: 1 });
  const { data: loteAtivo } = await admin.from("makita_lotes").select("id").eq("tipo", "estoque").eq("situacao", "ativo").single();
  const r2 = await v.from("makita_estoque").insert({ lote_id: loteAtivo!.id, codigo: "HACK", chave: "HACK", saldo: 99 });
  const r3 = await v.rpc("makita_buscar", { p_q: process.env.MAKITA_REAIS ? "DHP490" : "ZT100" });
  ok(Boolean(r1.error) && Boolean(r2.error), "vendedor não cria envio nem grava linhas pelo banco");
  ok(!r3.error && (r3.data ?? []).length > 0, "vendedor busca pelo banco");
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const r4 = await anon.rpc("makita_buscar", { p_q: "ZT100" });
  const r5 = await anon.from("makita_itens").select("codigo").limit(1);
  ok(Boolean(r4.error) && (r5.error || (r5.data ?? []).length === 0), "sem login não lê nada");
} finally {
  await browser.close();
}
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
