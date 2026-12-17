// Teste de tela da Gerência: monta a página real com dados FICTÍCIOS e tira prints.
//   npm i --no-save esbuild && node testes/gerencia-tela/montar.mjs [pasta-prints]
import * as esbuild from "esbuild";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
const aqui = path.dirname(fileURLToPath(import.meta.url));
const R = path.resolve(aqui, "../..");
const saida = path.join(aqui, "saida");
const prints = process.argv[2] || saida;
fs.mkdirSync(saida, { recursive: true });
await esbuild.build({
  entryPoints: [path.join(aqui, "tela.tsx")], bundle: true, outfile: path.join(saida, "tela.cjs"), platform: "node", format: "cjs", jsx: "automatic",
  nodePaths: [R + "/node_modules"], logLevel: "warning", external: ["react", "react-dom"],
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^next\/link$|^@\/lib\/usuario$|^\.\/acoes$|resumo\/ResumoOS$/ }, () => ({ path: path.join(aqui, "stub.cjs") }));
    b.onResolve({ filter: /^\.\/dados$/ }, () => ({ path: path.join(aqui, "dados-stub.ts") }));
    b.onResolve({ filter: /^@\// }, (a) => b.resolve("./" + a.path.slice(2), { resolveDir: R + "/src", kind: a.kind }));
  } }],
});
const require = createRequire(path.join(R, "package.json"));
const { html } = require(path.join(saida, "tela.cjs"));
const css = fs.readFileSync(path.join(R, "src/app/globals.css"), "utf8");
const { chromium } = require("playwright");
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
for (const [nome, params] of [["gerencia-fora-do-mapa", {}], ["gerencia-estacao-pronta", { est: "pronta" }], ["gerencia-passivo", { ver: "passivo" }]]) {
  const corpo = await html(params);
  await p.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><header class="topo"><b>Sistema de OS (teste, dados fictícios)</b></header><main>${corpo}</main></body></html>`);
  await p.screenshot({ path: path.join(prints, `${nome}.png`), fullPage: true });
  console.log("print: " + path.join(prints, `${nome}.png`));
}
await b.close();
