/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Hunter pedaço 3 (spec v0.8, 09/12/2026): tela Peça / Máquina, só gestor.
// Lista sugestiva: "Usei esta peça" grava só no nosso banco (sem baixa, nada no Bling).
// Pré-requisito: gestor marcus.teste. Dados fictícios (modelo ZZT 9-99).
// Uso: node --env-file=.env.local testes/telas-hunter.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
const hoje = new Date();
const dataHa = (d) => new Date(hoje.getTime() - d * 86400000).toISOString().slice(0, 10);
const OS = [
  { bling_id: 881001, numero: '91001', situacao_nome: 'Montar equipamento', equipamento: 'MARTELETE ZZT 9-99 220V', total: 300, data: dataHa(60) },
  { bling_id: 881002, numero: '91002', situacao_nome: 'Orçada', equipamento: 'MARTELETE ZZT 9-99 220V', total: 150, data: dataHa(20) },
  { bling_id: 881003, numero: '91003', situacao_nome: 'Não aprovada', equipamento: 'MARTELETE ZZT 9-99 220V', total: 400, data: dataHa(90) },
  { bling_id: 881004, numero: '91004', situacao_nome: 'Sucata', equipamento: 'MARTELETE ZZT 9-99', total: 0, data: dataHa(400) },
  { bling_id: 881005, numero: '91005', situacao_nome: 'Finalizada', equipamento: 'MARTELETE ZZT 9-99 220V', total: 200, data: dataHa(10) },
  { bling_id: 881006, numero: '91006', situacao_nome: 'Orçada', equipamento: 'MARTELETE ZZT 9-99 127V', total: 500, data: dataHa(5) },
  { bling_id: 881007, numero: '91007', situacao_nome: 'Finalizada', equipamento: 'martelete zzt999 220v', total: 250, data: dataHa(700) },
  { bling_id: 881008, numero: '91008', situacao_nome: 'Orçada', equipamento: 'MARTELETE ZZQ 1-11 220V', total: 100, data: dataHa(30) },
];
const P = { A: ['ZZ-IND', 'INDUZIDO ZZT', 120], B: ['ZZ-EST', 'ESTATOR ZZT', 90], C: ['ZZ-ESC', 'ESCOVA ZZT', 15], Q: ['ZQ-X', 'INDUZIDO ZZQ', 200] };
const itens = [
  [881001, 'A'], [881001, 'B'],
  [881002, 'A'], [881002, 'B'], [881002, 'C'],
  [881003, 'C'],
  [881007, 'A'],
  [881008, 'Q'],
].map(([os, k], i) => ({ os_bling_id: os, tipo: 'peca', ordem: i + 1, codigo: P[k][0], nome: P[k][1], quantidade: 1, valor_unitario: P[k][2] }));
const padroes = [881001, 881002, 881003, 881004, 881005, 881006, 881008].map((id) => ({
  os_bling_id: id, funcao: 'Martelete', modelo: id === 881008 ? 'ZZQ 1-11' : 'ZZT 9-99', marca: 'Bosch',
  tensao: id === 881004 ? null : id === 881006 ? '127V' : '220V',
}));
(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const ids = OS.map((o) => o.bling_id);
  await admin.from('hunter_pecas_usadas').delete().in('os_bling_id', ids);
  await admin.from('os_bling_padrao').delete().in('os_bling_id', ids);
  await admin.from('os_bling_itens').delete().in('os_bling_id', ids);
  await admin.from('os_bling').delete().in('bling_id', ids);
  const { data: g } = await admin.from('usuarios').select('id').eq('email', 'marcus.teste@exemplo.com').single();
  for (const [t, linhas] of [['os_bling', OS], ['os_bling_itens', itens], ['os_bling_padrao', padroes.map((x) => ({ ...x, aplicado_por: g.id }))]]) {
    const r = await admin.from(t).insert(linhas);
    if (r.error) throw r.error;
  }

  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.click('nav >> text=Hunter'); await p.waitForSelector('[data-teste=modo-maquina]');
  ok(await p.locator('[data-teste=modo-peca]').count() === 1 && await p.locator('[data-teste=hunter-tipo]').count() === 0,
    'a tela começa só com os dois botões: Montar máquina e Peças');

  // Montar máquina: tipo genérico + tensão, sem modelo.
  await p.click('[data-teste=modo-maquina]'); await p.waitForSelector('[data-teste=hunter-tipo]');
  await p.click('[data-teste=hunter-tipo] a[data-tipo=martelete]'); await p.waitForSelector('[data-teste=hunter-tensao]');
  await p.click('[data-teste=hunter-tensao] a:has-text("220V")'); await p.waitForSelector('[data-teste=hunter-plano]');
  const bases = await p.locator('.bases a.base').evaluateAll((l) => l.map((t) => t.dataset.os));
  ok(bases[0] === '91008' && bases[1] === '91002', 'base = a mais barata entre todos os modelos do tipo: ' + bases.join(', '));
  ok(!bases.includes('91006') && !bases.includes('91004'), 'bases só da tensão escolhida (127V e sem tensão ficam fora)');
  ok(await p.locator('[data-teste=comprar] li[data-codigo="ZQ-X"]').count() === 1 && await p.locator('[data-teste=qtd-doadoras]').innerText() === '0',
    'doadoras só do mesmo modelo da base: ZZQ não tem outra, então comprar');
  if (shots) await p.screenshot({ path: shots + '/hunter-maquina-tipo.png', fullPage: true });
  await p.click('.bases a.base[data-os="91002"]'); await p.waitForURL(/base=881002/);
  ok(await p.locator('[data-teste=qtd-doadoras]').innerText() === '1' && await p.locator('.doacao[data-os="91004"]').count() === 1,
    'base ZZT: menor nº de doadoras (a sucata sem tensão cobre as 3 peças sozinha)');
  ok((await p.locator('[data-teste=economia]').innerText()).includes('225'), 'economia estimada = 120 + 90 + 15');
  if (shots) await p.screenshot({ path: shots + '/hunter-maquina.png', fullPage: true });
  await p.click('.doacao[data-os="91004"] li[data-codigo="ZZ-IND"] [data-teste=usei-peca]');
  await p.waitForSelector('.doacao.ja-usadas li[data-codigo="ZZ-IND"]');
  const { data: u2 } = await admin.from('hunter_pecas_usadas').select('destino_os_bling_id').eq('os_bling_id', 881004).eq('codigo', 'ZZ-IND').single();
  ok(u2?.destino_os_bling_id === 881002, 'peça tirada fica ligada à máquina que está sendo montada');
  ok(await p.locator('.doacao[data-os="91004"] li').count() === 2, 'a base passa a precisar só das 2 que faltam');
  await p.click('.bases a.base[data-os="91001"]'); await p.waitForURL(/base=881001/);
  const doa = await p.locator('.doacao[data-os]').evaluateAll((l) => l.map((t) => t.dataset.os));
  ok(JSON.stringify(doa) === JSON.stringify(['91003']), 'outra base: induzido já usado da sucata não volta; 91003 cobre as 2: ' + doa.join(', '));
  await p.click('.bases a.base[data-os="91002"]'); await p.waitForURL(/base=881002/);
  await p.click('.doacao.ja-usadas li[data-codigo="ZZ-IND"] [data-teste=desfazer-usei]');
  await p.waitForSelector('.doacao[data-os="91004"] li[data-codigo="ZZ-IND"]');
  ok(true, 'desfazer na máquina devolve a peça à doadora');

  // Peças: modelo + tensão (127V, 220V ou Ambos) + código.
  await p.click('[data-teste=modo-peca]'); await p.waitForSelector('[data-teste=hunter-peca]');
  ok(await p.locator('[data-teste=hunter-peca] input[name=tensao][value=""]').isChecked(), 'tensão já vem em "Ambos"');
  await p.fill('input[name=modelo]', 'zzt 9-99'); await p.fill('input[name=peca]', 'zz-ind');
  await p.click('[data-teste=hunter-peca] button[type=submit]'); await p.waitForSelector('[data-teste=hunter-doadoras]');
  const ordem = async () => p.locator('[data-teste=hunter-doadoras] tbody tr[data-os]').evaluateAll((l) => l.map((t) => t.dataset.os));
  let o = await ordem();
  ok(JSON.stringify(o) === JSON.stringify(['91006', '91003', '91004']), 'Ambos: onde o induzido NÃO foi orçado, na ordem do gestor: ' + o.join(', '));
  await p.locator('[data-teste=hunter-peca] label:has-text("220V") input').check();
  await p.click('[data-teste=hunter-peca] button[type=submit]'); await p.waitForURL(/tensao=220V/);
  o = await ordem();
  ok(JSON.stringify(o) === JSON.stringify(['91003', '91004']), '220V tira a 127V e mantém a sem tensão: ' + o.join(', '));
  ok(await p.locator('tr[data-os="91004"] >> text=tensão?').count() === 1, 'máquina sem tensão leva o aviso "tensão?"');
  ok(await p.locator('tr[data-os="91003"] >> text=90 dias').count() === 1, 'mostra os dias parada');
  ok((await p.locator('[data-teste=hunter-peca] .chips-link a').allInnerTexts())[0]?.startsWith('INDUZIDO ZZT'), 'sem o código: peças mais usadas do modelo em 1 toque');
  if (shots) await p.screenshot({ path: shots + '/hunter-peca.png', fullPage: true });
  await p.click('tr[data-os="91003"] [data-teste=usei-peca]');
  await p.waitForSelector('.linha-usada[data-os="91003"]');
  ok(!(await ordem()).includes('91003'), '"Usei esta peça" tira a OS da lista');
  await p.click('.linha-usada[data-os="91003"] [data-teste=desfazer-usei]');
  await p.waitForSelector('[data-teste=hunter-doadoras] tr[data-os="91003"]');
  ok(true, 'desfazer volta a sugerir');
  const { data: osDepois } = await admin.from('os_bling').select('situacao_nome').eq('bling_id', 881004).single();
  ok(osDepois.situacao_nome === 'Sucata', 'nada muda na OS (sem baixa, nada no Bling)');

  // Vendedor não usa.
  const email = `vend.hunter.${Date.now()}@exemplo.com`;
  await admin.auth.admin.createUser({ email, password: 'Vend-12345', email_confirm: true, user_metadata: { nome: 'Vendedor Hunter' } });
  const p2 = await (await browser.newContext()).newPage();
  await p2.goto(B + '/login'); await p2.fill('#email', email); await p2.fill('#senha', 'Vend-12345');
  await p2.click('button[type=submit]'); await p2.waitForURL(B + '/');
  ok(await p2.locator('nav >> text=Hunter').count() === 0, 'vendedor não vê "Hunter" no menu');
  await p2.goto(B + '/hunter?modo=peca&modelo=ZZT%209-99');
  ok(await p2.locator('[data-teste=hunter-peca]').count() === 0, 'vendedor que digita o endereço não abre a tela');
  const v = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  await v.auth.signInWithPassword({ email, password: 'Vend-12345' });
  const r1 = await v.rpc('marcar_peca_usada', { p_os: 881003, p_codigo: 'ZZ-IND', p_usada: true });
  const r2 = await v.rpc('hunter_pecas_do_modelo', { p_modelo: 'ZZT 9-99' });
  ok(Boolean(r1.error) && Boolean(r2.error), 'vendedor não marca peça nem lê a lista pelo banco');

  await admin.from('hunter_pecas_usadas').delete().in('os_bling_id', ids);
  await admin.from('os_bling_padrao').delete().in('os_bling_id', ids);
  await admin.from('os_bling').delete().in('bling_id', ids);
  await browser.close();
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
