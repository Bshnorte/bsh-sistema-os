/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Teste de telas (Playwright) contra o sistema rodando localmente.
// Pré-requisitos: banco local vazio + conta gestor marcus.teste@exemplo.com / Gestor-12345.
// Uso: node testes/telas.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
(async () => {
  const browser = await chromium.launch();
  const ok = (c, t) => console.log((c ? 'OK    ' : 'FALHA ') + t);
  // Sem login
  let ctx = await browser.newContext({ viewport: { width: 1100, height: 750 }, deviceScaleFactor: 2 });
  let p = await ctx.newPage();
  await p.goto(B + '/usuarios'); ok(p.url().endsWith('/login'), 'sem login /usuarios vai para /login');
  await p.screenshot({ path: shots + '/1-login.png' });
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'errada123');
  await p.click('button[type=submit]'); await p.waitForSelector('.mensagem.erro');
  ok(true, 'senha errada mostra erro');
  await p.fill('#senha', 'Gestor-12345'); await p.click('button[type=submit]');
  await p.waitForURL(B + '/'); ok(await p.isVisible('text=Gestor'), 'gestor entra e vê o início');
  await p.screenshot({ path: shots + '/2-inicio-gestor.png' });
  await p.click('nav >> text=Usuários'); await p.waitForURL(/usuarios/);
  await p.fill('#nome', 'Vendedor Teste'); await p.fill('#email-novo', 'vendedor.teste@exemplo.com');
  await p.fill('#senha-nova', 'Vend-12345'); await p.click('button:has-text("Criar acesso")');
  await p.waitForSelector('.mensagem.ok'); ok(await p.isVisible('td:has-text("Vendedor Teste")'), 'gestor cria vendedor e ele aparece na lista');
  ok(await p.isVisible('[data-teste=acesso-criado] >> text=Vend-12345') && await p.isVisible('[data-teste=acesso-criado] >> text=vendedor.teste@exemplo.com'),
    'depois de criar, a tela mostra e-mail e senha provisória para passar ao vendedor');
  await p.fill('#nome', 'Repetido Teste'); await p.fill('#email-novo', 'vendedor.teste@exemplo.com');
  await p.click('button:has-text("Criar acesso")'); await p.waitForSelector('.mensagem.erro');
  ok(await p.isVisible('text=Esse e-mail já tem acesso') && (await p.inputValue('#nome')) === 'Repetido Teste' && (await p.inputValue('#senha-nova')).length >= 8,
    'e-mail repetido explica o que fazer e não apaga o que foi digitado');
  await p.screenshot({ path: shots + '/3-usuarios.png', fullPage: true });
  await p.click('nav >> text=Diagnóstico'); await p.waitForURL(/diagnostico/);
  await p.screenshot({ path: shots + '/4-diagnostico.png', fullPage: true });
  await p.click('text=Sair'); await p.waitForURL(/login/); ok(true, 'sair volta ao login');
  await ctx.close();

  // Vendedor
  ctx = await browser.newContext({ viewport: { width: 400, height: 800 }, deviceScaleFactor: 2 });
  p = await ctx.newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'vendedor.teste@exemplo.com'); await p.fill('#senha', 'Vend-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  ok(!(await p.isVisible('nav >> text=Usuários')), 'vendedor não vê o menu Usuários');
  await p.screenshot({ path: shots + '/5-inicio-vendedor-celular.png' });
  await p.goto(B + '/usuarios'); ok(p.url().includes('aviso=so-gestor'), 'vendedor que digita /usuarios é barrado');
  await p.goto(B + '/diagnostico'); ok(p.url().includes('aviso=so-gestor'), 'vendedor que digita /diagnostico é barrado');
  // troca de senha
  await p.goto(B + '/conta');
  await p.fill('#atual', 'Vend-12345'); await p.fill('#nova', 'Vend-67890'); await p.fill('#repetir', 'Vend-67890');
  await p.click('button:has-text("Trocar senha")'); await p.waitForSelector('.mensagem');
  ok(await p.isVisible('.mensagem.ok'), 'vendedor troca a própria senha');
  await ctx.close();

  // Gestor desativa vendedor
  ctx = await browser.newContext(); p = await ctx.newPage();
  await p.goto(B + '/login'); await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.goto(B + '/usuarios');
  ok((await p.locator('tr:has-text("(você)") button').count()) === 0, 'gestor não tem botões para alterar a si mesmo');
  await p.click('tr:has-text("Vendedor Teste") >> text=Desativar'); await p.waitForSelector('.mensagem.ok');
  ok(await p.isVisible('tr:has-text("Vendedor Teste") >> text=Desativado'), 'gestor desativa vendedor');
  await ctx.close();

  ctx = await browser.newContext(); p = await ctx.newPage();
  await p.goto(B + '/login'); await p.fill('#email', 'vendedor.teste@exemplo.com'); await p.fill('#senha', 'Vend-67890');
  await p.click('button[type=submit]'); await p.waitForSelector('.mensagem.erro');
  ok(p.url().includes('/login'), 'vendedor desativado não entra');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
