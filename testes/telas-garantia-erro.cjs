/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Garantia de fábrica na entrada nova (Marcus, 16/12/2026): data da nota com ano errado
// avisa na hora; se o servidor recusar abrir a OS, a tela volta com o erro, o botão
// destrava e a foto que estava esperando continua lá para a próxima tentativa.
// Pré-requisito: servidor rodando, gestor marcus.teste@exemplo.com / Gestor-12345, catálogo do Bling simulado.
// Uso: node --env-file=.env.local testes/telas-garantia-erro.cjs
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
let falhas = 0;
const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
(async () => {
  const fs = require('fs');
  const foto = '/tmp/nf.jpg';
  fs.writeFileSync(foto, Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64'));
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto(B + '/login'); await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.fill('input[name=termo]', 'Zeca ' + Array.from({ length: 8 }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('') + ' Garantia'); await p.waitForURL(/termo=/); await p.waitForSelector('[data-teste=cliente-novo]');
  await p.fill('#celular', '9299' + String(Date.now()).slice(-7));
  await p.fill('#modelo', 'gsb 13'); await p.locator('[data-teste=achados-catalogo] button').first().click();
  await p.check('input[name=tensao][value="127V"]');
  await p.click('label.tipo-bosch');
  await p.check('input[name=garantia_linha][value=industrial]');
  await p.check('input[name=defeitos_rapidos][value="Não liga"]');
  await p.click('[data-teste=condicao-tudo-bom]'); await p.click('[data-teste=condicao-rapida] [data-nota="9"]');
  await p.check('input[name=acessorios_nenhum]');
  await p.check('input[name=categoria_foto][value=nota_fiscal]');
  await p.setInputFiles('input[data-teste=arquivo-foto]', foto);
  await p.waitForSelector('[data-teste=fotos-esperando] img');
  // 1) Data com ano de 5 dígitos: a tela avisa e não envia.
  await p.evaluate(() => { const i = document.querySelector('#garantia_data_compra'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; i.type = 'text'; set.call(i, '20255-12-10'); i.dispatchEvent(new Event('input', { bubbles: true })); });
  ok(await p.locator('[data-teste=data-nota-invalida]').isVisible(), 'ano com 5 dígitos: aviso na hora');
  await p.click('button[value=abrir]'); await p.waitForTimeout(800);
  ok(!/cliente=/.test(p.url()), 'com a data errada, nada é enviado');
  // 2) Erro que só o servidor vê (fabricante adulterado): volta com erro, foto e botão continuam.
  await p.evaluate(() => { const i = document.querySelector('#garantia_data_compra'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '2026-10-01'); i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('input[name=garantia_fabricante]').value = 'outra'; });
  await p.click('button[value=abrir]');
  await p.waitForURL(/erro=/, { timeout: 30000 }); await p.waitForTimeout(1500);
  ok((await p.locator('[role=alert]').allTextContents()).some((t) => t.includes('A OS não foi aberta')), 'servidor recusou: a tela mostra o motivo');
  ok((await p.textContent('button[value=abrir]')).includes('Abrir OS') && !(await p.isDisabled('button[value=abrir]')), 'botão volta a "Abrir OS" (não fica preso em "Gravando…")');
  ok(await p.locator('[data-teste=fotos-esperando] img').count() === 1, 'a foto da nota continua esperando para a próxima tentativa');
  await b.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e.message.slice(0, 400)); process.exit(1); });
