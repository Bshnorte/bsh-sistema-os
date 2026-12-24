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
  ok((await p.locator('[data-teste=chavinha-escrever] .chv-chips button', { hasText: 'Oficina' }).count()) === 0, 'sem setores: só nomes no Para (gestor, 17/12)');
  ok((await p.locator('button.nivel').count()) === 1, 'nível: só o botão Crítico (sem marcar vai normal)');
  await foto('1-gestor-escrevendo');
  await p.click('[data-teste=chavinha-enviar]'); await p.waitForTimeout(400);
  ok((await p.locator('[data-teste=chavinha-cartao]').count()) === 1, 'enviada aparece em Em aberto');
  ok(await p.locator('[data-teste=chavinha-grupo-esperando] [data-teste=chavinha-cartao]').count() === 1, 'fica em "Esperando os outros"');
  ok((await p.innerText('[data-teste=chavinha-cartao]')).includes('Sem resposta'), 'fica "Sem resposta" até o técnico responder');

  // Crítico para o Janderson (pelo nome)
  await p.locator('[data-teste=chavinha-escrever] button.pessoa', { hasText: 'Janderson' }).click();
  await p.click('[data-teste=chavinha-critico]');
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
  ok(rapidas[0] === 'Sim' && rapidas.includes('Não'), 'termina com "?": respostas de um toque Sim/Não');
  await foto('4-tecnico-painel');
  await cartao.locator('[data-teste=chavinha-resposta-rapida]', { hasText: 'Não' }).click(); await p.waitForTimeout(400);
  await p.click('[data-teste=chavinha-fechar]'); await p.waitForTimeout(300);
  ok(!(await p.isVisible('[data-teste=chavinha-lembretes]')) && !(await p.isVisible('.chv-botao.pendente')), 'técnico respondeu: some o lembrete e o mascote para de piscar');

  // Gestor: resposta chegou
  await como('G');
  ok((await p.innerText('[data-teste=chavinha-contador]')) === '2', 'gestor: contador mostra as 2 respostas novas');
  await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(400);
  const txt = await p.innerText('[data-teste=chavinha-lista]');
  ok(txt.includes('Não') && txt.includes('Respondida por Janderson'), 'gestor vê a resposta e quem respondeu');
  await foto('5-gestor-resposta');
  await p.locator('[data-teste=chavinha-abrir-os]').first().click(); await p.waitForTimeout(200);
  ok(await p.isVisible('[data-teste=resumo-falso]'), '"OS" na mensagem abre o resumo da OS por cima');
  await p.click('[data-teste=resumo-falso] button');
  await p.fill('[data-teste=chavinha-busca]', '98767'); await p.waitForTimeout(700);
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
  await p.fill('[data-teste=chavinha-busca]', '');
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

  // Em aberto e Histórico (pedaço 1, gestor 24/12/2026)
  const n = async () => p.locator('[data-teste=chavinha-cartao]').count();
  const esc = p.locator('[data-teste=chavinha-cartao]', { hasText: 'porta-escovas' });
  ok(await p.locator('[data-teste=chavinha-grupo-comvoce] [data-teste=chavinha-cartao]', { hasText: 'porta-escovas' }).count() === 1, 'respondido não sai da frente: fica com quem perguntou');
  const antes = await n();
  ok((await p.innerText('[data-teste=chavinha-aba-abertas]')) === `Em aberto (${antes})`, 'a aba mostra o total em aberto');
  await foto('9-gestor-em-aberto');
  await esc.locator('[data-teste=chavinha-resolvido]').click(); await p.waitForTimeout(500);
  ok((await n()) === antes - 1 && (await esc.count()) === 0, 'Resolvido tira o assunto da frente');
  await p.click('[data-teste=chavinha-aba-historico]'); await p.waitForTimeout(500);
  ok((await n()) === 1 && (await p.innerText('[data-teste=chavinha-cartao]')).includes('Resolvida por Marcus'), 'Histórico mostra só o resolvido e quem resolveu');
  await foto('10-gestor-historico');
  await p.fill('[data-teste=chavinha-busca]', 'escovas'); await p.waitForTimeout(50);
  ok(await p.isVisible('[data-teste=chavinha-buscando]'), 'Histórico: enquanto a busca não volta, mostra "Buscando…"');
  await p.waitForTimeout(700);
  ok(!(await p.isVisible('[data-teste=chavinha-buscando]')), 'Histórico: "Buscando…" some quando a lista chega');
  ok((await n()) === 1, 'Histórico: busca por palavra');
  await p.fill('[data-teste=chavinha-busca]', 'nada disso'); await p.waitForTimeout(700);
  ok(await p.isVisible('[data-teste=chavinha-vazio]'), 'Histórico: busca sem resultado avisa');
  await p.fill('[data-teste=chavinha-busca]', ''); await p.waitForTimeout(500);
  await p.locator('[data-teste=chavinha-pessoas] button', { hasText: 'Patricia' }).click(); await p.waitForTimeout(400);
  ok((await n()) === 0, 'Histórico: filtro por pessoa');
  await p.locator('[data-teste=chavinha-pessoas] button', { hasText: 'Janderson' }).click(); await p.waitForTimeout(400);
  ok((await n()) === 1, 'Histórico: troca de pessoa');
  await p.click('[data-teste=chavinha-reabrir]'); await p.waitForTimeout(600);
  ok((await n()) === antes && (await esc.innerText()).includes('Reabriu o assunto'), 'Reabrir devolve para Em aberto e deixa escrito');
  // Teclado: escrever e enviar sem usar o mouse, também a partir do Histórico
  await p.click('[data-teste=chavinha-aba-historico]'); await p.waitForTimeout(300);
  await p.click('[data-teste=chavinha-texto]'); await p.keyboard.type('Neto, chegou o rolamento?'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
  ok((await n()) === antes + 1 && (await p.locator('[data-teste=chavinha-aba-abertas].ativo').count()) === 1, 'digitar e Enter envia; a tela volta para Em aberto');

  // Assunto respondido há dias e nunca encerrado: grupo recolhido
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('chv_falso')); const v = new Date(Date.now() - 6 * 86400000).toISOString();
    s.msgs.push({ id: 'velha', fio_id: null, autor_id: 'G', para_usuario_id: 'N', para_setor_id: null, nivel: 'normal', texto: 'Assunto antigo já respondido', anexos: [], criado_em: v, recebido_em: v, recebido_por: 'N', resolvido_em: null });
    s.msgs.push({ id: 'velha2', fio_id: 'velha', autor_id: 'N', nivel: 'normal', texto: 'Já fiz', anexos: [], criado_em: v }); s.lidas.push('velha2|G');
    const x = new Date(Date.now() - 2 * 3600000).toISOString();
    s.msgs.push({ id: 'alheia', fio_id: null, autor_id: 'P', para_usuario_id: 'N', para_setor_id: null, nivel: 'normal', texto: 'Neto, ligou para o cliente?', anexos: [], criado_em: x, recebido_em: null, resolvido_em: null });
    localStorage.setItem('chv_falso', JSON.stringify(s)); });
  await como('G'); await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(500);
  ok((await p.innerText('[data-teste=chavinha-falta-encerrar] summary')).includes('(1)') && !(await p.getByText('Assunto antigo já respondido').isVisible()), 'antigos respondidos ficam recolhidos em "falta encerrar"');
  ok((await p.innerText('[data-teste=chavinha-grupo-foradoprazo]')).includes('ligou para o cliente'), 'gestor vê o que passou do prazo entre outras pessoas');
  await p.click('[data-teste=chavinha-falta-encerrar] summary'); await foto('11-falta-encerrar');
  await p.locator('[data-teste=chavinha-falta-encerrar] [data-teste=chavinha-resolvido]').click(); await p.waitForTimeout(500);
  ok((await p.locator('[data-teste=chavinha-falta-encerrar]').count()) === 0, 'um toque encerra o antigo');
  await como('N'); await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(400);
  ok((await p.locator('[data-teste=chavinha-aba-todas]').count()) === 0, 'vendedor não tem a aba Todas');

  // Celular
  await p.setViewportSize({ width: 360, height: 740 }); await como('G'); await p.click('[data-teste=chavinha-botao]'); await p.waitForTimeout(500);
  const med = await p.evaluate(() => { const l = document.querySelector('[data-teste=chavinha-lista]'); const e = document.querySelector('[data-teste=chavinha-texto]').getBoundingClientRect(); return { lado: document.querySelector('.chv-painel').scrollWidth <= document.querySelector('.chv-painel').clientWidth, lista: l.scrollWidth <= l.clientWidth, alt: l.clientHeight, campo: e.bottom <= innerHeight }; });
  ok(med.lado && med.lista && med.campo && med.alt > 200, 'celular 360: sem corte, campo à vista, lista com espaço ' + JSON.stringify(med));
  await foto('12-celular');
  ok(erros.length === 0, 'sem erro na página' + (erros.length ? ': ' + erros.join(' | ') : ''));
  await b.close();
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO OK');
  process.exit(falhas ? 1 : 0);
})();
