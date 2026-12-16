/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Chavinha (gestor, 16/12/2026): roda o componente de verdade com banco FALSO (stub.cjs).
// Caso real do gestor: "Janderson, por que o porta-escovas da 98767 foi solicitado? Ele está danificado?"
// Ver montar.mjs para como rodar. Uso: node testes/chavinha-tela/teste.cjs [pasta-prints]
const PRINTS = process.argv[2];
const B = process.env.BASE_URL || 'http://127.0.0.1:8766';
(async () => {
  let falhas = 0; const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } });
  const p = await ctx.newPage();
  const erros = []; p.on('pageerror', (e) => erros.push(e.message));
  const foto = async (n) => { if (PRINTS) await p.screenshot({ path: `${PRINTS}/${n}.png` }); };
  const como = async (u) => { await p.goto(`${B}/index.html?eu=${u}`); await p.waitForSelector('[data-teste=chavinha-botao], [data-teste=chavinha-trava]'); await p.waitForTimeout(400); };

  await p.goto(`${B}/index.html`); await p.evaluate(() => localStorage.clear());
  await como('G');
  ok(await p.isVisible('[data-teste=chavinha-botao]'), 'mascote no canto da tela');
  ok(!(await p.isVisible('[data-teste=chavinha-contador]')), 'sem mensagens: sem contador');
  await p.click('[data-teste=chavinha-botao]'); await p.waitForSelector('[data-teste=chavinha-painel]');
  await p.waitForSelector('[data-teste=chavinha-escrever] .chv-chips button');
  await p.fill('[data-teste=chavinha-texto]', 'Janderson, por que o porta-escovas da 98767 foi solicitado? Ele está danificado?');
  await p.waitForTimeout(200);
  ok((await p.locator('[data-teste=chavinha-escrever] button.pessoa.ativo').innerText()) === 'Janderson', '"Janderson," no começo escolhe a pessoa sozinho');
  ok((await p.innerText('[data-teste=chavinha-os]')).includes('98767'), 'OS 98767 reconhecida no texto');
  ok(await p.isVisible('[data-teste=chavinha-opcoes]'), 'termina com "?": vira pergunta e mostra respostas de um toque');
  await p.fill('[data-teste=chavinha-opcoes]', 'Danificado; Desgaste normal; Engano, cancelar');
  await p.click('button.nivel.n-urgente');
  await foto('1-gestor-escrevendo');
  await p.click('[data-teste=chavinha-enviar]'); await p.waitForTimeout(400);
  ok((await p.locator('[data-teste=chavinha-cartao]').count()) === 1, 'enviada aparece em Enviadas');
  ok((await p.innerText('[data-teste=chavinha-cartao]')).includes('Sem resposta'), 'fica "Sem resposta" até o técnico responder');

  // Crítico para o setor Oficina
  await p.locator('[data-teste=chavinha-escrever] .chv-chips button', { hasText: 'Oficina' }).click();
  await p.click('button.nivel.n-critico');
  await p.fill('[data-teste=chavinha-texto]', 'Cliente chegando para retirar a OS 95016 agora, ela está pronta?');
  await p.click('[data-teste=chavinha-enviar]'); await p.waitForTimeout(400);

  // Técnico: tela TRAVADA pelo crítico
  await como('J');
  ok(await p.isVisible('[data-teste=chavinha-trava]'), 'técnico: crítico TRAVA a tela');
  let clicou = true; try { await p.click('#botao-da-tela', { timeout: 800 }); } catch { clicou = false; }
  ok(!clicou, 'com a trava, não dá para usar a tela de baixo');
  await foto('2-tecnico-tela-travada');
  await p.locator('[data-teste=chavinha-trava-resposta]').first().click(); await p.waitForTimeout(500);
  ok(!(await p.isVisible('[data-teste=chavinha-trava]')), 'respondeu com um toque: a tela destrava');
  ok(await p.isVisible('[data-teste=chavinha-lembretes]'), 'pergunta normal/urgente sem resposta aparece como lembrete');
  ok((await p.innerText('[data-teste=chavinha-contador]')) === '1', 'contador vermelho: 1 sem resposta');
  await foto('3-tecnico-lembrete');
  await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(400);
  const cartao = p.locator('[data-teste=chavinha-cartao]', { hasText: 'porta-escovas' });
  const rapidas = await cartao.locator('[data-teste=chavinha-resposta-rapida]').allInnerTexts();
  ok(rapidas[0] === 'Danificado' && rapidas.includes('Desgaste normal'), 'respostas de um toque sugeridas pelo gestor');
  await foto('4-tecnico-painel');
  await cartao.locator('[data-teste=chavinha-resposta-rapida]', { hasText: 'Danificado' }).click(); await p.waitForTimeout(400);
  await p.click('[data-teste=chavinha-fechar]'); await p.waitForTimeout(300);
  ok(!(await p.isVisible('[data-teste=chavinha-lembretes]')) && !(await p.isVisible('.chv-botao.pendente')), 'técnico respondeu: some o lembrete e o mascote para de piscar');

  // Gestor: resposta chegou
  await como('G');
  ok((await p.innerText('[data-teste=chavinha-contador]')) === '2', 'gestor: contador mostra as 2 respostas novas');
  await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(400);
  const txt = await p.innerText('[data-teste=chavinha-lista]');
  ok(txt.includes('Danificado') && txt.includes('Respondida por Janderson'), 'gestor vê "Danificado" e quem respondeu');
  await foto('5-gestor-resposta');
  await p.locator('[data-teste=chavinha-abrir-os]').first().click(); await p.waitForTimeout(200);
  ok(await p.isVisible('[data-teste=resumo-falso]'), '"OS" na mensagem abre o resumo da OS por cima');
  await p.click('[data-teste=resumo-falso] button');
  await p.fill('.chv-filtros input', '98767'); await p.waitForTimeout(700);
  ok((await p.locator('[data-teste=chavinha-cartao]').count()) >= 1, 'busca pelo número da OS');

  // Print colado com Ctrl+V (gestor, 16/12): vai para a Patricia, sem texto
  const colar = async (seletor) => p.evaluate(async (sel) => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 200; const g = c.getContext('2d');
    g.fillStyle = '#0b5cad'; g.fillRect(0, 0, 320, 200); g.fillStyle = '#fff'; g.font = '28px sans-serif'; g.fillText('PRINT DE TESTE', 40, 110);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'print.png', { type: 'image/png' }));
    const alvo = document.querySelector(sel); alvo.focus();
    alvo.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, seletor);
  await p.fill('.chv-filtros input', '');
  await p.locator('[data-teste=chavinha-escrever] button.pessoa', { hasText: 'Patricia' }).click();
  await colar('[data-teste=chavinha-texto]');
  await p.waitForSelector('[data-teste=chavinha-previas] img');
  ok(await p.isVisible('[data-teste=chavinha-previas] img'), 'Ctrl+V cola o print na mensagem (miniatura)');
  ok((await p.inputValue('[data-teste=chavinha-texto]')) === '', 'colar imagem não suja o texto');
  await foto('6-gestor-colou-print');
  await p.click('[data-teste=chavinha-enviar]'); await p.waitForTimeout(600);
  ok(await p.isVisible('[data-teste=chavinha-cartao] [data-teste=chavinha-imagens] img'), 'print aparece na conversa enviada');
  await como('P');
  await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(600);
  const cp = p.locator('[data-teste=chavinha-cartao]', { hasText: 'Imagem' });
  ok((await cp.innerText()).includes('Marcus'), 'Patricia vê o nome de quem mandou');
  ok(await cp.locator('[data-teste=chavinha-imagens] img').isVisible(), 'Patricia vê o print');
  await cp.locator('.chv-mini').click(); await p.waitForTimeout(200);
  ok(await p.isVisible('[data-teste=chavinha-ampliada] img'), 'toque no print amplia');
  await foto('7-patricia-print-ampliado');
  await p.click('[data-teste=chavinha-ampliada]');
  await colar('[data-teste=chavinha-responder]');
  await p.waitForSelector('[data-teste=chavinha-cartao] [data-teste=chavinha-previas] img');
  await cp.locator('[data-teste=chavinha-responder]').fill('segue o meu');
  await cp.locator('[data-teste=chavinha-responder]').press('Enter'); await p.waitForTimeout(600);
  ok((await p.locator('.chv-resp [data-teste=chavinha-imagens] img').count()) === 1, 'resposta com print colado');
  await foto('8-patricia-respondeu-com-print');
  await como('G');
  await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(400);

  // Pendências do gestor agrupadas
  await p.fill('.chv-filtros input', ''); await p.click('[data-teste=chavinha-filtro-pendencias]'); await p.waitForTimeout(500);
  ok((await p.locator('[data-teste=chavinha-cartao]').count()) === 0, 'tudo respondido: nenhuma pendência');
  ok(erros.length === 0, 'sem erro na página' + (erros.length ? ': ' + erros.join(' | ') : ''));
  await b.close();
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK');
  process.exit(falhas ? 1 : 0);
})();
