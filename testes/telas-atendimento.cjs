/* eslint-disable @typescript-eslint/no-require-imports */
// Teste de telas do pedaço 3 (Playwright): nova OS a partir da ficha,
// taxa na tela, ciência que libera "Abrir OS", foto por arquivo que
// continua lá depois de fechar o navegador, dispensa e desistência.
// Pré-requisito: conta gestor marcus.teste@exemplo.com / Gestor-12345,
// servidor rodando (next build && next start) e base limpa
// (testes/limpar-clientes-local.sh).
// Uso: node testes/telas-atendimento.cjs /pasta/para/prints
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Sem rascunho na tela (gestor, 08/12): a OS só é gravada em "Abrir OS". Este teste
// cobre a tela de uma OS já gravada e ainda editável, então cria esse estado direto no banco.
async function rascunhoDeTeste(clienteId, modelo) {
  const { data: m } = await admin.from('maquinas').select('id').eq('cliente_id', clienteId).eq('modelo', modelo)
    .order('criado_em', { ascending: false }).limit(1).single();
  const { data: ja } = await admin.from('ordens_servico').select('id').eq('maquina_id', m.id).eq('situacao', 'rascunho').limit(1).maybeSingle();
  if (ja) return ja.id;
  const { data: u } = await admin.from('usuarios').select('id').limit(1).single();
  const { data: o, error } = await admin.from('ordens_servico')
    .insert({ cliente_id: clienteId, maquina_id: m.id, criado_por: u.id, atualizado_por: u.id }).select('id').single();
  if (error) throw error;
  return o.id;
}
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2] || '/tmp';
const suf = String(Date.now()).slice(-7);

(async () => {
  const browser = await chromium.launch();
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) process.exitCode = 1; };
  const entrar = async (ctx) => {
    const p = await ctx.newPage();
    await p.goto(B + '/login');
    await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
    await p.click('button[type=submit]'); await p.waitForURL(B + '/');
    return p;
  };
  const foto = path.join(shots, 'foto-teste.jpg');
  fs.writeFileSync(foto, Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64'));

  let ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
  let p = await entrar(ctx);
  try {
    // Cliente e máquina
    await p.goto(B + '/clientes/novo?termo=9296' + suf);
    await p.fill('#nome', 'Ana Teste Atendimento');
    await p.click('button:has-text("Cadastrar cliente")');
    await p.waitForURL(/clientes\/[0-9a-f-]{36}/);
    const urlCliente = p.url().split('?')[0];
    await p.goto(urlCliente + '/maquinas/nova', { waitUntil: 'networkidle' });
    await p.check('input[name=marca][value=Makita]');
    await p.fill('#modelo', 'HR2470'); await p.fill('#numero_serie', 'TELA-' + suf);
    await p.check('input[name=tensao][value="220V"]');
    // Cadastrar a máquina e já abrir o atendimento (um clique)
    await p.click('[data-teste=cadastrar-e-abrir]');
    await p.waitForURL(/[?&]cliente=[0-9a-f-]{36}/, { waitUntil: 'networkidle' });
    const clienteId = urlCliente.match(/clientes\/([0-9a-f-]{36})/)[1];
    const urlOs = B + '/?os=' + await rascunhoDeTeste(clienteId, 'HR2470');
    await p.goto(urlOs, { waitUntil: 'networkidle' });
    ok(await p.isVisible('text=Rascunho'), 'cadastrar a máquina já abre a nova OS como rascunho');
    ok(await p.isVisible('text=Ana Teste Atendimento') && await p.isVisible('text=HR2470'), 'tela única mostra cliente e máquina no topo');

    // Taxa calculada na tela (CA-08); o normal é ter taxa, sem caixa para marcar (gestor, 07/12)
    await p.selectOption('#servico_bling_id', 'outro'); await p.fill('#valor_servico', '95,00');
    ok(await p.isVisible('.taxa >> text=R$ 70,00'), 'mão de obra R$ 95,00 mostra taxa R$ 70,00 (CA-08)');
    ok(await p.locator('input[name=ciencia]').count() === 0 && await p.isVisible('[data-teste=taxa-padrao]'), 'taxa já vem aplicada, sem caixa de ciência para marcar');
    await p.click('button[value=abrir]');
    await p.waitForSelector('text=Para abrir a OS falta:');
    ok(await p.isVisible('text=defeito relatado') && await p.isVisible('text=Rascunho'), 'abrir com campos faltando diz o que falta (e a OS continua rascunho)');
    await p.selectOption('#servico_bling_id', 'outro'); await p.fill('#valor_servico', '95,00');

    // Preenche
    await p.check('input[name=defeitos_rapidos][value="Não liga"]');
    await p.fill('#defeito_relatado', 'Parou depois de cair');
    await p.click('[data-teste=condicao-tudo-bom]'); await p.click('[data-teste=condicao-rapida] [data-nota="9"]'); await p.check('input[name=cond_carcaca][value="Carcaça: 2"]');
    const accVisiveis = await p.locator('[data-teste=acessorios-maquina] input[name^=acc_]:not([name$=_qtd]):not([name=acc_outro_texto])').evaluateAll((l) => l.map((e) => e.name));
    ok(JSON.stringify(accVisiveis) === JSON.stringify(['acc_punho', 'acc_limitador', 'acc_mandril_adaptador', 'acc_outro']) &&
      await p.isVisible('[data-teste=grupo-maquina] >> text=Martelete'),
      'martelete: só os acessórios do martelete (Punho, Limitador, Mandril adaptador) + Outro; sem maleta, broca, bateria: ' + accVisiveis);
    await p.check('input[name=acc_punho]');
    await p.check('input[name=acc_limitador]');

    // CA-13: foto por arquivo
    await p.check('input[name=categoria_foto][value=maquina]');
    await p.setInputFiles('input[data-teste=arquivo-foto]', foto);
    await p.waitForSelector('[data-teste=fotos-esperando] img');
    ok(await p.locator('.grade-fotos:not([data-teste=fotos-esperando]) img').count() === 0, 'foto do rascunho só sobe ao salvar (gestor, 07/12)');

    ok(!(await p.isDisabled('button[value=abrir]')), 'com a taxa calculada, "Abrir OS" já está liberado (nenhum clique a mais)');
    await p.screenshot({ path: shots + '/a1-atendimento.png', fullPage: true });
    await p.click('button[value=abrir]');
    await p.waitForURL(/[?&]salva=[0-9a-f-]{36}/, { waitUntil: 'networkidle' });
    ok(await p.isVisible('[data-teste=os-salva] >> text=HR2470'), 'OS salva: confirmação com a máquina e tela limpa');
    await p.goto(urlOs);
    await p.waitForSelector('.grade-fotos img');
    ok(true, 'foto escolhida no rascunho subiu ao salvar (CA-13)');
    ok(await p.isVisible('text=Aberta, aguardando Bling'), 'OS aberta fica aguardando o Bling');
    ok(await p.isVisible('text=Cliente informado e de acordo com a taxa'), 'ao abrir, o aviso da taxa fica registrado no histórico (quem, quando e quanto)');
    ok(await p.isVisible('text=Limitador de profundidade'), 'acessórios do grupo ficam registrados');
    await p.screenshot({ path: shots + '/a2-aberta.png', fullPage: true });

    // CA-13: continua lá depois de fechar o navegador
    await ctx.close();
    ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    p = await entrar(ctx);
    await p.goto(urlOs);
    await p.waitForSelector('.grade-fotos img');
    ok(await p.locator('.grade-fotos img').count() > 0, 'foto continua ligada à OS depois de fechar o navegador (CA-13)');
    ok(await p.isDisabled('#defeito_relatado'), 'OS aberta fica só para leitura');

    // CA-10: dispensa com motivo
    await p.goto(B + '/?os=' + await rascunhoDeTeste(clienteId, 'HR2470'), { waitUntil: 'networkidle' });
    await p.selectOption('#servico_bling_id', 'outro'); await p.fill('#valor_servico', '150');
    ok(await p.isVisible('.taxa >> text=R$ 105,00'), 'mão de obra R$ 150 mostra taxa R$ 105,00 (CA-08)');
    await p.click('summary:has-text("Retirar taxa")');
    await p.click('button[value=dispensar]');
    await p.waitForSelector('text=Para retirar a taxa, escreva o motivo.');
    ok(true, 'sem motivo não dispensa (CA-10)');
    await p.click('summary:has-text("Retirar taxa")');
    await p.fill('#motivo_dispensa', 'Cliente de muitos anos');
    await p.click('button[value=dispensar]');
    await p.waitForSelector('text=Taxa retirada. O motivo ficou registrado.');
    ok(await p.isVisible('text=Motivo: Cliente de muitos anos'), 'dispensa mostra quem dispensou e o motivo (CA-10)');
    ok(!(await p.isDisabled('button[value=abrir]')), 'com a taxa dispensada, não precisa de ciência');

    // CA-11: desistência
    await p.goto(B + '/?os=' + await rascunhoDeTeste(clienteId, 'HR2470'), { waitUntil: 'networkidle' });
    await p.selectOption('#servico_bling_id', 'outro'); await p.fill('#valor_servico', '100');
    await p.click('summary:has-text("Cliente não aceitou a taxa")');
    await p.fill('#motivo_desistencia', 'Achou caro');
    await p.click('button[value=desistir]');
    await p.waitForSelector('text=Nenhuma OS vai ao Bling.');
    ok(await p.isVisible('.sit.s-recus >> text=Desistiu na entrada'), 'cliente que não aceita fica como "desistiu na entrada" (CA-11)');
    await p.screenshot({ path: shots + '/a3-desistiu.png', fullPage: true });

    // Ficha do cliente lista os atendimentos
    await p.goto(urlCliente);
    await p.click('.maquina-item:has-text("HR2470") summary');
    ok((await p.locator('.maquina-item:has-text("HR2470") a[href^="/?os="]').count()) === 2, 'ficha do cliente lista os 2 atendimentos da máquina (aberto e desistido)');
    await p.screenshot({ path: shots + '/a4-ficha.png', fullPage: true });
  } catch (e) {
    console.error(e);
    await p.screenshot({ path: shots + '/a-erro.png', fullPage: true }).catch(() => {});
    process.exitCode = 1;
  }
  await browser.close();
})();
