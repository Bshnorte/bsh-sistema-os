// Teste da retirada: a tela e as ações reais, com OS FICTÍCIAS, sem banco, sem Bling e com o PrintNode simulado (nada é impresso).
//   npm i --no-save esbuild && node testes/painel-retirada-tela/montar.mjs [pasta-prints]
import * as esbuild from "esbuild";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
const aqui = path.dirname(fileURLToPath(import.meta.url)), R = path.resolve(aqui, "../.."), exigir = createRequire(import.meta.url), prints = process.argv[2], PORTA_PN = 4017, PN = `http://127.0.0.1:${PORTA_PN}`;
const alias = (b) => b.onResolve({ filter: /^@\// }, (a) => b.resolve("./" + a.path.slice(2), { resolveDir: R + "/src", kind: a.kind }));
const comum = { bundle: true, write: false, logLevel: "warning", jsx: "automatic", nodePaths: [R + "/node_modules"] };
const [tela, acoes] = await Promise.all([
  esbuild.build({ ...comum, entryPoints: [path.join(aqui, "tela.tsx")], outdir: "/x", format: "esm", define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "tela", setup(b) {
    b.onResolve({ filter: /retiradas-acoes$/ }, () => ({ path: path.join(aqui, "remoto.ts") }));
    b.onResolve({ filter: /^next\/(link|navigation)$|^\.\/(acoes|contatos-acoes)$|resumo\/ResumoOS$/ }, () => ({ path: path.join(aqui, "../painel-busca-tela/stub.cjs") }));
    b.onResolve({ filter: /^\.\/(Documentos|Periodo)$/ }, () => ({ path: path.join(aqui, "../painel-busca-tela/vazio.tsx") }));
    alias(b);
  } }] }),
  esbuild.build({ ...comum, entryPoints: [path.join(aqui, "acoes.ts")], outfile: "/x.cjs", platform: "node", format: "cjs", plugins: [{ name: "servidor", setup(b) {
    b.onResolve({ filter: /^server-only$/ }, () => ({ path: path.join(aqui, "../painel-busca-tela/vazio.tsx") }));
    b.onResolve({ filter: /supabase\/admin$|lib\/usuario$|lib\/bling-situacoes$|^next\/server$|^\.\/dados$|fechamento\/dados$/ }, (a) => (a.importer.includes("painel-retirada-tela") ? undefined : { path: path.join(aqui, "servidor.ts") }));
    alias(b);
  } }] }),
]);
const js = tela.outputFiles.find((f) => f.path.endsWith(".js")).text, css = tela.outputFiles.find((f) => f.path.endsWith(".css")).text, geral = fs.readFileSync(path.join(R, "src/app/globals.css"), "utf8");
const arq = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "retirada-")), "acoes.cjs"); fs.writeFileSync(arq, acoes.outputFiles[0].text);
Object.assign(process.env, { PRINTNODE_API_KEY: "chave-de-teste", PRINTNODE_URL: PN });
const A = exigir(arq), E = A.estado, hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
const dados = async () => { const s = await A.saldosDasProntas(E.lista, { valor_dia: 2, a_partir_do_dia: 8 }, hoje); return { hoje, lista: E.lista.map((o) => (o.retirar ? { ...o, retirar: { ...o.retirar, saldo: s.get(o.bling_id) } } : o)), retiradas: await A.carregarRetiradas(E.lista.map((o) => o.bling_id)) }; };
let fora = false;
const servidor = http.createServer(async (q, s) => {
  const [tipo, corpo] = q.url === "/tela.js" ? ["text/javascript", js] : q.url === "/dados" ? ["application/json", JSON.stringify(await dados())] : q.url.startsWith("/acao/")
    ? await (async () => { let t = ""; for await (const c of q) t += c; if (fora) return ["text/plain", null]; return ["application/json", JSON.stringify(await A[q.url.slice(6)](...JSON.parse(t)))]; })()
    : ["text/html", `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${geral}\n${css}</style></head><body><main id="raiz"></main><script type="module" src="/tela.js"></script></body></html>`];
  s.statusCode = corpo == null ? 500 : 200; s.setHeader("content-type", `${tipo}; charset=utf-8`); s.end(corpo ?? "");
}).listen(0, "127.0.0.1");
await new Promise((ok) => servidor.once("listening", ok));
const pn = spawn(process.execPath, [path.join(aqui, "../printnode-simulado.mjs"), String(PORTA_PN)], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((ok) => pn.stdout.once("data", ok));
const controle = (x) => fetch(`${PN}/_controle?${x}`), trabalhos = async () => (await (await fetch(`${PN}/_trabalhos`)).json()).map((t) => ({ ...t, texto: t.texto.replace(/\x1d!.|\x1bE.|\x1ba.|\x1bt.|\x1b@|\x1d\xf9(\x20\x01|\x1f1)/gs, "") }));

let falhas = 0;
const ok = (c, t) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };
const nav = await exigir("playwright").chromium.launch();
try {
  const p = await nav.newPage({ viewport: { width: 1536, height: 900 }, deviceScaleFactor: prints ? 2 : 1 });
  p.on("pageerror", (e) => ok(false, "erro na tela: " + e.message));
  const B = `http://127.0.0.1:${servidor.address().port}/painel`, t = (n) => `[data-teste=${n}]`, linha = (n) => p.locator(`${t("linha-os")}[data-os="${n}"]`);
  const abrir = async (h = "") => { await p.goto("about:blank"); await p.goto(B + h); await p.waitForSelector(t("linha-os")); };
  const papel = (n, e) => linha(n).locator(`${t("papel-retirada")}[data-estado=${e}]`).waitFor({ timeout: 8000 });
  const foto = async (nome) => { if (prints) { await p.mouse.move(0, 0); await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: path.join(prints, nome + ".png") }); } };
  await abrir("#sem-sql"); ok(await p.locator(t("retirar")).count() === 0, "sem o SQL, a tela abre sem o botão");
  await abrir();
  ok((await p.locator(t("retirar")).count()) === 5 && await linha("94971").locator(t("retirar")).count() === 0 && await linha("94702").locator(t("retirar")).count() === 0, "Retirar só em Serviço concluído e Remontado sem conserto");

  // Uma máquina, com clique duplo.
  await linha("94656").locator(t("retirar")).dblclick(); await papel("94656", "impressa");
  let j = await trabalhos();
  ok(j.length === 1 && j[0].printerId === 76071879 && j[0].texto.includes("OS 94656") && j[0].texto.includes("R$ 131,00") && j[0].texto.includes("Atendente: Neto"), "um clique registra e imprime um papel, na MP-4200");
  ok(E.relidas.join() === "7" && E.tabelas.retiradas.length === 1 && E.tabelas.retiradas[0].lote === null, "releu a OS no Bling e gravou um pedido só");

  // Várias do mesmo cliente.
  await linha("94959").locator(t("marcar-retirada")).check();
  ok(await linha("94655").locator(t("marcar-retirada")).isDisabled(), "não junta máquina de outro cliente");
  await linha("94980").locator(t("marcar-retirada")).check(); await linha("94990").locator(t("marcar-retirada")).check();
  const b = (await p.innerText(t("barra-retirada"))).replace(/\s+/g, " ");
  ok(b.includes("3 máquinas · R$ 215,00 em aberto e 1 valor a conferir") && b.includes("Retirar 3 máquinas"), b);
  await foto("retirada-varias");
  await p.click(t("retirar-lote")); for (const n of ["94959", "94980", "94990"]) await papel(n, "impressa");
  j = await trabalhos();
  ok(j.length === 4 && j.slice(1).map((x) => /OS (\d+)/.exec(x.texto)[1]).join() === "94959,94980,94990" && j[3].texto.includes("CONFERIR VALOR") && j[2].texto.includes("R$ 84,00") && /Servico +R\$ 100,00\nPecas +R\$ 50,00\nDesconto +- R\$ 19,00\n-+\nTOTAL EM ABERTO\nR\$ 131,00/.test(j[1].texto) && !/Servico/.test(j[3].texto), "um papel por máquina, na ordem, com o saldo de cada uma");
  const lotes = new Set(E.tabelas.retiradas.slice(1).map((r) => r.lote)); ok(lotes.size === 1 && !lotes.has(null) && await p.locator(t("barra-retirada")).count() === 0, "mesmo lote nas três; a barra some");
  await foto("retirada-em-andamento");

  // Reimprimir, inclusive com a térmica fora.
  await controle("pc=disconnected"); await linha("94959").locator(t("reimprimir")).click(); await papel("94959", "sem_conexao");
  ok((await trabalhos()).length === 4, "térmica sem conexão: aparece na linha e nada é enviado");
  await foto("retirada-papel-nao-saiu");
  await controle("pc=connected"); await linha("94959").locator(t("reimprimir")).click(); await papel("94959", "impressa");
  j = await trabalhos(); const quando = (x) => /Atendente: .*\n.*/.exec(x)[0];
  ok(j.length === 5 && j[4].texto === j[1].texto && quando(j[4].texto) === quando(j[1].texto) && (await linha("94959").locator(t("papel-retirada")).innerText()) === "Papel impresso (2 vezes)" && E.tabelas.retiradas.length === 4, "reimpressão: mesma hora e atendente, sem pedido novo");
  await controle("fim=error"); await linha("94655").locator(t("retirar")).click(); await papel("94655", "falhou"); await controle("fim=done");
  ok((await trabalhos()).at(-1).texto.includes("SEM SALDO EM ABERTO"), "tudo pago: SEM SALDO EM ABERTO; a falha do PrintNode aparece");

  // Cancelar.
  await linha("94656").locator(t("cancelar-retirada")).click(); if (prints) await p.screenshot({ path: path.join(prints, "retirada-cancelar.png") });
  await p.locator(t("motivo-cancelar")).first().click(); await linha("94656").locator(t("retirar")).waitFor();
  const c = E.tabelas.retiradas[0]; ok(c.cancelada_motivo === "Pedi por engano" && c.cancelada_por === "u1" && E.lista[6].situacao === "serviço concluído", "cancelar guarda o motivo e a OS não muda");
  await abrir(); ok(await p.locator(t("em-retirada")).count() === 4 && await linha("94656").locator(t("retirar")).count() === 1, "ao abrir de novo, tudo continua como estava");
  for (const w of [1280, 390]) { await p.setViewportSize({ width: w, height: 844 }); ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `sem rolagem lateral em ${w} px`); }
  if (prints) { await linha("94959").scrollIntoViewIfNeeded(); await p.screenshot({ path: path.join(prints, "retirada-celular.png") }); }
  await p.setViewportSize({ width: 1536, height: 900 });

  // Direto no servidor: o que a tela não deixaria.
  const n0 = (await trabalhos()).length, dois = await Promise.all([A.pedirRetirada([7]), A.pedirRetirada([7])]);
  ok(dois.filter((x) => x.ok).length === 1 && dois.find((x) => !x.ok).erro.includes("já está em retirada, pedida por Neto") && (await trabalhos()).length === n0 + 1, "dois pedidos ao mesmo tempo: um vale, um papel");
  await A.cancelarRetirada(dois.find((x) => x.ok).retiradas[0].id, "teste");
  ok(!(await A.pedirRetirada([2])).ok && !(await A.pedirRetirada([99])).ok && !(await A.pedirRetirada([])).ok, "servidor recusa OS em conserto, desconhecida ou nenhuma");
  await A.cancelarRetirada(E.tabelas.retiradas.find((r) => r.bling_id === 6).id, "teste");
  ok((await A.pedirRetirada([6, 7])).erro?.includes("mesmo cliente") && !(await A.cancelarRetirada(dois.find((x) => x.ok).retiradas[0].id, " ")).ok, "servidor recusa clientes diferentes e cancelar sem motivo");
  E.blingFora = true; const semBling = await A.pedirRetirada([7]); E.blingFora = false;
  ok(semBling.ok && semBling.retiradas[0].saldo === null && (await trabalhos()).at(-1).texto.includes("CONFERIR VALOR"), "Bling fora do ar: sai com CONFERIR VALOR");
  // Sem a data certa da conclusão: o resto sai no papel e só a armazenagem fica a conferir, também na reimpressão.
  await A.cancelarRetirada(semBling.retiradas[0].id, "teste"); Object.assign(E.lista[6], { dias: 40, estimado: true });
  const parte = (await A.pedirRetirada([7])).retiradas[0], gravada = E.tabelas.retiradas.at(-1);
  ok(parte.saldo === null && parte.parcial === 131 && gravada.conferir && /Taxa de armazenagem +CONFERIR\n-+\nTOTAL SEM A TAXA DE ARMAZENAGEM\nR\$ 131,00/.test((await trabalhos()).at(-1).texto), "sem a data certa: só a armazenagem a conferir");
  await abrir(); ok((await linha("94656").locator(t("saldo-retirada")).innerText()) === "R$ 131,00 e armazenagem a conferir", "a linha da OS diz o mesmo");

  // Régua: 10 minutos no Painel (a hora do pedido é recuada no banco simulado), 2 horas de loja aberta na Chavinha.
  const R = E.tabelas.retiradas, ativasT = () => R.filter((r) => !r.cancelada_em); for (const r of ativasT()) await A.cancelarRetirada(r.id, "teste");
  const min = (n) => new Date(Date.now() - n * 60000).toISOString(), nova = async (ids) => { const x = await A.pedirRetirada(ids); return R.filter((r) => ids.includes(r.bling_id) && !r.cancelada_em && x.ok); };
  await nova([7]); await abrir();
  ok((await p.innerText(t("pendentes-retirada"))) === "1 em retirada" && await p.locator(".pn-pulsa").count() === 0 && (await linha("94656").locator(".pn-rt > strong").innerText()).startsWith("Em retirada há 0 min"), "até 10 minutos: indicação normal");
  const lote = await nova([1, 3]); for (const r of lote) r.pedida_em = min(72);
  await abrir(); await p.fill(t("busca") + " input, input" + t("busca"), "94702").catch(() => p.locator("input[type=search]").first().fill("94702")); await linha("94656").waitFor({ state: "detached" });
  ok((await p.innerText(t("pendentes-retirada"))) === "2 retiradas sem encerrar" && await p.locator(t("pendentes-retirada") + ".pn-pulsa").count() === 1, "mais de 10 minutos: contador vermelho, mesmo buscando outro cliente");
  await p.click(t("pendentes-retirada")); const pend = await p.locator(t("pendente")).allInnerTexts();
  ok(pend.length === 3 && /há 1 h 1[12] min/.test(pend[0]) && pend[2].includes("OS 94656"), "o clique mostra quais, a mais antiga primeiro");
  if (prints) await p.screenshot({ path: path.join(prints, "retirada-pendentes.png") });
  await p.locator(`${t("pendente")}[data-os="94656"] ${t("cancelar-retirada")}`).click(); await p.locator(t("motivo-cancelar")).first().click(); await p.locator(t("pendente")).nth(1).waitFor();
  ok(await p.locator(t("pendente")).count() === 2, "cancelar dali mesmo");
  await p.emulateMedia({ reducedMotion: "reduce" }); ok(await p.evaluate(() => getComputedStyle(document.querySelector(".pn-gb.pn-pulsa")).animationName) === "none", "movimento reduzido: vermelho sem pulsar"); await p.emulateMedia({ reducedMotion: null });
  await abrir(); if (prints) await p.screenshot({ path: path.join(prints, "retirada-atrasada.png") });
  const papeis = E.tabelas.retirada_papeis.length; for (const x of E.tabelas.retirada_papeis) x.pedido_em = min(5); await A.reimprimirRetirada(lote[0].id); await abrir(); ok(E.tabelas.retirada_papeis.length === papeis + 1 && (await p.locator(t("retirada-atrasada")).count()) === 2, "reimprimir não zera o tempo");

  // Sábado 02/01/2027, pedida às 9h. 1º de janeiro é feriado.
  const as = (h) => Date.parse(`${h}:00-04:00`), AV = E.tabelas.avisos; for (const r of lote) r.pedida_em = new Date(as("2027-01-02T09:00")).toISOString();
  ok(await A.rodadaDasRetiradas(as("2027-01-02T10:55")) === 0 && AV.length === 0, "antes de 2 horas, nada na Chavinha");
  E.semChavinha = true; ok(await A.rodadaDasRetiradas(as("2027-01-02T11:01")) === 0 && lote.every((r) => !r.urgencia_em), "Chavinha fora: nada marcado, tenta de novo depois"); E.semChavinha = false;
  const n = await Promise.all([A.rodadaDasRetiradas(as("2027-01-02T11:05")), A.rodadaDasRetiradas(as("2027-01-02T11:05"))]);
  ok(n[0] + n[1] === 1 && AV.map((a) => a.p_para).sort().join() === "g1,u1" && AV.every((a) => a.p_nivel === "urgente" && a.p_texto.includes("OS 94959") && a.p_texto.includes("OS 94980")), "2 horas: um aviso do lote para quem pediu e um para o gestor, mesmo com duas rodadas juntas");
  console.log("      " + AV[0]?.p_texto);
  ok(await A.rodadaDasRetiradas(as("2027-01-02T11:10")) === 0 && AV.length === 2, "não repete a cada conferência");
  await A.cancelarRetirada(lote[0].id, "teste"); await A.rodadaDasRetiradas(as("2027-01-02T11:12")); ok(AV.every((a) => !a.resolvido), "sobrou máquina do lote: o aviso continua");
  E.tabelas.os_bling.push({ bling_id: lote[1].bling_id, situacao_id: 641 }); await A.rodadaDasRetiradas(as("2027-01-02T11:15"));
  ok(AV.every((a) => a.resolvido) && lote.every((r) => r.urgencia_avisos === null), "a outra foi finalizada no Bling: o aviso se encerra");
  ok((await A.retiradasValendo()).every((r) => r.bling_id !== lote[1].bling_id || r.saiu), "a tela aberta fica sabendo que foi finalizada");
  const tarde = (await nova([7]))[0]; tarde.pedida_em = new Date(as("2026-12-31T16:30")).toISOString();
  ok(await A.rodadaDasRetiradas(as("2027-01-02T09:00")) === 0 && await A.rodadaDasRetiradas(as("2027-01-02T09:31")) === 1, "pedida no fim do dia: as 2 horas só contam com a loja aberta, fora o feriado");
  E.tabelas.os_bling.splice(1);

  E.usuario.perfil = "pcp"; ok(await A.pedirRetirada([6]).then(() => false, () => true), "PCP não pede retirada"); E.usuario.perfil = "vendedor";
  await abrir(); fora = true; await linha("94655").locator(t("retirar")).click();
  await p.waitForSelector(t("aviso-contato")); ok((await p.innerText(t("aviso-contato"))).startsWith("Sem conexão") && await linha("94655").locator(t("retirar")).isEnabled(), "sem conexão: avisa e não finge que deu certo");
} catch (e) { ok(false, e.stack); } finally { await nav.close(); servidor.close(); servidor.closeAllConnections(); pn.kill(); fs.rmSync(path.dirname(arq), { recursive: true }); }
console.log(falhas ? `${falhas} FALHA(S)` : "Tudo certo");
process.exit(falhas ? 1 : 0);
