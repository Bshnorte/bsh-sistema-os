/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Gestor, 15/12: "Novo atendimento" começa zerado (campos e fotos) e pergunta
// "Sair e perder tudo?" quando há algo preenchido que ainda não virou OS.
// Roda a tela de entrada de verdade (EntradaNova + Fotos + botão), sem banco:
//   npm i --no-save esbuild && node testes/novo-atendimento/montar.mjs
//   (cd testes/novo-atendimento/saida && python3 -m http.server 8765) &
//   node testes/novo-atendimento/teste.cjs [pasta-prints]
const path = require('node:path');
const fs = require('node:fs');
const PRINTS = process.argv[2];
const B = process.env.BASE_URL || 'http://127.0.0.1:8765';
const FOTO = path.join(__dirname, 'saida', 'foto.png');
// Foto de 1x1 ponto (PNG) só para o teste.
fs.writeFileSync(FOTO, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64'));
(async () => {
  let falhas = 0; const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const erros = []; p.on('pageerror', e => erros.push(e.message));
  await p.goto('' + B + '/index.html'); await p.waitForSelector('#form-entrada');
  const val = (s) => p.inputValue(s);
  const fotos = () => p.locator('[data-teste=fotos-esperando] li').count();
  const dialogo = () => p.isVisible('[data-teste=perguntar-sair]');
  async function preencher(defeito) {
    await p.fill('#modelo', 'GSB 13 RE'); await p.fill('#defeito_relatado', defeito);
    await p.setInputFiles('#form-entrada input[type=file]', FOTO); await p.waitForSelector('[data-teste=fotos-esperando] li');
  }

  await p.click('[data-teste=novo-atendimento]'); await p.waitForTimeout(300);
  ok(!(await dialogo()), 'tela vazia: "Novo atendimento" não pergunta nada');

  await preencher('não liga');
  ok((await fotos()) === 1, 'foto anexada fica esperando para subir');
  await p.click('[data-teste=novo-atendimento]'); await p.waitForTimeout(300);
  ok(await dialogo(), 'com dados e sem OS: pergunta "Sair e perder tudo?"');
  if (PRINTS) await p.screenshot({ path: PRINTS + '/2026-12-15_sair-perder-tudo.png' });
  await p.click('[data-teste=cancelar-sair]'); await p.waitForTimeout(200);
  ok(!(await dialogo()) && (await val('#defeito_relatado')) === 'não liga' && (await fotos()) === 1, 'cancelar: continua o atendimento com tudo preenchido');

  await p.click('[data-teste=novo-atendimento]'); await p.click('[data-teste=confirmar-sair]'); await p.waitForTimeout(400);
  ok((await val('#defeito_relatado')) === '' && (await val('#modelo')) === '' && (await fotos()) === 0, 'confirmar: tela zerada (máquina, defeito e fotos)');
  await p.click('[data-teste=novo-atendimento]'); await p.waitForTimeout(300);
  ok(!(await dialogo()), 'logo depois de zerar: não pergunta de novo');

  // Cliente A escolhido, preenche, Novo atendimento (o bug relatado)
  await p.evaluate(() => window.__escolher('cli-A', 'Cliente A'));
  await p.waitForTimeout(300);
  await preencher('faz barulho');
  await p.click('[data-teste=novo-atendimento]'); await p.click('[data-teste=confirmar-sair]'); await p.waitForTimeout(400);
  ok((await p.textContent('[data-teste=cliente]')) === '(cliente novo)', 'Novo atendimento esquece o cliente A');
  ok((await val('#defeito_relatado')) === '' && (await fotos()) === 0, 'Novo atendimento vindo do cliente A: nada do atendimento anterior, nem foto');
  ok(await p.evaluate(() => sessionStorage.getItem('bsh:cliente-atual') === null), 'cliente lembrado entre telas também é esquecido');

  // Começa como cliente novo, depois escolhe o cliente que já existe: mantém
  await p.fill('#defeito_relatado', 'esquenta');
  await p.evaluate(() => window.__escolher('cli-C', 'Cliente C')); await p.waitForTimeout(400);
  ok((await val('#defeito_relatado')) === 'esquenta', 'preencheu e depois escolheu o cliente C: o que já foi preenchido fica');

  // Aparece outro cliente (ex.: abriu a ficha do D e voltou): outro atendimento, zera
  await p.setInputFiles('#form-entrada input[type=file]', FOTO); await p.waitForSelector('[data-teste=fotos-esperando] li');
  await p.evaluate(() => window.__escolher('cli-D', 'Cliente D')); await p.waitForTimeout(400);
  ok((await val('#defeito_relatado')) === '' && (await fotos()) === 0, 'trocou para o cliente D: começa zerado, sem as fotos do C');

  // Só tocou na tela sem mudar nada: não pergunta
  await p.click('#defeito_relatado'); await p.keyboard.press('Tab');
  await p.click('[data-teste=novo-atendimento]'); await p.waitForTimeout(300);
  ok(!(await dialogo()), 'só clicou num campo sem escrever: não pergunta');

  ok(erros.length === 0, 'sem erro no navegador' + (erros.length ? ': ' + erros[0] : ''));
  await b.close();
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
