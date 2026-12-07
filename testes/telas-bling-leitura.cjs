/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
// Pedaço 4 (parte 2) contra o Bling SIMULADO: busca e "Trazer do Bling" (CA-04),
// ligar cliente existente, tabela de serviços e retorno pela OS anterior (CA-12).
// Pré-requisitos: os mesmos de telas-bling.cjs (rodar ele antes, para conectar)
// e testes/limpar-clientes-local.sh.
// Uso: node --env-file=.env.local testes/telas-bling-leitura.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
(async () => {
  const browser = await chromium.launch();
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');

  // Serviços
  await p.goto(B + '/diagnostico?servicos=atualizar');
  ok((await p.textContent('[data-teste=resultado-servicos]')).includes('3 serviço(s)'), 'gestor atualiza a tabela de serviços do Bling');

  // CA-04: busca e traz do Bling
  await p.goto(B + '/clientes?termo=Fulano');
  const bling = p.locator('[data-teste=resultado-bling]');
  ok(await bling.locator('text=Fulano Teste da Silva').isVisible(), 'busca mostra cliente que só existe no Bling');
  if (shots) await p.screenshot({ path: shots + '/bling-busca.png', fullPage: true });
  await bling.locator('li:has-text("Fulano Teste da Silva") button').click();
  await p.waitForURL(/\/clientes\/[0-9a-f-]{36}/);
  ok(await p.isVisible('text=Cliente trazido do Bling.') && await p.isVisible('text=Ligado (ID 9001)'), 'Trazer do Bling cria a ficha ligada ao mesmo ID (CA-04)');
  const clienteId = p.url().match(/clientes\/([0-9a-f-]{36})/)[1];
  await p.goto(B + '/clientes?termo=Fulano');
  ok(await p.isVisible('text=já estão na base nova'), 'depois de trazido, não aparece de novo como "só no Bling"');
  await p.goto(B + '/clientes?termo=92991110001');
  ok(await p.locator('.lista-simples >> text=Fulano Teste da Silva').first().isVisible(), 'busca por celular acha o cliente trazido');

  // Máquina (direto no banco, dado fictício) e atendimento
  const { data: maq } = await admin.from('maquinas').insert({ cliente_id: clienteId, marca: 'Bosch', modelo: 'GSB 13 RE', tipo: 'Furadeira', numero_serie: 'SIM123456', tensao: '127V' }).select('id').single();
  const { data: atd } = await admin.rpc('iniciar_atendimento', { p_maquina: maq.id });
  let ordemId = atd;
  if (!ordemId) {
    const { data: os } = await admin.from('ordens_servico').insert({ cliente_id: clienteId, maquina_id: maq.id }).select('id').single();
    ordemId = os.id;
  }
  await p.goto(B + `/atendimentos/${ordemId}`);
  const opcoes = await p.locator('#servico_bling_id option').allTextContents();
  ok(opcoes.some((o) => o.includes('Mão de obra furadeira')) && !opcoes.some((o) => o.includes('inativo')), 'lista os serviços ativos do Bling com preço');
  await p.selectOption('#servico_bling_id', '7001');
  ok(await p.isVisible('text=Mão de obra pelo Bling: R$ 95,00') && await p.isVisible('.taxa >> text=R$ 70,00'), 'serviço do Bling põe o valor e a taxa na hora');

  await p.check('input[name=tipo_atendimento][value=retorno]');
  const lista = p.locator('[data-teste=os-anteriores]');
  ok(await lista.locator('text=OS nº 1201').isVisible() && await lista.locator('text=OS nº 1100').isVisible() && !(await lista.locator('text=OS nº 1250').count()),
    'retorno lista só as OS deste cliente no Bling');
  ok(await lista.locator('details:has-text("OS nº 1201") >> text=dentro dos 90 dias').isVisible(), 'mostra dias desde a conclusão (60 dias: dentro)');
  ok(await lista.locator('details:has-text("OS nº 1100") >> text=fora dos 90 dias').count() === 1, 'OS de 190 dias aparece fora do prazo');
  ok(await lista.locator('details:has-text("OS nº 1201") >> text=Interruptor GSB').isVisible(), 'mostra peças trocadas da OS anterior (mesma máquina aberta)');
  await p.fill('#defeito_relatado', 'voltou a falhar');
  await p.click('[data-teste=ligar-os-1201]');
  await p.waitForSelector('[data-teste=os-escolhida]');
  ok(await p.isVisible('[data-teste=os-escolhida] >> text=dentro dos 90 dias'), 'escolher a OS liga o retorno a ela');
  ok((await p.inputValue('#defeito_relatado')) === 'voltou a falhar', 'o que já foi digitado continua na tela');
  await p.check('input[name=mau_uso][value=nao]');
  ok(await p.isVisible('.taxa >> text=R$ 0,00'), 'retorno no prazo, sem mau uso: taxa R$ 0,00 na tela');
  await p.click('button[name=acao][value=salvar]');
  await p.waitForSelector('.mensagem.ok');
  const { data: salvo } = await admin.from('ordens_servico').select('*').eq('id', ordemId).single();
  ok(salvo.os_anterior_numero === '1201' && salvo.retorno_prazo_fonte === 'bling_conclusao' && Number(salvo.taxa_analise) === 0 &&
    Number(salvo.valor_servico) === 95 && salvo.defeito_relatado === 'voltou a falhar', 'salvo: OS 1201, prazo pela conclusão no Bling, taxa 0, serviço R$ 95');
  if (shots) await p.screenshot({ path: shots + '/bling-retorno.png', fullPage: true });
  await p.click('text=Não é esta OS');
  await p.waitForSelector('[data-teste=ligar-os-1201]');
  ok(true, '"Não é esta OS" desfaz e volta a lista');

  // Ligar cliente que já existe
  const { data: local } = await admin.from('clientes').insert({ nome: 'Beltrana Local', celular: '92993330003' }).select('id').single();
  await p.goto(B + `/clientes/${local.id}`);
  await p.click('text=Procurar no Bling');
  await p.waitForSelector('[data-teste=candidatos-bling]');
  ok(await p.isVisible('[data-teste=candidatos-bling] >> text=Beltrana Teste Souza'), 'ficha procura contato parecido no Bling pelo celular');
  await p.click('[data-teste=candidatos-bling] >> text=É este: ligar');
  await p.waitForSelector('text=Ligado (ID 9003)');
  ok(true, 'cliente existente fica ligado ao contato do Bling');

  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
