// Deixa um teste importar src/lib direto no Node, sem subir o Next: resolve "@/", ignora "server-only" e traduz o TypeScript.
// Uso: node --env-file=.env.local --import ./testes/servidor-no-node.mjs testes/arquivo.mts
import { registerHooks } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const raiz = new URL("../src/", import.meta.url);
const achar = (u) => {
  const p = fileURLToPath(u);
  for (const s of ["", ".ts", ".tsx", "/index.ts"]) if (existsSync(p + s) && statSync(p + s).isFile()) return pathToFileURL(p + s).href;
  return null;
};
registerHooks({
  resolve(e, c, proximo) {
    if (e === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    if (e.startsWith("@/")) return { url: achar(new URL(e.slice(2), raiz)), shortCircuit: true };
    if (e.startsWith(".") && c.parentURL?.startsWith(raiz.href)) { const u = achar(new URL(e, c.parentURL)); if (u) return { url: u, shortCircuit: true }; }
    try { return proximo(e, c); } catch (x) { if (/^next\//.test(e)) return proximo(`${e}.js`, c); throw x; }
  },
  load(u, c, proximo) {
    if (!/\.tsx?$/.test(u)) return u.endsWith(".json") ? proximo(u, { ...c, importAttributes: { type: "json" } }) : proximo(u, c);
    const r = ts.transpileModule(readFileSync(fileURLToPath(u), "utf8"), { fileName: fileURLToPath(u), compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023, jsx: ts.JsxEmit.ReactJSX } });
    return { format: "module", source: r.outputText, shortCircuit: true };
  },
});
