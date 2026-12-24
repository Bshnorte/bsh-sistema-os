/* eslint-disable @typescript-eslint/no-require-imports */
// Atendimento (Marcus, 21/12/2026): quem está entregando (só nome e telefone) na
// própria tela, salvo como contato do cliente e destino das mensagens da OS;
// máquinas que o cliente já trouxe na coluna lateral, tocar carrega no atendimento.
// Pré-requisitos: banco local, next start com o Bling simulado conectado
// (testes/telas-bling.cjs), gestor marcus.teste@exemplo.com / Gestor-12345.
// Uso: node --env-file=.env.local testes/telas-pessoa-contato.cjs [pasta-prints]
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const nome = 'Contato Tela ' + (Date.now() % 100000);
  const { data: cli, error: e1 } = await admin.from('clientes').insert({ nome, celular: '92981110000' }).select('id').single();
  if (e1) throw e1;
  const { data: maqs, error: e2 } = await admin.from('maquinas').insert([
    { cliente_id: cli.id, marca: 'Makita', modelo: 'HR2470', tipo: 'Martelete', tensao: '220V', sem_serie: false, numero_serie: 'PC' + Date.now() % 100000, servico_bling_id: 7001 },
    { cliente_id: cli.id, marca: 'Bosch', modelo: 'GWS 850', tipo: 'Esmerilhadeira', tensao: '127V', sem_serie: true, servico_bling_id: 7002 },
  ]).select('id, modelo');
  if (e2) throw e2;
  const hr = maqs.find((m) => m.modelo === 'HR2470');

  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.goto(B + '/?cliente=' + cli.id, { waitUntil: 'networkidle' });

  // Botão "Máquinas anteriores": fechado, como se fosse máquina nova. A relação só destaca no histórico;
  // aqui o cliente não tem histórico do Bling na tela, então o clique já usa a máquina.
  const usarAnterior = async (modelo) => {
    await p.click('[data-teste=maquinas-anteriores]');
    await p.click(`[data-teste=lista-anteriores] button:has-text("${modelo}")`);
    const usar = p.locator('[data-teste=usar-vista]');
    if (await usar.count()) await usar.click();
  };
  await p.waitForSelector('[data-teste=maquinas-anteriores]');
  ok(await p.locator('[data-teste=lista-anteriores]').count() === 0, 'a relação de máquinas começa fechada');
  ok(await p.inputValue('input[name=maquina_id]') === 'nova' && await p.isVisible('[data-teste=passo-maquina] [data-teste=campos-maquina]'), 'começa como máquina nova (campos em branco)');
  // Pessoa de contato
  ok(await p.isVisible('[data-teste=pessoa-contato]') && await p.isChecked('input[name=contato_os][value=""]'), 'Quem está entregando aparece na tela, começa no próprio cliente');
  if (shots) await p.screenshot({ path: shots + '/pessoa-contato-1-inicio.png', fullPage: true });

  await usarAnterior('HR2470');
  ok(await p.isVisible('[data-teste=maquina-usada] >> text=Makita HR2470') && await p.locator('[data-teste=passo-maquina] [data-teste=campos-maquina]').count() === 0,
    'usar uma máquina anterior carrega ela no atendimento');
  ok(await p.inputValue('input[name=maquina_id]') === hr.id, 'é exatamente a máquina escolhida');

  await p.fill('input[name=contato_novo_nome]', 'Joao Entregador');
  await p.fill('input[name=contato_novo_telefone]', '(92) 99111-2233');
  ok(await p.isChecked('input[name=contato_os][value=novo]'), 'digitar o nome já marca "Outra pessoa"');
  ok(await p.isChecked('input[name=mensagens_para_contato]'), 'as mensagens desta OS já vão para quem entregou');

  // Resto do mínimo para abrir
  await p.check('input[name=defeitos_rapidos][value="Não liga"]');
  await p.fill('#defeito_relatado', 'Parou');
  await p.click('[data-teste=condicao-tudo-bom]');
  const nenhum = p.locator('input[name=acessorios_nenhum]');
  if (await nenhum.count()) await nenhum.check();
  await p.locator('[data-teste=calendario-prazo] button.cal-dia:not([disabled])').nth(5).click();
  if (await p.locator('#servico_bling_id').count() && !(await p.inputValue('#servico_bling_id'))) {
    const outro = p.locator('[data-teste=servico-da-os] input, [name=valor_servico]');
    if (await outro.count()) await p.fill('[name=valor_servico]', '80,00').catch(() => {});
  }
  if (shots) await p.screenshot({ path: shots + '/pessoa-contato-2-preenchido.png', fullPage: true });
  await p.click('button[value=abrir]');
  await p.waitForURL(/[?&]salva=[0-9a-f-]{36}/, { waitUntil: 'networkidle', timeout: 30000 }).catch(async (e) => {
    console.log('ALERTAS', await p.locator('[role=alert]').allTextContents());
    if (shots) await p.screenshot({ path: shots + '/pessoa-contato-falha.png', fullPage: true });
    throw e;
  });
  const { data: pcs } = await admin.from('contatos_cliente').select('id, nome, telefone, entrega_maquina, recebe_mensagens').eq('cliente_id', cli.id);
  ok(pcs.length === 1 && pcs[0].nome === 'Joao Entregador' && pcs[0].telefone === '92991112233' && pcs[0].entrega_maquina && pcs[0].recebe_mensagens,
    'a pessoa ficou salva no cliente (uma vez só, mesmo com a gravação em duas passadas)');
  const { data: os1 } = await admin.from('ordens_servico').select('maquina_id, entregue_por_contato_id, mensagens_contato_id').eq('cliente_id', cli.id).neq('situacao', 'rascunho');
  ok(os1.length === 1 && os1[0].maquina_id === hr.id, 'a OS foi aberta na máquina escolhida na lateral');
  ok(os1[0].entregue_por_contato_id === pcs[0].id && os1[0].mensagens_contato_id === pcs[0].id, 'OS guarda quem entregou e quem recebe as mensagens');

  // Próxima OS: a pessoa aparece como opção, mas nada vem pré-marcado.
  await p.goto(B + '/?cliente=' + cli.id, { waitUntil: 'networkidle' });
  await p.waitForSelector('[data-teste=pessoa-contato]');
  ok(await p.isVisible('[data-teste=pessoa-contato] >> text=Joao Entregador · (92) 99111-2233'), 'na próxima OS a pessoa aparece como opção');
  ok(await p.isChecked('input[name=contato_os][value=""]'), 'nada pré-marcado: começa no próprio cliente (Marcus, 20/12)');
  // Telefone errado avisa
  await p.fill('input[name=contato_novo_nome]', 'Maria');
  await p.fill('input[name=contato_novo_telefone]', '1234');
  await usarAnterior('HR2470');
  await p.check('input[name=defeitos_rapidos][value="Não liga"]');
  await p.fill('#defeito_relatado', 'Parou');
  await p.click('[data-teste=condicao-tudo-bom]');
  if (await nenhum.count()) await nenhum.check();
  await p.locator('[data-teste=calendario-prazo] button.cal-dia:not([disabled])').nth(5).click();
  await p.click('button[value=abrir]');
  await p.waitForSelector('[role=alert]:has-text("Quem está entregando")', { timeout: 20000 }).catch(() => {});
  ok(await p.isVisible('[role=alert]:has-text("telefone com DDD")'), 'telefone incompleto: avisa e não abre');
  if (shots) await p.screenshot({ path: shots + '/pessoa-contato-3-proxima.png', fullPage: true });

  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
