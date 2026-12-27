// Monta a Chavinha de verdade numa página solta, com um banco FALSO no navegador (stub.cjs).
//   npm i --no-save esbuild && node testes/chavinha-tela/montar.mjs
//   (cd testes/chavinha-tela/saida && python3 -m http.server 8766) &
//   node testes/chavinha-tela/teste.cjs [pasta-prints]
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
const aqui = path.dirname(fileURLToPath(import.meta.url));
const R = path.resolve(aqui, "../..");
const stub = path.join(aqui, "stub.cjs");
const saida = path.join(aqui, "saida");
await esbuild.build({
  entryPoints: [path.join(aqui, "tela.tsx")], bundle: true, outfile: path.join(saida, "app.js"), format: "iife", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"development"' }, nodePaths: [R + "/node_modules"], logLevel: "warning",
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^next\/(navigation|link)$|supabase\/navegador$|resumo\/ResumoOS$|chavinha\/acoes$|lib\/(reservas|entradas)-acoes$|compra\/AprovarCompra$/ }, () => ({ path: stub }));
    b.onResolve({ filter: /^@\// }, (a) => b.resolve("./" + a.path.slice(2), { resolveDir: R + "/src", kind: a.kind }));
  } }],
});
fs.writeFileSync(path.join(saida, "index.html"), '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="globals.css"></head><body><header class="topo"><b>Sistema de OS (teste da Chavinha)</b></header><main><h1>Tela qualquer</h1><p>Conteúdo da tela.</p><button id="botao-da-tela">Botão da tela</button></main><div id="r"></div><script src="app.js"></script></body></html>');
fs.copyFileSync(path.join(R, "src/app/globals.css"), path.join(saida, "globals.css"));
fs.copyFileSync(path.join(R, "public/chavinha.png"), path.join(saida, "chavinha.png"));
console.log("Tela de teste montada em " + saida);
