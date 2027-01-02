// Robô do estoque (gestor, 01/01/2027): faz no Bling só o que a API não faz, "Lançar estoque" e "Estornar
// estoque" de uma OS, quando o BSH Flow pede. Roda num computador da loja, com a janela do Bling à vista.
// Não guarda nem digita senha: uma pessoa entra no Bling na janela dele. Não decide nada e nunca repete sozinho.
//
// Uso: node robo.mjs            (liga)
//      node robo.mjs --chave    (cria a chave deste computador e mostra o SQL para liberar)
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { abrirLista, acharOs, marcador, mexer, SemLogin } from "./tela.mjs";

const VERSAO = "1", LOCAL = /^http:\/\/127\.0\.0\.1:\d+$/;
const pasta = process.env.ROBO_PASTA || join(homedir(), "robo-estoque-bsh"), arqChave = join(pasta, "chave.txt");
// O endereço do Bling só muda para o simulado, e só no próprio computador.
const BLING = LOCAL.test(process.env.ROBO_BLING_SIMULADO ?? "") ? process.env.ROBO_BLING_SIMULADO : "https://www.bling.com.br";
const SISTEMA = LOCAL.test(process.env.ROBO_SISTEMA ?? "") || /^https:\/\/[\w-]+\.vercel\.app$/.test(process.env.ROBO_SISTEMA ?? "") ? process.env.ROBO_SISTEMA : "https://bsh-sistema-os.vercel.app";
mkdirSync(pasta, { recursive: true, mode: 0o700 });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const anotar = (t) => { const l = `${new Date().toLocaleString("pt-BR", { timeZone: "America/Manaus" })} ${t}`; console.log(l); try { appendFileSync(join(pasta, "registro.txt"), l + "\n"); } catch { /* disco cheio não para o robô */ } };

if (process.argv.includes("--chave")) {
  if (existsSync(arqChave)) console.log("Este computador já tem chave. Para trocar, apague o arquivo", arqChave);
  else writeFileSync(arqChave, randomBytes(32).toString("hex"), { mode: 0o600 });
  const resumo = createHash("sha256").update(readFileSync(arqChave, "utf8").trim()).digest("hex");
  console.log("\nCole no SQL Editor do Supabase (isto é só o resumo, não é a chave):\n");
  console.log(`update public.robo_estoque set chave_hash = '${resumo}', estado = 'nunca', visto_em = null where id = 1;\n`);
  process.exit(0);
}
if (!existsSync(arqChave)) { console.log("Falta a chave deste computador. Rode primeiro: node robo.mjs --chave"); process.exit(1); }
const chave = readFileSync(arqChave, "utf8").trim();

async function falar(corpo) {
  const r = await fetch(`${SISTEMA}/api/robo-estoque`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${chave}` }, body: JSON.stringify(corpo), redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw Object.assign(new Error(`o sistema respondeu ${r.status}`), { status: r.status });
  return r.json();
}
/** O resultado não pode se perder por uma queda curta da internet. Depois disso, o sistema trata como dúvida. */
async function contar(id, r) {
  for (let i = 0; i < 20; i++) { try { return (await falar({ acao: "resultado", id, ...r })).estado; } catch { await espera(6000); } }
  anotar(`não consegui contar o resultado do pedido ${id}`);
  return null;
}

const { chromium } = await import("playwright");
const navegador = await chromium.launchPersistentContext(join(pasta, "navegador"), {
  headless: process.env.ROBO_ESCONDIDO === "1", viewport: null, locale: "pt-BR", ...(process.env.ROBO_ESCONDIDO === "1" ? {} : { channel: "chrome" }),
});
const page = navegador.pages()[0] ?? (await navegador.newPage());
page.setDefaultTimeout(20_000);
let parar = false;
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { parar = true; });
navegador.on("close", () => process.exit(0));

let estado = "erro", detalhe = "", olhadoEm = 0;
/** A cada 5 minutos, ou sem login, confere se a lista de OS abre. Sem login, não recarrega: alguém pode estar digitando. */
async function conferirLogin() {
  if (estado === "sem_login") { if (!(await page.locator("#pesquisa-mini").isVisible().catch(() => false)) && (await page.locator('input[type="password"]').first().isVisible().catch(() => false))) return; }
  else if (estado === "pronto" && Date.now() - olhadoEm < 300_000) return;
  olhadoEm = Date.now();
  try { await abrirLista(page, BLING); if (estado !== "pronto") anotar("pronto, com o Bling aberto"); estado = "pronto"; detalhe = ""; }
  catch (e) { const novo = e instanceof SemLogin ? "sem_login" : "erro"; if (novo !== estado) anotar(novo === "sem_login" ? "entre no Bling nesta janela" : e.message); estado = novo; detalhe = e.message; }
}

async function fazer(t) {
  anotar(`OS ${t.numero}: ${t.acao}`);
  let clicou = false, recado = "", marca = null;
  try {
    const linha = await acharOs(page, BLING, t.os, t.numero);
    marca = await marcador(page, linha);
    if (t.acao !== "ver") {
      // Já está como se pediu, ou não deu para ver: não clica.
      if (marca !== (t.acao === "estornar")) return await contar(t.id, { clicou, marcador: marca, recado: marca == null ? "O robô não conseguiu ver se o estoque da OS está lançado." : "" });
      const { pode, motivo } = await falar({ acao: "clicar", id: t.id });
      if (!pode) { anotar(`não cliquei: ${motivo}`); return null; }
      marca = null;
      recado = await mexer(page, linha, t, () => { clicou = true; });
    }
  } catch (e) { recado = `O robô parou: ${e.message.split("\n")[0]}.`; if (e instanceof SemLogin) estado = "sem_login"; else olhadoEm = 0; }
  // Depois do clique, o que vale é olhar de novo, com a lista aberta do zero.
  if (t.acao !== "ver" && (clicou || marca == null)) for (let i = 0; i < 3 && marca == null; i++) { try { marca = await marcador(page, await acharOs(page, BLING, t.os, t.numero)); } catch { await espera(4000); } }
  return contar(t.id, { clicou, marcador: marca, recado });
}

anotar(`ligado, falando com ${SISTEMA}`);
while (!parar) {
  let pausa = 10;
  try {
    await conferirLogin();
    const r = await falar({ acao: "pegar", estado, detalhe, versao: VERSAO });
    pausa = process.env.ROBO_ESCONDIDO === "1" ? 1 : Math.min(120, Math.max(5, Number(r.ritmo) || 10));
    if (r.tarefa) { anotar(`OS ${r.tarefa.numero}: ${(await fazer(r.tarefa)) ?? "sem mudança"}`); pausa = 1; }
  } catch (e) { anotar(e.status === 403 ? "o sistema não reconhece a chave deste computador" : `sem contato com o sistema: ${e.message}`); pausa = e.status === 403 ? 60 : 15; }
  for (let i = 0; i < pausa && !parar; i++) await espera(1000);
}
await navegador.close();
