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
// Botão "Máquinas anteriores": usa a primeira da relação (com histórico na tela, confirma na coluna da esquerda).
async function usarPrimeiraAnterior(p) {
  await p.click('[data-teste=maquinas-anteriores]');
  await p.click('[data-teste=lista-anteriores] button >> nth=0');
  const usar = p.locator('[data-teste=usar-vista]');
  if (await usar.count()) await usar.click();
}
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
  ok((await p.textContent('[data-teste=resultado-servicos]')).includes('5 serviço(s)'), 'gestor atualiza a tabela de serviços do Bling');

  // CA-04: busca e traz do Bling (nome + sobrenome, fora de ordem no meio)
  await p.goto(B + '/clientes?termo=' + encodeURIComponent('fulano silva'));
  const bling = p.locator('[data-teste=resultado-bling]');
  ok(await bling.locator('text=Fulano Teste da Silva').isVisible(), 'busca por nome + sobrenome acha no Bling quem só existe lá');
  if (shots) await p.screenshot({ path: shots + '/bling-busca.png', fullPage: true });
  await bling.locator('li:has-text("Fulano Teste da Silva") button').click();
  await p.waitForURL(/\/clientes\/[0-9a-f-]{36}/);
  ok(await p.isVisible('text=Cliente trazido do Bling.') && await p.isVisible('text=Ligado (ID 9001)'), 'Trazer do Bling cria a ficha ligada ao mesmo ID (CA-04)');
  const clienteId = p.url().match(/clientes\/([0-9a-f-]{36})/)[1];
  await p.goto(B + '/clientes?termo=' + encodeURIComponent('FULANO da sílva'));
  ok(await p.isVisible('text=já estão na base nova') && await p.locator('.lista-simples >> text=Fulano Teste da Silva').first().isVisible(),
    'depois de trazido, a busca local acha por todas as palavras (sem acento e maiúscula) e não repete em "só no Bling"');
  await p.goto(B + '/clientes?termo=92991110001');
  ok(await p.locator('.lista-simples >> text=Fulano Teste da Silva').first().isVisible(), 'busca por celular acha o cliente trazido');

  // Cliente sem máquina: o formulário de máquina já aparece; cadastrar e abrir a OS num clique
  await p.goto(B + `/clientes/${clienteId}`);
  ok(await p.isVisible('text=Máquina nova e OS nova se cadastram no Atendimento.'), 'ficha do cliente não cadastra máquina: isso fica no Atendimento');
  await p.goto(B + `/clientes/${clienteId}/maquinas/nova`);
  await p.check('input[name=marca][value=Bosch]');
  await p.fill('#modelo', 'GSB 13 RE'); await p.fill('#numero_serie', 'SIM123456');
  await p.check('input[name=tensao][value="127V"]');
  await p.click('[data-teste=cadastrar-e-abrir]');
  await p.waitForURL(/[?&]cliente=[0-9a-f-]{36}/, { waitUntil: 'networkidle' });
  const { count: osAntes } = await admin.from('ordens_servico').select('id', { count: 'exact', head: true }).eq('cliente_id', clienteId);
  ok(osAntes === 0, 'cadastrar a máquina na ficha volta à tela de atendimento sem criar OS (sem rascunho)');
  await usarPrimeiraAnterior(p);
  await p.click('[data-teste=servico-pela-maquina] button');
  const opcoes = await p.locator('#servico_bling_id option').allTextContents();
  ok(opcoes.some((o) => o.includes('Mão de obra furadeira')) && !opcoes.some((o) => o.includes('inativo')), 'lista os serviços ativos do Bling com preço');
  await p.selectOption('#servico_bling_id', '7001');
  ok(await p.isVisible('text=Mão de obra pelo Bling: R$ 95,00') && await p.isVisible('.taxa >> text=R$ 70,00'), 'serviço do Bling põe o valor e a taxa na hora');

  await p.check('input[name=tipo_atendimento][value=retorno]');
  const lista = p.locator('[data-teste=os-anteriores]');
  ok(await lista.locator('text=OS nº 1201').isVisible() && !(await lista.locator('text=OS nº 1100').count()) && !(await lista.locator('text=OS nº 1250').count()),
    'retorno mostra só as OS da mesma máquina (modelo GSB 13 RE), não as outras do cliente');
  // Histórico do cliente (gestor, 07/12): resumo, cores da garantia e OS inteira com dois cliques
  const resumo = (await p.locator('[data-teste=resumo-cliente] > div').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim().toLowerCase());
  ok(resumo.join('|') === 'aprovadas 2|recusadas 0|em processo 0|gasto r$ 245,00',
    'resumo do cliente: aprovadas, recusadas, em processo e valor gasto');
  ok(await p.isVisible('[data-teste=legenda-garantia]') && await p.locator('li.os-historico.sem-dado:has-text("OS 1201")').count() === 1
    && await p.locator('li.os-historico:has-text("OS 1100").na-garantia, li.os-historico:has-text("OS 1100").fora-garantia').count() === 0,
    'garantia: mesmo modelo sem a mesma série não fica verde (pode ser outra máquina); modelo diferente sem cor');
  ok((await p.textContent('li.os-historico:has-text("OS 1201") [data-teste=motivo-garantia]')).includes('confira se é a mesma máquina'),
    'garantia da loja: pede para conferir se é a mesma máquina');
  // Garantia de fábrica também destaca; sem a nota fiscal daquela máquina, não fica verde e diz o motivo
  await p.click('label.tipo-bosch');
  await p.waitForFunction(() => document.querySelector('li.os-historico.sem-dado'));
  ok(await p.locator('li.os-historico.na-garantia').count() === 0
    && (await p.textContent('li.os-historico:has-text("OS 1201") [data-teste=motivo-garantia]')).includes('sem nota fiscal desta máquina'),
    'garantia Bosch: mesma máquina sem nota no histórico não fica verde e explica o motivo');
  await p.check('input[name=tipo_atendimento][value=retorno]');
  await p.locator('li.os-historico:has-text("OS 1201")').click();
  await p.waitForSelector('[data-teste=resumo-os] [data-teste=resumo-dados]');
  ok(await p.isVisible('[data-teste=resumo-os] >> text=Interruptor GSB') && await p.isVisible('[data-teste=resumo-os] >> text=trocado interruptor'),
    'um clique abre o Resumo da OS (peças, observações)');
  ok(await p.isVisible('[data-teste=resumo-os] [data-teste=reimprimir-etiqueta]'), 'Resumo da OS no Atendimento tem o botão Reimprimir etiqueta');
  ok(await p.isVisible('[data-teste=resumo-os] [data-teste=aviso-so-bling]') && await p.isVisible('[data-teste=resumo-os] [data-teste=resumo-andamento]'),
    'OS aberta direto no Bling: aviso de sem fotos/lista de entrada e andamento da OS');
  if (shots) await p.locator('[data-teste=resumo-os]').screenshot({ path: shots + '/resumo-atendimento.png' });
  await p.keyboard.press('Escape');
  ok(await p.locator('[data-teste=resumo-os]').count() === 0 && await p.isChecked('input[name=tipo_atendimento][value=retorno]'),
    'fechar o Resumo volta ao atendimento sem perder o que estava na tela');
  await p.click('[data-teste=ver-tudo-os]');
  ok(await lista.locator('text=OS nº 1100').isVisible() && !(await lista.locator('text=OS nº 1250').count()),
    '"Ver tudo o que o cliente já trouxe" mostra as demais OS deste cliente (e só dele)');
  ok(await lista.locator('details:has-text("OS nº 1201") >> text=dentro dos 90 dias').isVisible(), 'mostra dias desde a conclusão (60 dias: dentro)');
  ok(await lista.locator('details:has-text("OS nº 1100") >> text=fora dos 90 dias').count() === 1, 'OS de 190 dias aparece fora do prazo');
  ok(await lista.locator('details:has-text("OS nº 1201") >> text=Interruptor GSB').isVisible(), 'mostra peças trocadas da OS anterior (mesma máquina aberta)');
  await p.fill('#defeito_relatado', 'voltou a falhar');
  await p.click('[data-teste=ligar-os-1201]');
  await p.waitForSelector('[data-teste=os-escolhida]');
  ok(await p.isVisible('[data-teste=os-escolhida] >> text=dentro dos 90 dias'), 'escolher a OS liga o retorno a ela');
  ok((await p.inputValue('#defeito_relatado')) === 'voltou a falhar', 'o que já foi digitado continua na tela');
  await p.click('text=Não é esta OS');
  await p.waitForSelector('[data-teste=ligar-os-1201]');
  ok(true, '"Não é esta OS" desfaz e volta a lista');
  await p.click('[data-teste=ligar-os-1201]');
  await p.waitForSelector('[data-teste=os-escolhida]');
  ok(await p.isChecked('input[name=mau_uso][value=nao]'), 'mau uso: "Técnico vai avaliar" já vem marcado (21/12)');
  ok(await p.isVisible('.taxa >> text=R$ 70,00') && await p.isVisible('text=Garantia em análise'), 'retorno no prazo: taxa informada R$ 70,00, cobrada só se a garantia for negada');
  await p.click('[data-teste=condicao-tudo-bom]');
  await p.check('input[name=acc_mandril]');
  await p.click('button[value=abrir]');
  await p.waitForURL(/[?&]salva=[0-9a-f-]{36}/, { waitUntil: 'networkidle' }).catch(async (e) => { console.log('ALERTAS', await p.locator('[role=alert]').allTextContents()); throw e; });
  const ordemId = new URL(p.url()).searchParams.get('salva');
  const { data: salvo } = await admin.from('ordens_servico').select('*').eq('id', ordemId).single();
  ok(salvo.os_anterior_numero === '1201' && salvo.retorno_prazo_fonte === 'bling_conclusao' && Number(salvo.taxa_analise) === 70 && salvo.mau_uso === false &&
    Number(salvo.valor_servico) === 95 && salvo.defeito_relatado === 'voltou a falhar', 'salvo: OS 1201, prazo pela conclusão no Bling, taxa 70 informada, técnico avalia, serviço R$ 95');
  if (shots) await p.screenshot({ path: shots + '/bling-retorno.png', fullPage: true });

  // Ligar cliente que já existe
  const { data: local } = await admin.from('clientes').insert({ nome: 'Beltrana Local', celular: '92993330003' }).select('id').single();
  await p.goto(B + `/clientes/${local.id}`);
  await p.click('text=Procurar no Bling');
  await p.waitForSelector('[data-teste=candidatos-bling]');
  ok(await p.isVisible('[data-teste=candidatos-bling] >> text=Beltrana Teste Souza'), 'ficha procura contato parecido no Bling pelo celular');
  await p.click('[data-teste=candidatos-bling] >> text=É este: ligar');
  await p.waitForSelector('text=Ligado (ID 9003)');
  ok(true, 'cliente existente fica ligado ao contato do Bling');

  // Catálogo de máquinas pelos serviços do Bling (preço de orçamento)
  await p.goto(B + `/clientes/${local.id}/maquinas/nova`);
  // Modelo novo cadastrado agora no Bling aparece nas opções sem esperar (gestor, 07/12)
  await fetch('http://127.0.0.1:3999/__teste/servico', { method: 'POST', body: JSON.stringify({ id: 7006, codigo: '1400', nome: 'SERVIÇO DE MANUTENÇÃO ESMERILHADEIRA GA9020 MAKITA', preco: 80 }) });
  await p.waitForTimeout(16000);
  await p.fill('#modelo', 'ga9020');
  await p.waitForSelector('[data-teste=achados-catalogo] >> text=GA9020', { timeout: 15000 });
  ok(true, 'modelo que não estava na lista é buscado de novo no Bling sozinho e aparece nas opções');
  await p.fill('#modelo', 'zz9999');
  await p.waitForSelector('[data-teste=modelo-fora-da-lista] >> text=buscar de novo no Bling');
  ok(await p.isVisible('[data-teste=atualizar-catalogo]'), 'modelo fora da tabela: avisa e oferece buscar de novo no Bling (ou seguir digitado)');
  await p.fill('#modelo', 'martelete hr 2470');
  const achado = p.locator('[data-teste=achados-catalogo] button').first();
  const textoAchado = (await achado.textContent()).replace(/\s+/g, ' ');
  ok(textoAchado.includes('Makita HR2470') && textoAchado.includes('R$ 60,00'),
    'procura a máquina na tabela de serviços do Bling (com e sem espaço no modelo) e mostra o preço');
  await achado.click();
  ok((await p.inputValue('input[name=marca]')) === 'Makita' && (await p.inputValue('input[name=modelo]')) === 'HR2470' && (await p.inputValue('input[name=tipo]')) === 'Martelete'
    && await p.locator('#modelo').count() === 0 && await p.locator('#tipo').count() === 0,
    'escolher na lista preenche marca, modelo e tipo');
  ok(await p.isVisible('[data-teste=servico-da-maquina] >> text=R$ 60,00'), 'mostra o serviço e o preço de orçamento escolhidos');
  await p.fill('#numero_serie', 'CAT-0001'); await p.check('input[name=tensao][value="220V"]');
  if (shots) await p.screenshot({ path: shots + '/catalogo-maquina.png', fullPage: true });
  await p.click('[data-teste=cadastrar-e-abrir]');
  await p.waitForURL(/[?&]cliente=[0-9a-f-]{36}/, { waitUntil: 'networkidle' });
  await usarPrimeiraAnterior(p);
  ok((await p.inputValue('#servico_bling_id')) === '7005' && await p.isVisible('text=Mão de obra pelo Bling: R$ 60,00'),
    'tocar na máquina do catálogo já traz o serviço e o preço do Bling');
  await p.goto(B + `/clientes/${local.id}`);
  ok(await p.isVisible('[data-teste=preco-maquina] >> text=R$ 60,00'), 'a ficha mostra o preço de orçamento da máquina');

  // Ficha do cliente 360 (gestor, 09/12): dados do cliente em primeiro lugar, sem cadastro de máquina.
  const { data: fulano } = await admin.from('clientes').select('id').eq('bling_contato_id', 9001).single();
  await p.goto(B + `/clientes/${fulano.id}`, { waitUntil: 'networkidle' });
  ok(await p.isVisible('[data-teste=numeros-cliente]') && (await p.innerText('[data-teste=n-gasto]')).includes('245,00') && (await p.innerText('[data-teste=n-aprovadas]')) === '2',
    'ficha: resumo em números (OS, total gasto R$ 245,00 das 2 consertadas, ticket, última visita)');
  ok(await p.locator('[data-teste=os-cliente]').count() === 2 && await p.isVisible('[data-teste=historico-os-cliente] >> text=OS 1201') && await p.isVisible('[data-teste=historico-os-cliente] >> text=OS 1100'),
    'ficha: lista completa das OS do cliente no Bling');
  await p.click('[data-teste=os-cliente] summary:has-text("OS 1201")');
  ok(await p.isVisible('[data-teste=os-cliente] >> text=Interruptor GSB'), 'ficha: tocar na OS mostra defeito, mão de obra e peças');
  ok(await p.isVisible('[data-teste=maquinas-historico] >> text=Furadeira Bosch GSB 13 RE'), 'ficha: máquinas do cliente pelo histórico de OS, com contagem');
  ok(await p.isVisible('[data-teste=perfil-cliente]') && await p.isVisible('[data-teste=oportunidades]'), 'ficha: perfil e oportunidades do cliente');
  ok(await p.locator('text=+ Adicionar máquina').count() === 0 && await p.locator('[data-teste=nova-os]').count() === 0 && await p.isVisible('[data-teste=atender-cliente]'),
    'ficha: sem cadastro de máquina nem "Nova OS"; só o botão "Atender este cliente"');
  ok(await p.isVisible('[data-teste=financeiro-ok]'), 'ficha: financeiro pelas OS (nada pendente: as 2 OS já foram entregues)');
  if (shots) await p.screenshot({ path: shots + '/ficha-360.png', fullPage: true });
  await p.goto(B + `/clientes/${local.id}`, { waitUntil: 'networkidle' });
  ok(await p.isVisible('[data-teste=fin-andamento] >> text=OS 1250') && await p.isVisible('[data-teste=selos-cliente] >> text=Em andamento: 1'),
    'ficha: OS em aberto aparece em "Em andamento" no financeiro e nos selos');

  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
