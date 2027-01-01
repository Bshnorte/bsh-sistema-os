// Teste de tela da busca do Painel: a tela real no navegador, com dados FICTÍCIOS e sem banco.
//   npm i --no-save esbuild && node testes/painel-busca-tela/montar.mjs [pasta-prints]
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
const aqui = path.dirname(fileURLToPath(import.meta.url)), R = path.resolve(aqui, "../..");
const prints = process.argv[2];
const r = await esbuild.build({
  entryPoints: [path.join(aqui, "tela.tsx")], bundle: true, write: false, outdir: "/x", format: "iife", jsx: "automatic", nodePaths: [R + "/node_modules"],
  logLevel: "warning", define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^next\/(link|navigation)$|^\.\/(acoes|contatos-acoes|retiradas-acoes|Contatos)$|resumo\/ResumoOS$/ }, () => ({ path: path.join(aqui, "stub.cjs") }));
    b.onResolve({ filter: /^\.\/(Documentos|Periodo)$/ }, () => ({ path: path.join(aqui, "vazio.tsx") }));
    b.onResolve({ filter: /^@\// }, (a) => b.resolve("./" + a.path.slice(2), { resolveDir: R + "/src", kind: a.kind }));
  } }],
});
const js = r.outputFiles.find((f) => f.path.endsWith(".js")).text, css = r.outputFiles.find((f) => f.path.endsWith(".css")).text;
const geral = fs.readFileSync(path.join(R, "src/app/globals.css"), "utf8");
const pagina = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${geral}\n${css}</style></head><body><main id="raiz"></main><script src="/tela.js"></script></body></html>`;
const servidor = http.createServer((q, s) => { const ehJs = q.url === "/tela.js"; s.setHeader("content-type", ehJs ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8"); s.end(ehJs ? js : pagina); }).listen(0, "127.0.0.1");
await new Promise((ok) => servidor.once("listening", ok));
const B = `http://127.0.0.1:${servidor.address().port}/painel`;

let falhas = 0;
const ok = (c, t) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const { chromium } = createRequire(import.meta.url)("playwright");
const nav = await chromium.launch();
try {
  const p = await nav.newPage({ viewport: { width: 1536, height: 900 }, deviceScaleFactor: 2 });
  p.on("pageerror", (e) => ok(false, "erro na tela: " + e.message));
  const nums = () => p.locator("[data-teste=linha-os]").evaluateAll((l) => l.map((x) => x.dataset.os).join());
  const buscar = async (t) => { await p.fill("[data-teste=busca]", t); await p.waitForTimeout(400); return nums(); };
  const linha = (n) => p.locator(`[data-teste=linha-os][data-os="${n}"]`);
  const foto = async (nome) => { if (prints) await p.locator(".painel-novo").screenshot({ path: path.join(prints, nome + ".png") }); };
  await p.goto(B); await p.waitForSelector("[data-teste=linha-os]");
  ok((await linha("94959").locator("[data-teste=telefone]").innerText()) === "(92) 99123-0001", "telefone embaixo do nome");
  ok((await linha("94811").locator(".c-cli").innerText()).includes("Wellington Teste"), "OS sem cliente ligado mostra o nome do contato no Bling");
  let n = (await buscar("maxwel")).split(",");
  ok(n.slice(0, 3).sort().join() === "94959,94971,94980" && n[3] === "94702" && n[4] === "94655" && n.length === 5, "Maxwel: o igual primeiro, inclusive em serviço; Maxwell e Maxuel depois: " + n);
  ok(await p.locator("[data-teste=nome-parecido]").count() === 1 && await linha("94655").locator("[data-teste=nome-parecido]").count() === 1 && (await p.innerText("[data-teste=parecidas]")).startsWith("1 com nome só parecido"), "só o Maxuel sai marcado como parecido");
  await foto("busca-nome-parecido");
  ok((await buscar("(92) 99123-0002")) === "94702" && (await buscar("OS 94810")) === "94810" && (await buscar("uelinton")) === "94811", "telefone com pontuação, OS com prefixo e Uelinton = Wellington");
  await buscar("maxwel"); await p.waitForSelector("[data-teste=entregues]");
  ok((await nums()).endsWith(",91200"), "a já entregue vem sozinha, depois das abertas");
  await buscar(""); await p.click("[data-teste=abrir-sits]"); await p.click('[data-teste=situacoes] label[data-sit="serviço concluído"] input'); await p.keyboard.press("Escape");
  ok((await buscar("maxwel almeida")).startsWith("94959,") && (await p.innerText("[data-teste=resumo]")).startsWith("1 OS"), "a situação marcada vem primeiro, as outras OS da busca logo abaixo");
  const t = (await p.innerText("[data-teste=escondidas]")).replace(/\s+/g, " ");
  ok(t === "Mais 2 OS desta busca, fora dos filtros: serviço concluído", t);
  await foto("busca-filtro-escondendo");
  await p.click("[data-teste=ver-escondidas]"); await p.waitForTimeout(200);
  ok((await p.innerText("[data-teste=resumo]")).startsWith("3 OS") && (await p.inputValue("[data-teste=busca]")) === "maxwel almeida" && await p.locator("[data-teste=escondidas]").count() === 0, "Tirar os filtros tira os filtros e deixa a busca");
  await buscar("xyzxyz");
  await p.waitForTimeout(600); ok((await p.innerText("[data-teste=estado-entregues]")).startsWith("Nenhuma já entregue"), "nada achado: diz que procurou nas entregues também");
  await buscar(""); ok((await nums()).split(",").length === 7 && await p.locator("[data-teste=aviso-busca]").count() === 0, "sem busca, a lista inteira e nenhum aviso");
  for (const w of [1280, 390]) { await p.setViewportSize({ width: w, height: 844 }); await buscar("maxwel"); ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `sem rolagem lateral em ${w} px`); }
  await p.setViewportSize({ width: 1536, height: 900 });
  await p.goto("about:blank"); await p.goto(B + "#vendedor"); await p.waitForSelector("[data-teste=linha-os]");
  ok((await nums()).split(",").length === 7, "o vendedor também abre sem filtro"); await p.click("[data-teste=minhas]");
  ok((await buscar("maxwell teste")) === "94702" && (await p.innerText("[data-teste=escondidas]")).includes("fora dos filtros: Minhas"), "vendedor em Minhas: a OS do colega aparece separada");
  await p.click("[data-teste=ver-escondidas]"); await p.waitForTimeout(200);
  ok((await nums()) === "94702", "e mostra com um clique");
} finally { await nav.close(); servidor.close(); }
console.log(falhas ? `${falhas} FALHA(S)` : "Tudo certo");
process.exit(falhas ? 1 : 0);
