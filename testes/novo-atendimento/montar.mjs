import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
const aqui = path.dirname(fileURLToPath(import.meta.url));
const R = path.resolve(aqui, "../..");
const stub = path.join(aqui, "stub.cjs");
const saida = path.join(aqui, "saida");
await esbuild.build({
  entryPoints: [path.join(aqui, "tela.tsx")], bundle: true, outfile: path.join(saida, "app.js"), format: "iife", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"development"' }, nodePaths: [R + "/node_modules"], logLevel: "warning",
  loader: { ".css": "empty" },
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^(node:.*|next\/(navigation|link|headers|cache)|server-only)$|\/lib\/(bling|supabase\/servidor)$|\/acoes$|acoes-perfil$|supabase\/navegador$/ }, () => ({ path: stub }));
    b.onResolve({ filter: /^@\// }, (a) => b.resolve("./" + a.path.slice(2), { resolveDir: R + "/src", kind: a.kind }));
  } }],
});
import fs from "node:fs";
fs.writeFileSync(path.join(saida, "index.html"), '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="globals.css"></head><body><div id="r"></div><script src="app.js"></script></body></html>');
fs.copyFileSync(path.join(R, "src/app/globals.css"), path.join(saida, "globals.css"));
console.log("Tela de teste montada em " + saida);
