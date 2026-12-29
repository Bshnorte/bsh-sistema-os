/* eslint-disable @typescript-eslint/no-require-imports */
// Marcas Skil e DeWalt na entrada (gestor, 29/12/2026), na tela de verdade, sem banco.
// Montar e servir como em teste.cjs; depois: node testes/novo-atendimento/marcas.cjs [pasta-prints]
const { chromium } = require('playwright');
const PRINTS = process.argv[2];
const B = process.env.BASE_URL || 'http://127.0.0.1:8765';
(async () => {
  let falhas = 0; const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
  p.setDefaultTimeout(8000);
  const erros = []; p.on('pageerror', (e) => erros.push(e.message));
  await p.goto(B + '/index.html#marcas'); await p.waitForSelector('#modelo');
  const marca = (m) => p.check(`input[name=marca][value=${m}]`);
  const itens = (l) => p.locator(`[data-teste=${l}] li`).allInnerTexts();
  const dados = () => p.evaluate(() => { const f = new FormData(document.querySelector('#form-entrada')); return ['marca', 'marca_outra', 'modelo', 'maquina_servico_bling_id'].map((k) => f.get(k) ?? '').join('|'); });
  const trocar = () => p.click('[data-teste=trocar-maquina]');
  ok((await p.locator('.botoes-marca label').allInnerTexts()).map((t) => t.trim()).join() === 'BOSCH,MAKITA,SKIL,DEWALT,OUTRA', 'botões: Bosch, Makita, Skil, DeWalt e Outra');

  await marca('Skil'); await p.fill('#tipo_base', 'serra marmore');
  ok((await itens('achados-base')).length === 1, 'Skil sem serviço próprio: escolhe pelo tipo, sem digitar a marca');
  if (PRINTS) await p.locator('[data-teste=campos-maquina]').screenshot({ path: PRINTS + '/2026-12-29_marcas-skil.png' });
  await p.click('[data-teste=achados-base] button'); await p.fill('#modelo', '4400');
  ok(await dados() === 'Skil||4400|3', 'grava marca Skil, modelo 4400 e o serviço do tipo');
  ok(!/Garantia (BOSCH|MAKITA)/.test(await p.innerText('.botoes-tipo')), 'Skil não mostra garantia Bosch nem Makita');
  await trocar();

  await marca('DeWalt'); await p.fill('#modelo', 'D25133');
  ok((await itens('achados-catalogo')).length === 1, 'DeWalt: acha o D25133 cadastrado no Bling');
  await p.click('[data-teste=achados-catalogo] button');
  ok(await dados() === 'DeWalt||D25133|1', 'o serviço do Bling traz a marca DeWalt');
  await trocar();
  await p.fill('#modelo', 'd25133'); await p.click('[data-teste=achados-catalogo] button');
  ok(await dados() === 'DeWalt||D25133|1', 'sem tocar na marca: vem DeWalt, não "Outra"');
  await trocar();

  await marca('Skil'); await p.fill('#modelo', 'D25133');
  ok(!(await itens('achados-catalogo')).some((t) => /D25133|GBH/.test(t)), 'Skil não oferece serviço de DeWalt nem Bosch');
  await marca('outra'); await p.fill('#modelo', '300');
  ok((await itens('achados-catalogo')).some((t) => /Dremel/.test(t)), 'OUTRA continua achando as demais marcas');
  await p.click('[data-teste=achados-catalogo] button');
  ok(await dados() === 'outra|Dremel|300|4', 'Dremel continua como outra marca');
  await trocar(); await marca('Bosch'); await p.fill('#modelo', 'GBH 2-24'); await p.click('[data-teste=achados-catalogo] button');
  ok(await dados() === 'Bosch||GBH 2-24 D|2', 'Bosch segue igual');
  await trocar(); await p.setViewportSize({ width: 390, height: 800 });
  ok(await p.evaluate(() => document.querySelector('.botoes-marca').scrollWidth <= document.querySelector('.botoes-marca').clientWidth + 1), 'no celular os botões cabem');
  if (PRINTS) await p.locator('.botoes-marca').screenshot({ path: PRINTS + '/2026-12-29_marcas-celular.png' });
  ok(erros.length === 0, 'sem erro na tela ' + erros.join());
  await b.close(); console.log(falhas ? `${falhas} FALHA(S)` : 'Tudo certo.'); process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
