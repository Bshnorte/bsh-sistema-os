/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Teste da conexão com o Bling contra o Bling SIMULADO (testes/bling-simulado.mjs).
// Pré-requisitos: next start com BLING_API_SIMULADO_LOCAL, BLING_CLIENT_ID=id-teste,
// BLING_CLIENT_SECRET=segredo-teste; gestor marcus.teste@exemplo.com / Gestor-12345.
// Uso: node testes/telas-bling.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const SIM = 'http://127.0.0.1:3999';
const shots = process.argv[2];
(async () => {
  const browser = await chromium.launch();
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');

  // Conectar: o sistema manda para o Bling com client_id e state.
  const resp = await p.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
  const destino = resp.headers()['location'] || '';
  ok(resp.status() >= 300 && destino.startsWith('https://www.bling.com.br/Api/v3/oauth/authorize'), 'Conectar leva à autorização do Bling');
  const estado = new URL(destino).searchParams.get('state');
  ok(new URL(destino).searchParams.get('client_id') === 'id-teste' && (estado || '').length > 20, 'leva client_id e estado anti-falsificação');

  // Volta com estado errado: recusa.
  await p.goto(B + '/api/bling/retorno?code=codigo-ok&state=falso');
  ok(p.url().includes('bling=estado-invalido'), 'retorno com estado errado é recusado');
  // O cookie de estado foi apagado; pede de novo.
  const r2 = await p.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
  const estado2 = new URL(r2.headers()['location']).searchParams.get('state');
  await p.goto(B + `/api/bling/retorno?code=codigo-errado&state=${estado2}`);
  ok(p.url().includes('bling=erro-reconectar'), 'código recusado pelo Bling vira aviso de reconectar');
  const r3 = await p.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
  const estado3 = new URL(r3.headers()['location']).searchParams.get('state');
  await p.goto(B + `/api/bling/retorno?code=codigo-ok&state=${estado3}`);
  ok(p.url().includes('bling=conectado'), 'código certo conecta');
  ok(await p.isVisible('text=Bling conectado. O sistema já pode LER'), 'mostra Bling conectado');
  const html = await p.content();
  ok(!/acesso-\d|renova-\d/.test(html), 'tela nunca mostra os tokens');

  // Teste de leitura
  await p.click('text=Testar leitura do Bling'); await p.waitForURL(/teste=bling/);
  const n = await p.locator('[data-teste=verificacao-bling]').count();
  const ruins = await p.locator('[data-teste=verificacao-bling] .etiqueta.nao').count();
  ok(n >= 8 && ruins === 0, `teste de leitura: ${n} verificações, ${ruins} com atenção`);
  ok((await p.content()).includes('632 — Em aberto'), 'lista as situações de OS do Bling');
  ok(!(await p.content()).includes('Fulano Teste'), 'teste de leitura não mostra nome de cliente');
  if (shots) await p.screenshot({ path: shots + '/bling-diagnostico.png', fullPage: true });

  // Token vencido: renova sozinho
  await p.request.get(SIM + '/__expirar');
  await p.goto(B + '/diagnostico?teste=bling&de=novo');
  const ruins2 = await p.locator('[data-teste=verificacao-bling] .etiqueta.nao').count();
  await p.goto(B + '/diagnostico');
  ok(ruins2 === 0 && await p.isVisible('text=Última renovação'), 'acesso vencido se renova sozinho');

  await ctx.close();
  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
