/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Condição física na entrada (Hunter pedaço 1, spec v0.8 aprovada em 09/12/2026):
// 4 linhas de 3 opções, todas obrigatórias e nada marcado ao abrir ("Aberta antes" saiu),
// botão "Tudo bom" e linha do cabo escondida em máquina a bateria.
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
  ok(await p.locator('[data-teste=condicao-fisica] input[type=radio]:checked').count() === 0, 'nada vem marcado: o atendente tem que classificar');
  // Campos obrigatórios do navegador preenchidos, para chegar na conferência da tela.
  await p.fill('#celular', '(92) 99999-0001');
  await p.fill('#modelo', 'QQ-123 teste'); await p.check('input[name=marca][value=Bosch]');
  await p.check('input[name=tensao][value="220V"]'); await p.fill('#defeito_relatado', 'não liga');
  await p.click('button[value=abrir]');
  await p.waitForSelector('[data-teste=erro-abrir]');
  const aviso = (await p.textContent('[data-teste=erro-abrir]')) ?? '';
  ok(/condição física \(carcaça, cabo, partes metálicas, estado geral; ou "Tudo bom"\)/.test(aviso), 'abrir sem classificar mostra o que falta: ' + aviso);
  ok(await p.locator('[data-teste=condicao-fisica] input[type=radio]').count() === 12, '3 opções por linha');
  ok(await p.locator('[data-teste=condicao-fisica] input[name=condicao]').count() === 0
    && await p.locator('[data-teste=condicao-fisica] >> text=Aberta antes').count() === 0 && await p.locator('text=Sem avarias aparentes').count() === 0, '"Aberta antes" e as pílulas antigas saíram');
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
  const alturas = await p.locator('fieldset.linha-condicao').evaluateAll((l) => l.map((f) => { const ls = [...f.querySelectorAll('label')].map((x) => x.getBoundingClientRect().top); return Math.max(...ls) - Math.min(...ls); }));
  ok(alturas.every((h) => h < 4), 'cada linha da condição cabe numa linha só (sem quebrar)');
  if (shots) await p.locator('[data-teste=condicao-fisica]').screenshot({ path: shots + '/condicao-uma-linha.png' });
  if (shots) await p.screenshot({ path: shots + '/condicao-tela.png', fullPage: true });
  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
