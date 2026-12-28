/* eslint-disable @typescript-eslint/no-require-imports */
// Condição física com notas de 0 a 10 na tela de entrada de verdade, sem banco.
// Montar e servir como em teste.cjs; depois: node testes/novo-atendimento/condicao.cjs [pasta-prints]
const { chromium } = require('playwright');
const path = require('node:path');
const PRINTS = process.argv[2];
const B = process.env.BASE_URL || 'http://127.0.0.1:8765';
const FOTO = path.join(__dirname, '..', '..', 'public', 'logo-bshnorte.png');
(async () => {
  let falhas = 0; const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
  const erros = []; p.on('pageerror', (e) => erros.push(e.message));
  await p.goto(B + '/index.html'); await p.waitForSelector('[data-teste=condicao-fisica]');
  const C = p.locator('[data-teste=condicao-fisica]');
  const nota = (campo, v) => C.locator(`input[name=${campo}]`).and(p.locator(`input[value$=": ${v}"]`));
  const resumo = () => C.locator('[data-teste=condicao-resumo]').innerText();
  const marcadas = () => C.locator('input[type=radio]:checked').evaluateAll((l) => l.map((i) => i.value));
  const gravaria = () => p.evaluate(() => { const f = new FormData(document.querySelector('#form-entrada')); return [...f.entries()].filter(([k]) => k.startsWith('cond')).map(([k, v]) => k + '=' + v); });
  ok(await C.locator('[data-linha]').count() === 6 && await C.locator('input[type=radio]').count() === 6 * 13, '6 características, cada uma com 11 notas, N/A e Não avaliado');
  ok((await marcadas()).length === 0 && !/Média/.test(await resumo()), 'nada marcado ao abrir e sem média');
  if (PRINTS) await C.screenshot({ path: PRINTS + '/1-ao-abrir.png' });

  await p.fill('#nome', 'Cliente Teste'); await p.fill('#celular', '(92) 99999-0001');
  await p.fill('#modelo', 'QQ-123 teste'); await p.check('input[name=marca][value=Bosch]');
  await p.check('input[name=tensao][value="220V"]'); await p.fill('#defeito_relatado', 'não liga');
  await p.click('button[value=abrir]'); await p.waitForSelector('[data-teste=erro-abrir]');
  ok(/condição física \(carcaça, cabo e plugue, componentes metálicos externos, parafusos e fixações, limpeza e contaminação, conservação estética geral; nota, N\/A ou Não avaliado\)/.test(await p.textContent('[data-teste=erro-abrir]')), 'abrir a OS sem responder: avisa os 6 itens');

  await nota('cond_carcaca', 0).check();
  ok(/Média\s*0,0/.test(await resumo()) && /1 de 6 avaliadas/.test(await resumo()), 'um clique marca; nota zero vale como nota');
  await nota('cond_carcaca', 6).check(); ok((await marcadas()).join() === 'Carcaça: 6', 'outro clique troca a nota');
  await nota('cond_carcaca', 6).click(); ok((await marcadas()).length === 0, 'clicar de novo na mesma nota desmarca');

  await p.check('input[name=tensao][value=bateria]'); await p.waitForTimeout(150);
  ok((await marcadas()).join() === 'Cabo e plugue: N/A', 'máquina a bateria: cabo vira N/A sozinho');
  await p.check('input[name=tensao][value="220V"]'); await p.waitForTimeout(150);
  ok((await marcadas()).length === 0, 'voltou para 220 V: cabo fica em branco de novo');
  await nota('cond_cabo', 5).check(); await p.check('input[name=tensao][value=bateria]'); await p.waitForTimeout(150);
  ok((await marcadas()).join() === 'Cabo e plugue: 5', 'nota dada pelo atendente não é trocada pela tensão');
  await nota('cond_cabo', 'N/A').check(); await p.check('input[name=tensao][value="220V"]'); await p.waitForTimeout(150);
  ok((await marcadas()).join() === 'Cabo e plugue: N/A', 'N/A dado pelo atendente também fica');

  await nota('cond_carcaca', 7).check(); await nota('cond_metalicos', 'Não avaliado').check();
  await C.locator('input[value="Defeito: Parafusos ausentes"]').check();
  await p.click('[data-teste=condicao-tudo-bom]');
  ok((await marcadas()).length === 3, 'o botão rápido sozinho não preenche: espera a confirmação');
  if (PRINTS) await C.screenshot({ path: PRINTS + '/2-preenchimento-rapido.png' });
  await p.click('[data-teste=condicao-rapida] [data-nota="9"]');
  ok(JSON.stringify(await marcadas()) === JSON.stringify(['Carcaça: 7', 'Cabo e plugue: N/A', 'Componentes metálicos externos: Não avaliado', 'Limpeza e contaminação: 9', 'Conservação estética geral: 9']), 'preenchimento rápido só nos itens em branco, sem defeito marcado');
  await nota('cond_parafusos', 3).check();
  ok(/Média\s*7,0/.test(await resumo()) && /4 de 6 avaliadas · 1 N\/A · 1 não avaliada/.test(await resumo()) && /Completa/.test(await resumo()), 'média (7+3+9+9)/4 = 7,0, sem contar N/A e Não avaliado');
  ok(await C.locator('[data-teste=condicao-seguranca]').count() === 0, 'defeito comum não acende o alerta de segurança');
  await nota('cond_cabo', 10).check(); await C.locator('input[value="Defeito: Cabo remendado"]').check();
  ok(/cabo remendado/.test(await C.locator('[data-teste=condicao-seguranca]').innerText()), 'cabo remendado com nota 10: o alerta de segurança aparece');

  await p.setInputFiles('#form-entrada input[type=file]', FOTO); await C.locator('.condicao-fotos button').waitFor();
  ok(await C.locator('.condicao-fotos button').count() === 1 && await p.locator('[data-teste=fotos-esperando] li').count() === 1, 'a foto da entrada aparece na seção, sem enviar de novo');
  await C.locator('.condicao-fotos button').click(); ok(await p.isVisible('.condicao-ampliada'), 'tocar amplia'); await p.keyboard.press('Escape');
  ok(!(await p.isVisible('.condicao-ampliada')), 'Esc fecha');
  await p.fill('input[name=condicao_obs]', 'risco leve');
  const g = await gravaria();
  ok(JSON.stringify(g) === JSON.stringify(['cond_carcaca=Carcaça: 7', 'cond_cabo=Cabo e plugue: 10', 'cond_metalicos=Componentes metálicos externos: Não avaliado', 'cond_parafusos=Parafusos e fixações: 3', 'cond_limpeza=Limpeza e contaminação: 9', 'cond_estetica=Conservação estética geral: 9', 'condicao=Defeito: Cabo remendado', 'condicao=Defeito: Parafusos ausentes', 'condicao_obs=risco leve']), 'o formulário manda exatamente o que está na tela');
  await p.click('button[value=abrir]'); await p.waitForTimeout(200);
  ok(!/condição física/.test((await p.locator('[data-teste=erro-abrir]').textContent().catch(() => '')) ?? ''), 'respondida: não falta mais condição física');

  // Lugar: coluna da esquerda, abaixo do defeito (gestor, 27/12: "quero que permaneça no mesmo espaço")
  // com as colunas do histórico e do perfil do sistema, como no Atendimento de um cliente antigo.
  await p.evaluate(() => {
    const r = document.querySelector('#r'); const m = document.createElement('main'); const t = document.createElement('div');
    t.className = 'tela-atendimento com-historico com-perfil com-os'; m.append(t); r.before(m); r.className = 'coluna-principal';
    t.append(document.createElement('aside'), r, document.createElement('aside'));
  });
  for (const [w, h] of [[1920, 1000], [1440, 900], [1366, 768], [1280, 720], [1100, 768], [1024, 768], [360, 800]]) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(100);
    const m = await C.evaluate((c) => {
      const r = c.getBoundingClientRect(); const n = [...c.querySelectorAll('.linha-nota .notas')];
      const def = document.querySelector('#defeito_relatado').getBoundingClientRect();
      return { largura: Math.round(r.width), botao: Math.round(n[0].querySelector('label').getBoundingClientRect().width), umaLinha: n.every((x) => new Set([...x.querySelectorAll('label')].map((l) => Math.round(l.getBoundingClientRect().top))).size === 1),
        vaza: [...c.querySelectorAll('*')].some((e) => e.getBoundingClientRect().right > r.right + 1), abaixo: r.top > def.bottom && Math.abs(r.left - def.left) < 40, pagina: document.documentElement.scrollWidth - innerWidth };
    });
    ok(m.umaLinha && !m.vaza && m.abaixo && m.botao >= 19, `${w} px: 11 botões em uma linha, no lugar de sempre, nada vaza ${JSON.stringify(m)}`);
    if (PRINTS) await C.screenshot({ path: `${PRINTS}/3-largura-${w}.png` });
    if (PRINTS && w === 1440) await p.screenshot({ path: PRINTS + '/4-tela-inteira.png', fullPage: true });
  }
  // OS já aberta: só leitura
  const q = await b.newPage({ viewport: { width: 500, height: 900 }, deviceScaleFactor: 2 }); q.on('pageerror', (e) => erros.push(e.message));
  await q.goto(B + '/index.html#condicao-lida'); await q.waitForSelector('#nova .condicao-lida');
  const nova = await q.innerText('#nova'); const antiga = await q.innerText('#antiga');
  ok(/0 · péssima/.test(nova) && /N\/A/.test(nova) && /Não avaliado/.test(nova) && /Média 6,0 · 4 de 6 avaliadas · 1 N\/A · 1 não avaliada/.test(nova) && /carcaça trincada ou quebrada/.test(nova), 'OS aberta: notas, N/A, Não avaliado, média, defeito e segurança');
  ok(antiga.includes('Carcaça: Riscada · Cabo: Bom · Partes metálicas: Oxidadas · Estado geral: Regular') && /Avaliação antiga, sem nota/.test(antiga) && !/Média|\d/.test(antiga), 'OS antiga: como foi gravada, sem número nenhum');
  ok(await q.locator('input, button').count() === 0, 'OS aberta não tem nada para mudar');
  if (PRINTS) await q.screenshot({ path: PRINTS + '/5-os-aberta-e-antiga.png', fullPage: true });
  ok(erros.length === 0, 'sem erro no navegador ' + erros.join(' | '));
  await b.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
