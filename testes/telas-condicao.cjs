/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Condição física na entrada (Hunter pedaço 1, spec v0.8 aprovada em 09/12/2026):
// 4 linhas de 3 opções, botão "Tudo bom" e linha do cabo escondida em máquina a bateria.
// Uso: node --env-file=.env.local testes/telas-condicao.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
(async () => {
  const browser = await chromium.launch();
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.fill('input[name=termo]', 'Condicao Fisica Teste'); await p.waitForURL(/termo=/);
  await p.waitForSelector('[data-teste=condicao-fisica]');
  const linhas = () => p.locator('[data-teste=condicao-fisica] fieldset.linha-condicao legend').allInnerTexts();
  ok(JSON.stringify(await linhas()) === JSON.stringify(['Carcaça', 'Cabo', 'Partes metálicas', 'Estado geral']), '4 linhas: carcaça, cabo, partes metálicas, estado geral');
  ok(await p.locator('[data-teste=condicao-fisica] input[type=radio]').count() === 12, '3 opções por linha');
  ok(await p.locator('[data-teste=condicao-fisica] input[name=condicao][value="Aberta antes"]').count() === 1
    && await p.locator('text=Sem avarias aparentes').count() === 0, '"Aberta antes" continua; pílulas antigas saíram');
  await p.click('[data-teste=condicao-tudo-bom]');
  const marcados = await p.locator('[data-teste=condicao-fisica] input[type=radio]:checked').evaluateAll((l) => l.map((i) => i.value));
  ok(JSON.stringify(marcados) === JSON.stringify(['Carcaça: Boa', 'Cabo: Bom', 'Partes metálicas: Boas', 'Estado geral: Bom']), '"Tudo bom" marca as 4 linhas com 1 toque');
  await p.check('input[name=cond_carcaca][value="Carcaça: Riscada"]');
  ok(await p.isChecked('input[name=cond_carcaca][value="Carcaça: Riscada"]') && !(await p.isChecked('input[name=cond_carcaca][value="Carcaça: Boa"]')), 'um toque troca a opção da linha');
  if (shots) await p.locator('[data-teste=condicao-fisica]').screenshot({ path: shots + '/condicao-fisica.png' });
  await p.check('input[name=tensao][value=bateria]');
  await p.waitForTimeout(200);
  ok(JSON.stringify(await linhas()) === JSON.stringify(['Carcaça', 'Partes metálicas', 'Estado geral']), 'máquina a bateria: a linha do cabo some');
  await p.check('input[name=tensao][value="220V"]');
  await p.waitForTimeout(200);
  ok((await linhas()).includes('Cabo'), 'voltando para 220 V, o cabo volta');
  if (shots) await p.screenshot({ path: shots + '/condicao-tela.png', fullPage: true });
  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
