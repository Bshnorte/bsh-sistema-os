/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Hunter pedaço 2 (spec v0.8, 09/12/2026): nome padrão das máquinas antigas na loja,
// sugerido em lote, conferido e aplicado pelo gestor. Só no nosso banco.
// Pré-requisitos: Bling simulado conectado (telas-bling.cjs), gestor marcus.teste.
// Uso: node --env-file=.env.local testes/telas-padronizar.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
const OS = [
  { bling_id: 880001, numero: '90001', situacao_nome: 'Montar equipamento', equipamento: 'MARTELETE MAKITA 220V\n1 PUNHO' },
  { bling_id: 880002, numero: '90002', situacao_nome: 'Não aprovada', equipamento: 'furadeira de impacto gsb13re 127v' },
  { bling_id: 880003, numero: '90003', situacao_nome: 'Orçada', equipamento: 'ESMERILHADEIRA GWS 7-115 BOSCH 220V' },
  { bling_id: 880004, numero: '90004', situacao_nome: 'Sucata', equipamento: 'parafusadeira azul' },
  { bling_id: 880005, numero: '90005', situacao_nome: 'Finalizada', equipamento: 'MARTELETE GBH 2-24 D' },
  { bling_id: 880006, numero: '90006', situacao_nome: 'Finalizada sem conserto', equipamento: 'SERRA GDC 150' },
];
(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const ids = OS.map((o) => o.bling_id);
  await admin.from('os_bling_padrao').delete().in('os_bling_id', ids);
  await admin.from('os_bling_itens').delete().in('os_bling_id', ids);
  await admin.from('os_bling').delete().in('bling_id', ids);
  let r = await admin.from('os_bling').insert(OS);
  if (r.error) throw r.error;
  r = await admin.from('os_bling_itens').insert({ os_bling_id: 880001, tipo: 'servico', ordem: 1, produto_bling_id: 7005, nome: 'SERVIÇO DE MANUTENÇÃO MARTELETE HR2470 MAKITA' });
  if (r.error) throw r.error;

  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  ok(await p.isVisible('nav >> text=Hunter'), 'gestor vê "Hunter" no menu');
  await p.click('nav >> text=Hunter'); await p.waitForSelector('[data-teste=modo-modelo]');
  await p.click('text=Nome padrão das máquinas na loja'); await p.waitForSelector('[data-teste=padronizar]');
  const linha = (n) => p.locator(`tr[data-os="${n}"]`);
  ok(await linha('90001').count() === 1 && await linha('90002').count() === 1 && await linha('90003').count() === 1 && await linha('90004').count() === 1,
    'lista as máquinas na loja (Montar equipamento, Não aprovada, Orçada, Sucata)');
  ok(await linha('90005').count() === 0 && await linha('90006').count() === 0, 'Finalizada e Finalizada sem conserto ficam fora');
  const ordem = await p.locator('tr[data-os]').evaluateAll((l) => l.map((t) => t.dataset.os).filter((n) => n.startsWith('900')));
  ok(JSON.stringify(ordem) === JSON.stringify(['90001', '90003', '90002', '90004']), 'ordem pela prioridade do gestor: ' + ordem.join(', '));
  const nome = async (n) => (await linha(n).locator('td.nome-padrao').innerText()).trim();
  ok(await nome('90001') === 'Martelo HR2470 220V Makita' || /HR2470 220V Makita$/.test(await nome('90001')), 'pelo serviço do Bling: ' + await nome('90001'));
  ok(/GSB 13 RE 127V Bosch$/.test(await nome('90002')), 'pelo código no texto: ' + await nome('90002'));
  ok(await nome('90003') === 'Esmerilhadeira GWS 7-115 220V Bosch', 'lido do texto: ' + await nome('90003'));
  ok(await linha('90004').locator('input[aria-label=Modelo]').inputValue() === '' && await linha('90004').isVisible('text=sem modelo'), 'sem código: fica sem modelo, marcado');
  if (shots) await p.screenshot({ path: shots + '/padronizar.png', fullPage: true });

  // Corrige uma linha (1 toque na tensão e digita o modelo) e aplica tudo de uma vez.
  await linha('90004').locator('input[aria-label=Modelo]').fill('gsr 120-li');
  await linha('90004').locator('label:has-text("Bat.") input').check();
  await linha('90004').locator('label:has-text("Bosch") input').check();
  ok(await nome('90004') === 'Parafusadeira GSR 120-LI bateria Bosch', 'correção na própria linha: ' + await nome('90004'));
  await p.click('[data-teste=aplicar-todas]');
  await p.waitForSelector('.mensagem.ok');
  const { data: gravados } = await admin.from('os_bling_padrao').select('os_bling_id, funcao, modelo, tensao, marca, servico_bling_id, origem').in('os_bling_id', ids).order('os_bling_id');
  ok((gravados ?? []).length === 4, 'aplicou as 4 de uma vez');
  const g = Object.fromEntries((gravados ?? []).map((x) => [x.os_bling_id, x]));
  ok(g[880001]?.servico_bling_id === 7005 && g[880001]?.tensao === '220V' && g[880001]?.marca === 'Makita', 'gravou modelo, tensão, marca e o serviço do Bling');
  ok(g[880004]?.modelo === 'GSR 120-LI' && g[880004]?.tensao === 'bateria' && g[880004]?.origem === 'corrigido pelo gestor', 'a correção do gestor foi gravada como corrigida');
  const { data: os } = await admin.from('os_bling').select('equipamento').eq('bling_id', 880004).single();
  ok(os.equipamento === 'parafusadeira azul', 'texto original da OS não muda (nada no Bling)');
  await p.waitForTimeout(500);
  ok(await linha('90001').count() === 0, 'depois de aplicar, saem da lista "A conferir"');
  await p.locator('label:has-text("Já aplicadas") input').check();
  ok(await linha('90004').isVisible('text=aplicado'), 'aparecem em "Já aplicadas"');

  // Modelo gravado diferente do escrito na OS (22/12): o gestor escolhe e aplica.
  await admin.from('os_bling_padrao').update({ modelo: 'GBH 2-24 D', marca: 'Bosch', origem: 'serviço do Bling lançado na OS' }).eq('os_bling_id', 880001);
  await admin.from('os_bling').update({ equipamento: 'MARTELETE HR 2630 220V MAKITA' }).eq('bling_id', 880001);
  await admin.from('os_bling_padrao').update({ modelo: 'GSB 450', marca: 'Bosch', origem: 'serviço do Bling lançado na OS' }).eq('os_bling_id', 880003);
  await p.reload(); await p.waitForSelector('[data-teste=padronizar]');
  await p.locator('label:has-text("Modelo diferente") input').check();
  ok(await linha('90001').isVisible('text=quase certo') && await linha('90003').isVisible('text=só provável') && await linha('90002').count() === 0, 'lista só as diferentes, dizendo se é quase certo ou só provável');
  ok(/HR ?2630 220V Makita$/.test(await nome('90001')) && /GWS 7-115 220V Bosch$/.test(await nome('90003')), 'já vem com o modelo escrito na OS: ' + await nome('90001') + ' / ' + await nome('90003'));
  await linha('90003').locator('label:has-text("gravado") input').check();
  ok(/GSB 450/.test(await nome('90003')), '1 toque mantém o gravado');
  if (shots) await p.screenshot({ path: shots + '/padronizar-modelo.png', fullPage: true });
  await p.click('[data-teste=aplicar-todas]'); await p.waitForSelector('.mensagem.ok'); await p.waitForTimeout(500);
  const { data: conf } = await admin.from('os_bling_padrao').select('modelo, origem').in('os_bling_id', [880001, 880003]).order('os_bling_id');
  ok(/HR ?2630/.test(conf[0].modelo) && conf[1].modelo === 'GSB 450' && conf.every((c) => c.origem === 'corrigido pelo gestor'), 'grava a escolha do gestor, que não muda mais');
  ok(await linha('90001').count() === 0 && await linha('90003').count() === 0, 'conferidas saem da lista');

  // Vendedor não vê.
  const email = `vend.padrao.${Date.now()}@exemplo.com`;
  const { data: u } = await admin.auth.admin.createUser({ email, password: 'Vend-12345', email_confirm: true, user_metadata: { nome: 'Vendedor Padrao' } });
  const p2 = await (await browser.newContext()).newPage();
  await p2.goto(B + '/login'); await p2.fill('#email', email); await p2.fill('#senha', 'Vend-12345');
  await p2.click('button[type=submit]'); await p2.waitForURL(B + '/');
  ok(await p2.locator('nav >> text=Hunter').count() === 0, 'vendedor não vê "Hunter" no menu');
  await p2.goto(B + '/hunter/padronizar');
  ok(await p2.locator('[data-teste=padronizar]').count() === 0, 'vendedor que digita o endereço não abre a tela');
  const v = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  await v.auth.signInWithPassword({ email, password: 'Vend-12345' });
  const rv = await v.rpc('aplicar_padrao_os_bling', { p_itens: [{ os: 880005, funcao: 'X', modelo: 'Y' }] });
  ok(Boolean(rv.error), 'vendedor não aplica pelo banco: ' + (rv.error?.message ?? ''));
  const iv = await v.from('os_bling_padrao').insert({ os_bling_id: 880005, funcao: 'X', modelo: 'Y', aplicado_por: u.user.id });
  ok(Boolean(iv.error), 'ninguém grava direto na tabela');
  await admin.auth.admin.deleteUser(u.user.id).catch(() => {});

  await admin.from('os_bling_padrao').delete().in('os_bling_id', ids);
  await admin.from('os_bling_itens').delete().in('os_bling_id', ids);
  await admin.from('os_bling').delete().in('bling_id', ids);
  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
