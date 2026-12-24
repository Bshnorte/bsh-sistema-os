/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Gestor, 24/12: "Máquinas que já trouxe" recolhida (3 linhas), com botão para ampliar,
// retorno na garantia do serviço no topo e sempre na coluna lateral. Dados fictícios, sem banco.
// Montar e servir como em teste.cjs; depois:
//   node testes/novo-atendimento/maquinas-ja-trouxe.cjs [pasta-prints]
const PRINTS = process.argv[2];
const B = process.env.BASE_URL || 'http://127.0.0.1:8765';
const dia = (n) => new Date(Date.now() - n * 86400000).toISOString();
const NOMES = [['Bosch', 'GBH 2-24 D'], ['Makita', 'HR2470', 'TESTE8988'], ['Bosch', 'GSB 13 RE 127V'], ['Bosch', 'GWS 850'], ['Bosch', 'GWS 12-125 S'], ['Makita', 'HR2470'],
  ['Bosch', 'GSS 140'], ['Bosch', 'GWS 12-125 S'], ['Bosch', 'GWS 11-125'], ['Bosch', 'GWS 1'], ['Bosch', 'GWS 9-125 S'], ['Bosch', 'GKS 130'], ['Bosch', 'GBH 2-24 D'],
  ['Bosch', 'GSB 13 RE 127V'], ['Bosch', 'GSR 120 LI', '', 'bateria'], ['Bosch', 'GSR 120 LI', '', 'bateria']];
const maquinas = NOMES.map(([marca, modelo, serie, tensao], i) => ({ id: 'm' + i, marca, modelo, tipo: 'Máquina', tensao: tensao || '127V', numero_serie: serie || null, sem_serie: !serie, servico_bling_id: null, criado_em: dia(200 - i) }));
const concluidas = [{ bling_id: 1, numero: '90001', data_conclusao: dia(20).slice(0, 10), situacao_nome: 'Finalizada', equipamento: 'ESMERILHADEIRA GWS 850 BOSCH 127V', numero_serie: null }];
(async () => {
  let falhas = 0; const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: PRINTS ? 2 : 1 });
  const erros = []; p.on('pageerror', e => erros.push(e.message));
  await p.goto(B + '/index.html'); await p.waitForSelector('#form-entrada');
  const linhas = p.locator('.historico-cliente .item-ja-trouxe');
  const escolher = (id, t) => p.evaluate(([i, x]) => window.__escolher(i, 'Cliente ' + i, x), [id, t]);
  await escolher('A', { maquinas, concluidas });
  await p.waitForSelector('[data-teste=ja-trouxe]');
  ok(await linhas.count() === 3, 'cliente escolhido na busca: 3 linhas, na coluna lateral');
  ok(await p.locator('[data-teste=passo-maquina] .item-ja-trouxe').count() === 0, 'nada da lista no meio do cadastro');
  ok(await p.isChecked('input[name=maquina_id][value=nova]') && await p.isVisible('#modelo'), 'Máquina nova continua marcada, com os campos à vista');
  ok(/GWS 850.*garantia do serviço até \d\d\/\d\d · OS 90001/s.test(await linhas.first().textContent()), 'retorno na garantia fica no topo');
  ok(/trouxe 2x/.test(await linhas.nth(1).textContent()), 'repetida diz "trouxe 2x"');
  const botao = p.locator('[data-teste=ver-todas-maquinas]');
  ok((await botao.textContent()) === 'Ver todas (11)', 'botão "Ver todas (11)"');
  if (PRINTS) await p.screenshot({ path: PRINTS + '/2026-12-24_maquinas-recolhidas.png' });
  await botao.click();
  ok(await linhas.count() === 11, 'ampliada: as 11 linhas');
  if (PRINTS) await p.screenshot({ path: PRINTS + '/2026-12-24_maquinas-ampliadas.png' });
  await p.locator('.item-ja-trouxe', { hasText: 'GKS 130' }).click();
  ok(/GKS 130/.test(await p.textContent('[data-teste=maquina-usada]')) && !(await p.isVisible('#modelo')), 'tocar na linha carrega a máquina no atendimento');
  await botao.click();
  ok(await linhas.count() === 4 && await p.locator('.item-ja-trouxe.marcado input[value=m11]').isChecked(), 'recolher mantém a máquina escolhida à vista');
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bsh:usar-maquina', { detail: 'm5' }))); await p.waitForTimeout(100);
  ok(await p.evaluate(() => document.querySelector('input[name=maquina_id]:checked')?.value) === 'm5', '"É a mesma? Usar" marca exatamente a máquina pedida, mesmo dentro de uma linha agrupada');
  await escolher('B', { maquinas: maquinas.slice(0, 2) }); await p.waitForTimeout(300);
  ok(await linhas.count() === 2 && await botao.count() === 0, 'cliente com 2 máquinas: sem botão');
  await escolher('A', { maquinas, concluidas }); await p.waitForTimeout(300);
  ok(await linhas.count() === 3, 'outro cliente começa recolhido');
  await escolher('C', { maquinas: [] }); await p.waitForTimeout(300);
  ok(await p.locator('[data-teste=ja-trouxe]').count() === 0, 'cliente sem máquinas: sem lista');
  ok(erros.length === 0, 'sem erro na página' + (erros[0] ? ': ' + erros[0] : ''));
  await b.close(); process.exit(falhas ? 1 : 0);
})();
