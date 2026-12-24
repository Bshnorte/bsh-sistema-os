/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Gestor, 24/12: um só botão "Máquinas anteriores", fechado; clicar numa máquina destaca as OS dela no
// histórico da esquerda, e só "Usar esta máquina" troca a do cadastro. Dados fictícios, sem banco.
// Montar e servir como em teste.cjs; depois:
//   node testes/novo-atendimento/maquinas-ja-trouxe.cjs [pasta-prints]
const PRINTS = process.argv[2];
const B = process.env.BASE_URL || 'http://127.0.0.1:8765';
const dia = (n) => new Date(Date.now() - n * 86400000).toISOString();
const NOMES = [['Bosch', 'GBH 2-24 D'], ['Makita', 'HR2470', 'TESTE8988'], ['Bosch', 'GWS 850'], ['Bosch', 'GKS 130'], ['Bosch', 'GBH 2-24 D']];
const maquinas = NOMES.map(([marca, modelo, serie], i) => ({ id: 'm' + i, marca, modelo, tipo: 'Máquina', tensao: '220V', numero_serie: serie || null, sem_serie: !serie, servico_bling_id: null, codigo_produto: 'COD' + i, biblioteca_versao_id: null, criado_em: dia(200 - i) }));
const entradas = [['m2', 1, 40], ['m0', 2, 100], ['m2', 3, 150], ['m4', 50, 190]].map(([m, b, d]) => ({ maquina_id: m, situacao: 'aberta', criado_em: dia(d), bling_os_id: b }));
const osB = (id, numero, d, equipamento, serie = null) => ({ bling_id: id, numero, data: dia(d).slice(0, 10), data_conclusao: dia(d - 5).slice(0, 10), situacao_nome: 'Finalizada', equipamento, numero_serie: serie, problema: 'Não liga', total: 100 });
const historico = [osB(90, '90090', 10, 'GBH 2-24 D 220V'), osB(91, '90091', 12, 'SERRA GKS 190'), osB(92, '90092', 15, 'GSR 120'), osB(93, '90093', 18, 'GSS 140'), osB(94, '90094', 20, 'GWS 1'), osB(95, '90095', 25, 'GSB 13 RE'),
  osB(1, '90001', 40, 'GWS 850 220V'), osB(2, '90002', 100, 'GBH 2-24 D 220V'), osB(7, '90007', 120, 'MARTELETE HR2470', 'teste-8988'), osB(3, '90003', 150, 'GWS 850 220V')];
const antigas = [osB(50, '80050', 190, 'GBH 2-24 D 220V')];
// O cliente A só tem no Bling as OS já ligadas ao sistema; o E é só do Bling (quase todos os de antes do sistema).
const osDoBling = [...historico.slice(6), ...antigas];
const A = { maquinas, entradas, osDoBling, historico, antigas };
const catalogo = [{ servicoId: 77, nomeServico: 'SERVICO DE MANUTENCAO SERRA GKS 190', preco: 60, marca: 'Bosch', tipo: 'Serra circular', modelo: 'GKS 190' }];
const E = { maquinas: [], historico, antigas, osDoBling: [...historico, ...antigas], catalogo };
(async () => {
  let falhas = 0; const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: PRINTS ? 2 : 1 });
  const erros = []; p.on('pageerror', e => erros.push(e.message));
  await p.goto(B + '/index.html'); await p.waitForSelector('#form-entrada');
  const escolher = (id, t) => p.evaluate(([i, x]) => window.__escolher(i, 'Cliente ' + i, x), [id, t]);
  const valor = () => p.evaluate(() => { const c = document.querySelectorAll('input[name=maquina_id]'); return c.length === 1 ? new FormData(document.querySelector('#form-entrada')).get('maquina_id') : 'campos: ' + c.length; });
  const botao = p.locator('[data-teste=maquinas-anteriores]'), lista = p.locator('[data-teste=lista-anteriores]');
  const abrir = async (i) => { await botao.click(); await lista.locator('button').nth(i).click(); await p.waitForTimeout(100); };
  const vistas = () => p.locator('li.os-vista strong:first-child').allTextContents();
  const usar = p.locator('[data-teste=usar-vista]');

  ok(await botao.count() === 0, 'cliente novo: sem botão');
  await escolher('A', A); await botao.waitFor();
  ok((await botao.textContent()) === 'Máquinas anteriores' && await lista.count() === 0, 'um botão só, fechado');
  ok(await valor() === 'nova' && await p.isVisible('#modelo') && await p.inputValue('#modelo') === '', 'tela em branco, como máquina nova');
  ok(await p.locator('[data-teste=passo-maquina] input[type=radio][name=maquina_id]').count() === 0, 'sem lista nem opção "Máquina nova" no bloco');
  if (PRINTS) await p.screenshot({ path: PRINTS + '/2026-12-24_maquinas-anteriores-1-fechado.png' });

  await p.fill('#modelo', 'TESTE EM ANDAMENTO');
  await botao.click();
  const textos = await lista.locator('li').allTextContents();
  ok(textos.length === 5 && /^GWS 850 · 220 V.*retorno até \d\d\/\d\d.*\d\d\/\d\d, \d\d\/\d\d/.test(textos[0]), 'a mais recente primeiro, com as 2 datas e o prazo do retorno: ' + textos[0]);
  ok(textos.filter((t) => t.startsWith('GBH 2-24 D')).length === 2 && textos.filter((t) => /retorno/.test(t)).length === 1, 'mesmo modelo sem série: 2 linhas, sem garantia presumida');
  if (PRINTS) await p.screenshot({ path: PRINTS + '/2026-12-24_maquinas-anteriores-2-aberto.png' });
  await p.keyboard.press('Escape'); ok(await lista.count() === 0, 'Esc fecha');
  await botao.click(); await p.mouse.click(700, 5); ok(await lista.count() === 0, 'clicar fora fecha');

  await abrir(0);
  ok(await lista.count() === 0 && JSON.stringify(await vistas()) === '["OS 90001","OS 90003"]', 'clicar na máquina destaca as OS dela no histórico');
  ok(await usar.count() === 1 && await p.locator('li.os-vista').first().locator('[data-teste=usar-vista]').count() === 1, 'botão "Usar" só na OS mais recente');
  const caixa = await usar.boundingBox(); ok(caixa && caixa.y >= 0 && caixa.y + caixa.height <= 900, 'a coluna rola até a OS');
  ok(await valor() === 'nova' && await p.inputValue('#modelo') === 'TESTE EM ANDAMENTO', 'só ver não mexe no cadastro em andamento');
  if (PRINTS) await p.screenshot({ path: PRINTS + '/2026-12-24_maquinas-anteriores-3-vista.png' });
  await p.evaluate(() => { window.__lido = 0; document.addEventListener('change', () => { window.__lido = document.querySelector('input[name=maquina_id]:checked')?.dataset.codigo ?? 'nova'; }); });
  await usar.click(); await p.waitForTimeout(100);
  ok(await valor() === 'm2' && /Bosch GWS 850 · 220 V/.test(await p.textContent('[data-teste=maquina-usada] >> nth=0')) && !(await p.isVisible('#modelo')), '"Usar" carrega a máquina no atendimento');
  ok(await p.evaluate(() => window.__lido) === 'COD2', 'o resto da tela é avisado, já com a máquina certa');
  ok(await p.locator('.os-vista').count() === 0 && await p.locator('[role=dialog]').count() === 0, 'destaque sai e o resumo da OS não abre');
  if (PRINTS) await p.screenshot({ path: PRINTS + '/2026-12-24_maquinas-anteriores-4-usada.png' });
  await p.click('[data-teste=outra-maquina]'); await p.waitForTimeout(50);
  ok(await valor() === 'nova' && await p.isVisible('#modelo') && await p.evaluate(() => window.__lido) === 'nova', '"É outra máquina" volta para a máquina nova');

  const indice = (t) => textos.findIndex((x) => x.includes(t));
  await abrir(indice('TESTE8988')); ok(JSON.stringify(await vistas()) === '["OS 90007"]', 'OS só do Bling: acha pela mesma série');
  await abrir(textos.findLastIndex((t) => t.startsWith('GBH 2-24 D'))); ok(await p.locator('li.os-historico').count() === 11 && JSON.stringify(await vistas()) === '["OS 80050"]', 'OS fora das 10 mais recentes entra na lista só nessa hora');
  await abrir(indice('GKS 130'));
  ok(await p.locator('li.os-historico').count() === 10 && /GKS 130 · 220 V.*Sem OS ligada/s.test(await p.textContent('[data-teste=maquina-sem-os]')), 'máquina sem OS: quadro no alto da coluna');
  await usar.click(); ok(await valor() === 'm3', 'e dá para usar por ali');
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bsh:usar-maquina', { detail: 'm1' }))); await p.waitForTimeout(50);
  ok(await valor() === 'm1', '"É a mesma? Usar" marca exatamente a máquina pedida');

  await abrir(0); await escolher('B', { maquinas: maquinas.slice(0, 2), historico: historico.slice(0, 1) }); await p.waitForTimeout(300);
  ok(await p.locator('.os-vista').count() === 0 && await valor() === 'nova', 'trocar de cliente limpa o destaque e a máquina');
  await escolher('C', { maquinas: maquinas.slice(0, 2) }); await p.waitForTimeout(300);
  await abrir(0); ok(await valor() === 'm1', 'cliente sem histórico na tela: o clique já usa a máquina');
  await escolher('D', { maquinas: [] }); await p.waitForTimeout(300);
  ok(await botao.count() === 0, 'cliente sem máquinas: sem botão');

  // Cliente que só tem OS no Bling (caso do teste de Marcus, 24/12): o botão tem de aparecer.
  await escolher('E', E); await p.waitForTimeout(300);
  await botao.click();
  ok(await lista.locator('li').count() === 11 && await valor() === 'nova', 'cliente só do Bling: o botão aparece, com uma linha por OS');
  if (PRINTS) await p.screenshot({ path: PRINTS + '/2026-12-24_maquinas-anteriores-5-so-bling.png' });
  const busca = p.locator('[data-teste=buscar-anterior]');
  await busca.fill('gws850'); ok(await lista.locator('li').count() === 2, 'relação comprida tem busca, com ou sem espaço');
  await busca.press('Enter'); ok(await lista.count() === 1 && await p.locator('.mensagem.erro').count() === 0, 'Enter na busca não envia o atendimento');
  await busca.fill('80050'); ok(await lista.locator('li').count() === 1, 'a busca acha pelo nº da OS');
  await busca.fill('zzz'); ok(/Nenhuma máquina/.test(await lista.textContent()), 'busca sem resultado avisa'); await p.keyboard.press('Escape');
  await p.fill('#modelo', 'gbh 2-24'); await p.waitForTimeout(100);
  ok((await botao.textContent()).trim() === 'Máquinas anteriores: 3 deste modelo' && await lista.count() === 0, 'com o modelo no cadastro o botão avisa quantas, sem abrir: ' + await botao.textContent());
  if (PRINTS) await p.screenshot({ path: PRINTS + '/2026-12-24_maquinas-anteriores-8-botao-avisa.png' });
  await botao.click();
  ok(await busca.inputValue() === 'gbh 2-24' && await lista.locator('li').count() === 3, 'com o modelo digitado, a relação abre só com as dele');
  if (PRINTS) await p.screenshot({ path: PRINTS + '/2026-12-24_maquinas-anteriores-7-modelo-digitado.png' });
  await p.keyboard.press('Escape'); await p.fill('#modelo', ''); await botao.click();
  await lista.locator('button', { hasText: 'GWS 850' }).first().click(); await p.waitForTimeout(100);
  ok(JSON.stringify(await vistas()) === '["OS 90001"]', 'destaca a OS clicada');
  await usar.click(); await p.waitForTimeout(100);
  const campos = () => p.evaluate(() => { const f = new FormData(document.querySelector('#form-entrada')); return ['maquina_id', 'marca', 'modelo', 'tensao', 'maquina_servico_bling_id'].map((k) => f.get(k)).join('|'); });
  ok(await campos() === 'nova|Bosch|GWS 850|220V|' && /OS 90001 do Bling/.test(await p.textContent('[data-teste=dados-da-os]')), '"Usar" preenche a máquina nova com os dados da OS: ' + await campos());
  if (PRINTS) await p.screenshot({ path: PRINTS + '/2026-12-24_maquinas-anteriores-6-so-bling-usada.png' });
  await p.click('[data-teste=outra-maquina], [data-teste=dados-da-os] button');
  ok(await campos() === 'nova|||null|' || await campos() === 'nova||||', '"É outra máquina" limpa tudo: ' + await campos());
  await abrir(1); await usar.click(); await p.waitForTimeout(100);
  ok(await campos() === 'nova|Bosch|GKS 190||77' || await campos() === 'nova|Bosch|GKS 190|null|77' , 'modelo com serviço no Bling já vem com o serviço: ' + await campos());
  ok(/OS 90091 do Bling/.test(await p.textContent('[data-teste=dados-da-os]')) && (await botao.textContent()).trim() === 'Máquinas anteriores', 'e a tela diz de qual OS veio');
  await p.click('[data-teste=trocar-maquina]'); await p.waitForTimeout(100);
  ok(await p.locator('[data-teste=dados-da-os]').count() === 0 && await p.inputValue('#modelo') === '', '"Trocar máquina" limpa os dados da OS');
  await p.fill('#modelo', 'GKS 190'); await p.click('[data-teste=achados-catalogo] button'); await p.waitForTimeout(100);
  ok(/: 1 deste modelo/.test(await botao.textContent()), 'escolhido na tabela do Bling, o botão também avisa');

  await p.setViewportSize({ width: 400, height: 800 }); await escolher('A', A); await p.waitForTimeout(300);
  await botao.click(); const c = await lista.boundingBox();
  ok(c.x >= 0 && c.x + c.width <= 400, 'no celular a relação cabe na tela');
  await lista.locator('button').first().click(); await p.waitForTimeout(100);
  const u = await usar.boundingBox(); ok(u && u.y >= 0 && u.y + u.height <= 800, 'no celular a página vai até a OS');
  ok(erros.length === 0, 'sem erro na página' + (erros[0] ? ': ' + erros[0] : ''));
  await b.close(); process.exit(falhas ? 1 : 0);
})();
